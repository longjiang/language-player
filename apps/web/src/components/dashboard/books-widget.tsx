'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { BookOpen } from 'lucide-react';
import { EBOOK_SYNC_MAX_BYTES, isPdfShelfBook, bookBibliographicDisplay } from '@langplayer/shared';
import { GeneratedBookCover } from '@/components/reader/generated-book-cover';
import { PdfCoverBadge } from '@/components/reader/pdf-cover-badge';
import { normalizeBookImport } from '@langplayer/utils';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { useEpub } from '@/hooks/use-epub';
import { useShelf } from '@/hooks/use-shelf';
import { baseCode } from '@/lib/language-data';
import { normalizeLanguageCode } from '@/lib/epub-book';
import { bookCoverUrl, clearUploadFailed, sha256OfBlob } from '@/lib/shelf-sync';
import { EpubUpload, type EpubUploadResult } from '@/components/reader/epub-upload';
import { logwarn } from '@/lib/logger';
import { DashboardOfflineEmpty, DashboardPreviewImage, DashboardRemoteLink, DashboardSavedPreview,
  useDashboardOnline, useDashboardStoredPage } from './offline-preview';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';

interface BookCard {
  key: string;
  title: string;
  author?: string;
  publicationYear?: number | null;
  localId?: string;
  coverUrl?: string | null;
  coverFileId?: string | null;
  progressPct: number | null;
  isPdf?: boolean;
  /** Unix ms of last reading open; 0 means never read. */
  lastReadAt: number;
  /** Tie-breaker for books that have never been read. */
  addedAt: number;
}

function sameLanguage(code: string | null | undefined, active: string): boolean {
  if (!code) return true;
  return normalizeLanguageCode(code) === normalizeLanguageCode(active);
}

function formatProgress(readChars: number, totalChars: number): number | null {
  if (!Number.isFinite(totalChars) || totalChars <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((readChars / totalChars) * 100)));
}

const BOOK_GAP = 8;
const BOOK_MAX_COLUMNS = 5;

/**
 * Portrait cover columns that fit the measured body. A cover is 2:3; when
 * two rows are allowed (2×2), both rows must fit too. The result is 4 or 5
 * columns in practice (SPEC-146 follow-up), capped at 5.
 */
function booksColumns(width: number, height: number, rows: number): number {
  if (width <= 0 || height <= 0) return BOOK_MAX_COLUMNS;
  const availableWidth = width - 12; // p-1.5 grid wrapper
  const availableHeight = height - 12;
  // Find the fewest (therefore largest) covers that fit both dimensions. This
  // makes a 2×1 row show 4 or 5 covers depending on the available cell size,
  // and gives the 2×2 variant two rows of large portrait covers.
  for (let columns = 1; columns <= BOOK_MAX_COLUMNS; columns += 1) {
    const tileWidth = (availableWidth - BOOK_GAP * (columns - 1)) / columns;
    if (tileWidth <= 0) continue;
    const tileHeight = tileWidth * 1.5 + 26;
    if (tileHeight * rows + BOOK_GAP * (rows - 1) <= availableHeight) return columns;
  }
  return BOOK_MAX_COLUMNS;
}

/**
 * Books — portrait covers, most recently read first, each with a small
 * reading-progress bar at the bottom. 2×1 fits one row of covers (four or
 * five depending on width/height); 2×2 fits two rows (SPEC-146 follow-up).
 */
export function BooksWidget({ size, refreshToken = 0 }: DashboardWidgetProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const { data: session, status: sessionStatus } = useSession();
  const online = useDashboardOnline();
  const { books: localBooks, refreshBooks, addBook, removeBook } = useEpub();
  const shelf = useShelf(true);

  const l2Code = baseCode(l2.code);
  const signedIn = sessionStatus === 'authenticated';
  const [localLoaded, setLocalLoaded] = useState(false);
  const [shelfWaitExpired, setShelfWaitExpired] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const gridBoxRef = useRef<HTMLDivElement>(null);
  const [gridBox, setGridBox] = useState({ width: 0, height: 0 });
  const rows = size?.rows === 2 ? 2 : 1;

  const columns = booksColumns(gridBox.width, gridBox.height, rows);
  const booksPerPage = columns * rows;
  const rowMaxHeight = gridBox.height > 12 ? Math.max(40, (gridBox.height - 12 - (rows - 1) * BOOK_GAP) / rows) : undefined;
  const { items: storedCards, lookingUp, pending, write: saveCards } = useDashboardStoredPage<BookCard>(
    'books', JSON.stringify([session?.user?.id, l1.code, l2.code]),
  );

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
    if (!signedIn || !online || shelf.accountLoaded || shelf.listError) return;
    const timer = setTimeout(() => setShelfWaitExpired(true), 3000);
    return () => clearTimeout(timer);
  }, [shelf.accountLoaded, shelf.listError, signedIn, online]);

  const ready = localLoaded && !pending && !lookingUp && (!signedIn || !online || shelf.accountLoaded ||
    shelfWaitExpired || shelf.listError || storedCards !== null);

  const cards = useMemo(() => {
    const localForL2 = localBooks.filter((book) => sameLanguage(book.language, l2Code));
    const localIds = new Set(localForL2.map((book) => book.id));
    const locals: BookCard[] = localForL2.map((book) => {
      const shelfRow = shelf.items.find((item) => item.kind === 'ebook' && item.sha256 === book.id);
      const bibliographic = bookBibliographicDisplay({
        fileName: shelfRow?.fileName || shelfRow?.title || book.fileName,
        bookTitle: shelfRow?.bookTitle || book.bookTitle,
        author: shelfRow?.author || book.author,
        publicationYear: shelfRow?.publicationYear ?? book.publicationYear,
      });
      return {
        key: `local:${book.id}`,
        title: bibliographic.title || t('title.books'),
        author: bibliographic.author,
        publicationYear: bibliographic.publicationYear,
        localId: book.id,
        isPdf: isPdfShelfBook({ ...book, mime: shelfRow?.mime }),
        coverUrl: book.coverUrl,
        coverFileId: shelfRow?.coverFileId ?? null,
        progressPct: formatProgress(book.readChars, book.totalChars),
        lastReadAt: book.lastReadAt || 0,
        addedAt: book.addedAt || 0,
      };
    });
    const liveRemote: BookCard[] = !signedIn || !shelf.accountLoaded ? [] : shelf.items
      .filter((item) => item.kind === 'ebook' && sameLanguage(item.l2, l2Code) && !localIds.has(item.sha256))
      .map((item) => ({
        key: `remote:${item.sha256}`, title: bookBibliographicDisplay(item).title || t('title.books'),
        author: item.author, publicationYear: item.publicationYear, coverFileId: item.coverFileId ?? null,
        isPdf: isPdfShelfBook(item),
        progressPct: null, lastReadAt: item.lastOpenedAt ?? 0, addedAt: item.addedAt ?? 0,
      }));
    const remote = !signedIn ? [] : online && shelf.accountLoaded
      ? liveRemote
      : (storedCards ?? liveRemote).filter(card => !localIds.has(card.key.slice('remote:'.length)));
    const order = (a: BookCard, b: BookCard) => (b.lastReadAt - a.lastReadAt) || (b.addedAt - a.addedAt);
    return {
      cards: [...locals, ...remote].sort(order).slice(0, 30),
      disk: [...locals, ...liveRemote].sort(order).slice(0, booksPerPage).filter(card => !card.localId),
    };
  }, [booksPerPage, l2Code, localBooks, online, shelf.accountLoaded, shelf.items, signedIn, storedCards, t]);
  const { cards: visibleCards, disk } = cards;
  const savedCue = visibleCards.some(card => !card.localId) && (!online || !shelf.accountLoaded || !!shelf.listError);

  useEffect(() => {
    if (online && signedIn && shelf.accountLoaded && !shelf.listError && localLoaded) saveCards(disk);
  }, [online, signedIn, shelf.accountLoaded, shelf.listError, localLoaded, saveCards, disk]);

  useEffect(() => {
    const el = gridBoxRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setGridBox({ width: rect.width, height: rect.height });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [size?.rows, ready, sessionStatus, visibleCards.length]);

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
        const raw = await source.read();
        if (!raw) {
          messages.push(t('msg.epub_not_supported'));
          continue;
        }
        const file = await normalizeBookImport(raw.data, raw.fileName);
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
          fileName: file.fileName,
          bookTitle: added.title, author: added.author, publicationYear: added.publicationYear,
          l2: l2.code,
          mime: /\.pdf$/i.test(file.fileName) ? 'application/pdf' : 'application/epub+zip',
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
      titleHref={online || visibleCards.some(card => !!card.localId) ? `${shelfHref}?view=shelf` : undefined}
      icon={BookOpen}
      bodyClassName="px-1.5 pb-1.5"
    >
      {sessionStatus === 'loading' || !ready ? (
        <div ref={gridBoxRef} className="flex min-h-0 flex-1 flex-col" aria-hidden="true">
          <div className="flex h-full min-h-0 items-center justify-center p-1.5">
            <div className="grid w-full gap-2" style={{ gridTemplateColumns: 'repeat(' + columns + ', minmax(0, 1fr))' }}>
              {Array.from({ length: booksPerPage }, (_, index) => (
                <div key={index} data-testid="dashboard-book-skeleton" className="mx-auto flex w-full min-w-0 flex-col gap-1"
                  style={bookTileWidthStyle(rowMaxHeight)}>
                  <div data-testid="dashboard-book-skeleton-cover" className="aspect-[2/3] w-full rounded-md bg-muted motion-safe:animate-pulse" />
                  <div className="flex min-h-[22px] flex-col gap-1 pt-0.5">
                    <div className="h-1.5 w-4/5 rounded-sm bg-muted motion-safe:animate-pulse" />
                    <div className="h-1.5 w-3/5 rounded-sm bg-muted motion-safe:animate-pulse" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : !online && visibleCards.length === 0 ? (
        storedCards === null ? <DashboardOfflineEmpty /> : (
          <WidgetMessage compact icon={BookOpen} message={t('msg.no_results')} />
        )
      ) : shelf.listError && visibleCards.length === 0 && storedCards === null ? (
        <WidgetErrorState onRetry={() => { void shelf.refresh(); }} />
      ) : !signedIn && visibleCards.length === 0 ? (
        <WidgetSignInState
          compact
          onSignIn={() => router.push(`/login?callbackUrl=${encodeURIComponent(pathname)}`)}
        />
      ) : visibleCards.length === 0 ? (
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
        <div ref={gridBoxRef} className="flex min-h-0 flex-1 flex-col">
          <WidgetCarousel
            items={visibleCards}
            stateKey={`books:${l2Code}`}
            ariaLabel={t('title.books')}
            itemsPerPage={booksPerPage}
            renderPage={(pageItems, pageIndex) => (
              <div className="flex h-full min-h-0 items-center justify-center p-1.5">
                <div
                  className="grid w-full gap-2"
                  style={{ gridTemplateColumns: 'repeat(' + columns + ', minmax(0, 1fr))' }}
                >
                  {pageItems.map((card) => (
                    <BookTile key={card.key} card={card} shelfHref={shelfHref}
                      online={online} persist={pageIndex === 0} preferSaved={savedCue}
                      maxHeight={rowMaxHeight} />
                  ))}
                </div>
              </div>
            )}
          />
        </div>
      )}
      <DashboardSavedPreview show={savedCue} />
    </DashboardWidgetShell>
  );
}

function bookTileWidthStyle(maxHeight?: number) {
  return maxHeight ? { maxWidth: Math.max(0, (maxHeight - 26) / 1.5) } : undefined;
}

function BookTile({ card, shelfHref, online, persist, preferSaved, maxHeight }: {
  card: BookCard; shelfHref: string; online: boolean; persist: boolean; preferSaved: boolean; maxHeight?: number;
}) {
  const t = useT();
  const pct = card.progressPct ?? 0;
  return (
    <div className="mx-auto min-w-0 w-full" style={bookTileWidthStyle(maxHeight)}>
    <DashboardRemoteLink
      enabled={online || !!card.localId}
      href={shelfHref}
      label={card.isPdf ? card.title + ", PDF" : card.title}
      title={card.title}
      onClick={() => {
        if (!card.localId) return;
        try {
          window.sessionStorage.setItem('lp:epub:last-open', card.localId);
          window.sessionStorage.removeItem('lp:epub:closed');
        } catch { /* private mode */ }
      }}
      className="group/tile relative flex w-full min-w-0 flex-col gap-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-md border border-border bg-muted shadow-sm">
        <BookCover coverUrl={card.coverUrl} coverFileId={card.coverFileId} title={card.title}
          allowRemote={online} persist={persist && !card.localId} preferSaved={preferSaved} />
        {card.isPdf && <PdfCoverBadge />}
      <span
        role="progressbar"
        aria-label={t('dashboard.reading_progress', { pct })}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="absolute inset-x-0 bottom-0 h-1 bg-foreground/30"
      >
        <span className="block h-full bg-primary" style={{ width: `${pct}%` }} />
      </span>
      </div>
      <div className="min-h-[22px] shrink-0">
        <div className="line-clamp-2 text-[9px] font-medium leading-[11px] text-foreground" data-testid="dashboard-book-title">{card.title}</div>
      </div>
    </DashboardRemoteLink>
    </div>
  );
}

function BookCover({
  coverUrl,
  coverFileId,
  title, persist, allowRemote, preferSaved,
}: {
  coverUrl?: string | null;
  coverFileId?: string | null;
  title: string;
  persist: boolean;
  allowRemote: boolean;
  preferSaved: boolean;
}) {
  const [signedSrc, setSignedSrc] = useState<{ id: string; url: string } | null>(null);

  useEffect(() => {
    let active = true;
    if (!allowRemote || coverUrl || !coverFileId) return;
    void bookCoverUrl(coverFileId).then(
      (url) => { if (active) setSignedSrc({ id: coverFileId, url }); },
      () => { if (active) setSignedSrc(null); },
    );
    return () => { active = false; };
  }, [coverFileId, coverUrl, allowRemote]);

  const src = coverUrl || (allowRemote && signedSrc && signedSrc.id === coverFileId ? signedSrc.url : null);
  return (
    <DashboardPreviewImage
      id={`book-cover:${coverFileId ?? ''}`}
      src={src}
      alt={title}
      persist={persist && !!coverFileId}
      playable={!!coverUrl && /^(?:data:|blob:)/.test(coverUrl)}
      preferSaved={preferSaved}
      fallback={!coverUrl && !coverFileId ? <GeneratedBookCover name={title} /> : (
        <span className="flex h-full w-full flex-col items-center justify-center gap-1 px-1 text-center">
          <BookOpen aria-hidden="true" className="h-5 w-5 text-muted-foreground" />
        </span>
      )}
      className="h-full w-full object-cover transition-transform duration-300 group-hover/tile:scale-105"
    />
  );
}
