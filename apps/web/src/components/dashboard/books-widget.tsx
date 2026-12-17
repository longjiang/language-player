'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { BookOpen } from 'lucide-react';
import { EBOOK_SYNC_MAX_BYTES } from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { useEpub } from '@/hooks/use-epub';
import { useShelf } from '@/hooks/use-shelf';
import { baseCode } from '@/lib/language-data';
import { normalizeLanguageCode } from '@/lib/epub-book';
import { bookCoverUrl, clearUploadFailed, sha256OfBlob } from '@/lib/shelf-sync';
import { EpubUpload, type EpubUploadResult } from '@/components/reader/epub-upload';
import { logwarn } from '@/lib/logger';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetSignInState, WidgetSkeleton } from './widget-state';

interface BookCard {
  key: string;
  title: string;
  localId?: string;
  coverUrl?: string | null;
  coverFileId?: string | null;
  progressPct: number | null;
  sortAt: number;
}

function sameLanguage(code: string | null | undefined, active: string): boolean {
  if (!code) return true;
  return normalizeLanguageCode(code) === normalizeLanguageCode(active);
}

function formatProgress(readChars: number, totalChars: number): number | null {
  if (!Number.isFinite(totalChars) || totalChars <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((readChars / totalChars) * 100)));
}

/**
 * Books — up to three covers per page, most recently opened first, with
 * reading-progress bars; the empty state is a real drop zone + Upload using
 * the existing EPUB upload/shelf flow (SPEC-146).
 */
export function BooksWidget({ refreshToken = 0 }: { refreshToken?: number; profileLevel?: number }) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const { status: sessionStatus } = useSession();
  const { books: localBooks, refreshBooks, addBook, removeBook } = useEpub();
  const shelf = useShelf(true);

  const l2Code = baseCode(l2.code);
  const signedIn = sessionStatus === 'authenticated';
  const [localLoaded, setLocalLoaded] = useState(false);
  const [shelfWaitExpired, setShelfWaitExpired] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void refreshBooks()
      .catch((err) => {
        logwarn('[LP Web] dashboard books: local shelf read failed', { err: String(err) });
      })
      .finally(() => {
        if (!cancelled) setLocalLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [l2Code, refreshBooks, refreshToken]);

  // A shelf-list failure must not leave the widget on a skeleton forever.
  useEffect(() => {
    if (!signedIn || shelf.accountLoaded) return;
    const timer = setTimeout(() => setShelfWaitExpired(true), 3000);
    return () => clearTimeout(timer);
  }, [shelf.accountLoaded, signedIn]);

  const ready = localLoaded && (!signedIn || shelf.accountLoaded || shelfWaitExpired);

  const cards = useMemo<BookCard[]>(() => {
    const localForL2 = localBooks.filter((book) => sameLanguage(book.language, l2Code));
    const localIds = new Set(localForL2.map((book) => book.id));
    const locals: BookCard[] = localForL2.map((book) => {
      const shelfRow = shelf.items.find((item) => item.kind === 'ebook' && item.sha256 === book.id);
      return {
        key: `local:${book.id}`,
        title: shelfRow?.title || book.fileName.replace(/\.[^.]+$/, '') || t('title.books'),
        localId: book.id,
        coverUrl: book.coverUrl,
        coverFileId: shelfRow?.coverFileId ?? null,
        progressPct: formatProgress(book.readChars, book.totalChars),
        sortAt: book.lastReadAt || book.addedAt || 0,
      };
    });
    const remotes: BookCard[] = shelf.items
      .filter((item) =>
        item.kind === 'ebook' &&
        sameLanguage(item.l2, l2Code) &&
        !localIds.has(item.sha256),
      )
      .map((item) => ({
        key: `remote:${item.sha256}`,
        title: item.title || t('title.books'),
        coverFileId: item.coverFileId ?? null,
        progressPct: null,
        sortAt: item.lastOpenedAt ?? item.addedAt ?? 0,
      }));
    return [...locals, ...remotes].sort((a, b) => b.sortAt - a.sortAt).slice(0, 30);
  }, [l2Code, localBooks, shelf.items, t]);

  const handleFilesProcessed = useCallback(async ({ files, failures }: EpubUploadResult) => {
    setUploadError(null);
    const messages = failures.map((failure) => t(failure.reasonKey, failure.reasonValues as never));
    if (files.length === 0) {
      if (messages.length > 0) setUploadError(Array.from(new Set(messages)).join(' '));
      return;
    }
    setUploading(true);
    const seen = new Set<string>();
    for (const source of files) {
      const { fileName, fileSize } = source;
      try {
        const tooBig = () =>
          t('msg.sync_shelf_reason_size', {
            size: String(EBOOK_SYNC_MAX_BYTES / (1024 * 1024)),
          });
        if (!/\.zip$/i.test(fileName) && fileSize > EBOOK_SYNC_MAX_BYTES) {
          messages.push(tooBig());
          continue;
        }
        const file = await source.read();
        if (!file) {
          messages.push(t('msg.epub_not_supported'));
          continue;
        }
        if (file.data.byteLength > EBOOK_SYNC_MAX_BYTES) {
          messages.push(tooBig());
          continue;
        }
        const sha256 = await sha256OfBlob(new Blob([file.data]));
        if (seen.has(sha256)) continue;
        const added = await addBook(file.data, file.fileName, l2.code);
        if (!added) {
          messages.push(t('msg.file_open_failed', {
            format: /\.pdf$/i.test(file.fileName) ? 'PDF' : 'EPUB',
          }));
          continue;
        }
        seen.add(sha256);
        if (added.existing) continue;
        const result = await shelf.syncImportedBook({
          newImport: true,
          sha256,
          bytes: file.data,
          fileName,
          l2: l2.code,
          mime: /\.pdf$/i.test(fileName) ? 'application/pdf' : 'application/epub+zip',
        });
        if (!result.ok) {
          // Same rollback as the full bookshelf import: a rejected upload is
          // reported in the widget and is not left looking like a saved book.
          clearUploadFailed(sha256);
          await removeBook(added.id, { localOnly: true }).catch(() => {});
          messages.push(
            result.error === 'book_limit_reached'
              ? t('msg.sync_shelf_reason_limit')
              : t('msg.book_upload_failed'),
          );
        }
      } catch (err) {
        logwarn('[LP Web] dashboard books: import failed', { file: fileName, err: String(err) });
        messages.push(t('msg.epub_file_unreadable'));
      }
    }
    setUploading(false);
    if (messages.length > 0) {
      setUploadError(Array.from(new Set(messages)).join(' '));
    }
  }, [addBook, l2.code, removeBook, shelf, t]);

  const shelfHref = `/${l1.code}/${l2.code}/epub`;

  return (
    <DashboardWidgetShell
      id="books"
      title={t('title.books')}
      titleHref={shelfHref}
      icon={BookOpen}
      bodyClassName="px-1.5 pb-1.5"
    >
      {sessionStatus === 'loading' || !ready ? (
        <WidgetSkeleton variant="strip" />
      ) : !signedIn && cards.length === 0 ? (
        <WidgetSignInState
          compact
          onSignIn={() => router.push(`/login?callbackUrl=${encodeURIComponent(pathname)}`)}
        />
      ) : cards.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col justify-center px-1 pb-0.5">
          {uploading && (
            <p className="mb-1 text-center text-[10px] text-muted-foreground">
              {t('msg.upload_pending')}
            </p>
          )}
          <EpubUpload
            dense
            compact
            buttonLabelKey="action.upload"
            error={uploadError}
            onFilesProcessed={(result) => { void handleFilesProcessed(result); }}
          />
        </div>
      ) : (
        <WidgetCarousel
          items={cards}
          stateKey={`books:${l2Code}`}
          ariaLabel={t('title.books')}
          itemsPerPage={3}
          renderPage={(pageItems) => (
            <div className="grid h-full min-h-0 grid-cols-3 gap-2 p-1">
              {pageItems.map((card) => (
                <BookTile key={card.key} card={card} shelfHref={shelfHref} />
              ))}
            </div>
          )}
        />
      )}
    </DashboardWidgetShell>
  );
}

function BookTile({ card, shelfHref }: { card: BookCard; shelfHref: string }) {
  const t = useT();
  return (
    <Link
      href={shelfHref}
      aria-label={card.title}
      title={card.title}
      onClick={() => {
        if (!card.localId) return;
        try {
          window.sessionStorage.setItem('lp:epub:last-open', card.localId);
          window.sessionStorage.removeItem('lp:epub:closed');
        } catch { /* private mode */ }
      }}
      className="group/tile relative flex min-h-0 min-w-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <BookCover coverUrl={card.coverUrl} coverFileId={card.coverFileId} title={card.title} />
      <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-foreground/85 to-transparent px-1 pb-1 pt-4 text-[10px] font-medium leading-tight text-background opacity-0 transition-opacity group-hover/tile:opacity-100 group-focus-visible/tile:opacity-100">
        {card.title}
      </span>
      {card.progressPct != null && (
        <span
          role="progressbar"
          aria-label={t('dashboard.reading_progress', { pct: card.progressPct })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={card.progressPct}
          className="absolute inset-x-0 bottom-0 h-1 bg-foreground/40"
        >
          <span className="block h-full bg-primary" style={{ width: `${card.progressPct}%` }} />
        </span>
      )}
    </Link>
  );
}

function BookCover({
  coverUrl,
  coverFileId,
  title,
}: {
  coverUrl?: string | null;
  coverFileId?: string | null;
  title: string;
}) {
  const [src, setSrc] = useState<string | null>(coverUrl ?? null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    if (coverUrl) {
      setSrc(coverUrl);
      return () => { active = false; };
    }
    if (!coverFileId) {
      setSrc(null);
      return () => { active = false; };
    }
    void bookCoverUrl(coverFileId).then(
      (url) => { if (active) setSrc(url); },
      () => { if (active) setSrc(null); },
    );
    return () => { active = false; };
  }, [coverFileId, coverUrl]);

  if (!src || failed) {
    return (
      <span className="flex h-full w-full items-center justify-center">
        <BookOpen aria-hidden="true" className="h-8 w-8 text-muted-foreground/50" />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={title}
      onError={() => setFailed(true)}
      className="h-full w-full object-cover transition-transform duration-300 group-hover/tile:scale-105"
    />
  );
}
