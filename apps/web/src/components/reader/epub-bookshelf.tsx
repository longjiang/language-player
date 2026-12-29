'use client';

import { SearchField } from '@/components/ui/search-field';

import { useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { bindBookCoverSessionOwner, getBookCover, invalidateBookCover, peekBookCover } from '@/lib/book-cover-session-cache';
import { useLocale } from 'next-intl';
import { useT } from '@/hooks/use-t';
import { EpubUpload } from '@/components/reader/epub-upload';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { ArrowDownUp, BookOpen, Check, Cloud, CloudDownload, Loader2, MoreVertical, RotateCw, Trash2, TriangleAlert, X } from 'lucide-react';
import { PdfCoverBadge } from "./pdf-cover-badge";
import { bookBibliographicDisplay, bookBibliographicByline, bookBibliographicMatches, BOOK_SHELF_SORT_OPTIONS, sortedBookShelfRows, type BookShelfSort, importStatus, isPdfShelfBook, pdfShelfPageCount, bookShelfAvailabilityLine, type BookImport, type ShelfItem } from '@langplayer/shared';
import type { EpubSummary } from '@/lib/epub-store';
import type { EpubUploadResult } from '@/components/reader/epub-upload';
import type { EpubUnavailableKind } from '@/hooks/use-epub';
import { normalizeLanguageCode } from '@/lib/epub-book';
import { displayLanguageName } from '@/lib/language-data';
import { GeneratedBookCover } from './generated-book-cover';

function CoverPreview({ fileId }: { fileId: string }) {
  const t = useT();
  const { data: session, status } = useSession();
  const owner = status === 'authenticated' ? session?.user?.id ?? null : null;
  const cached = owner ? peekBookCover(owner, fileId) : null;
  const [loaded, setLoaded] = useState<{ owner: string; fileId: string; src: string } | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [lookupFailed, setLookupFailed] = useState(false);
  const candidate = cached ?? (loaded?.owner === owner && loaded.fileId === fileId ? loaded.src : null);
  const src = candidate === failedSrc ? null : candidate;
  const retried = useRef(false);
  useEffect(() => {
    if (status !== 'loading') bindBookCoverSessionOwner(owner);
    if (!owner) return;
    let active = true;
    void getBookCover(owner, fileId).then(url => {
      if (active) { setLoaded({ owner, fileId, src: url }); setLookupFailed(false); }
    }, () => { if (active) setLookupFailed(true); });
    return () => { active = false; };
  }, [owner, fileId, status]);
  return (
    <span className="absolute inset-0 pointer-events-none">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="eager" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover"
          onError={() => {
            if (owner) invalidateBookCover(owner, fileId, src);
            setFailedSrc(src);
            setLoaded(null);
            if (owner && !retried.current) {
              retried.current = true;
              void getBookCover(owner, fileId).then(url => {
                if (url !== src) setLoaded({ owner, fileId, src: url });
              }, () => { setLookupFailed(true); });
            }
          }} />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center bg-muted">
          {lookupFailed || failedSrc ? (
            <TriangleAlert className="h-8 w-8 text-muted-foreground" aria-label={t('msg.failed_to_load_images')} />
          ) : (
            <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" aria-label={t('msg.loading')} />
          )}
        </span>
      )}
    </span>
  );
}

interface EpubBookshelfProps {
  /** Stored books (metadata only), sorted by last read. */
  books: (EpubSummary & { coverFileId?: string | null })[];
  /** Current target-language code — the shelf only shows books in it. */
  l2Code: string;
  /** Loaded authoritative current-language count, independent of filtering. */
  cloudCapacity?: { count: number; limit: number } | null;
  /** Open a stored book at its saved chapter/page. */
  onOpenBook: (id: string) => void;
  /** Open a selected book before cloud upload completes. */
  onOpenImport?: (item: BookImport) => void;
  /** Remove a book from the shelf (deletes its stored handle). */
  onRemoveBook: (id: string) => void;
  /** Remove several books at once — the "remove every unreadable book" recovery,
   *  so a library that lost its bytes can be cleared without N clicks. */
  onRemoveBooks: (ids: string[]) => void;
  /** Called with readable .epub files plus any files that failed up front. */
  importing?: BookImport[];
  onFilesProcessed: (result: EpubUploadResult) => void;
  /** Id of the book currently being opened (shows a spinner on its card). */
  openingId: string | null;
  /** Books whose stored record could not be read, keyed by id — badged as
   *  "no longer readable" with a one-click Remove. */
  unreadable?: Record<string, EpubUnavailableKind>;
  /** Error message to display (e.g. parse failure from parent). */
  error?: string | null;
  /** Items on the account's shelf that this device does not hold (SPEC-130).
   *  Rendered after the local books: tap to download and open. */
  remoteBooks?: ShelfItem[];
  /** This device holds the bytes for a sha256 (the green check). */
  isOffline?: (sha256: string) => boolean;
  /** Download an online-only book onto this device, or drop the local copy. */
  onMakeOffline?: (item: ShelfItem) => void;
  onMakeOnlineOnly?: (item: ShelfItem) => void;
  /** True when the item is on the account's shelf (so it has a server copy). */
  isOnShelf?: (sha256: string) => boolean;
  /** Remote card tap: download and then open the book. */
  onOpenRemote?: (item: ShelfItem) => void;
  /** Remove a synced book from the account and this device. */
  onRemoveRemote?: (item: ShelfItem) => void;
  /** Download in flight, keyed by sha256 (0–1). */
  downloadProgress?: Record<string, number>;
  /** The sha256 currently being materialised, if any. */
  downloadingSha?: string | null;
  /** The book's last failed upload, if its upload stopped (SPEC-130 § States).
   *  The card says so and offers a retry; the local copy keeps working. */
  uploadFailed?: (sha256: string) => { error: string; at: number } | null;
  /** Books with an upload retry in flight, for the card's "Syncing…" state. */
  retryingUploads?: Set<string>;
  /** Retry one book's upload now. */
  onRetryUpload?: (sha256: string) => void;
}

/**
 * True when an event came from inside a card's own action menu. The menu stops
 * its events itself; this is the guard that keeps a future non-portaled render
 * (or a keyboard activation) from opening the book behind the menu.
 */
function fromCardMenu(event: React.SyntheticEvent): boolean {
  const target = event.target as HTMLElement | null;
  return Boolean(target?.closest?.('[data-book-menu]'));
}

/** A local book as the shelf API sees it, for the availability toggle. */
function asShelfItem(book: EpubSummary): ShelfItem {
  return {
    kind: 'ebook',
    sha256: book.id,
    fileId: book.id,
    l2: book.language ?? '',
    title: book.fileName ?? '',
    author: '',
    ocrMarkdown: null,
    byteSize: book.fileSize,
    mime: book.format === 'pdf' ? 'application/pdf' : 'application/epub+zip',
    addedAt: book.addedAt,
    lastOpenedAt: book.lastReadAt ?? null,
    updatedAt: book.addedAt,
  };
}

/**
 * "..." action menu for a book card.
 *
 * There is exactly ONE availability entry, and it only appears when the action
 * makes sense: a book that is on the account's shelf and held on this device can
 * be made online-only, and one that is on the shelf but not held here can be
 * made available offline. A local-only book (never uploaded) has no availability
 * action at all — offering "make online only" there would delete its only copy.
 *
 * Every row stops the event at the menu, so choosing an item never reaches the
 * card's own click/key handlers (which open the book).
 */
function BookActionsMenu({
  onRemove,
  onRetryUpload,
  availability,
}: {
  onRemove: () => void;
  /** Present only for a book whose upload stopped ("Upload failed"). */
  onRetryUpload?: () => void;
  availability?: { availableOffline: boolean; onToggle: () => void };
}) {
  const t = useT();
  const [open, setOpen] = useState(false);

  const choose = (run: () => void) => (event: React.MouseEvent) => {
    event.stopPropagation();
    event.preventDefault();
    setOpen(false);
    run();
  };

  return (
    <span data-book-menu className="contents" onClick={(e) => e.stopPropagation()}>
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t('action.more')}
          title={t('action.more')}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <MoreVertical className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-56 p-1"
        // The card underneath is clickable; nothing inside this menu may
        // activate it, by click or by key.
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {onRetryUpload && (
          <button
            type="button"
            onClick={choose(onRetryUpload)}
            className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-xs text-foreground transition-colors hover:bg-muted"
          >
            <RotateCw className="h-3.5 w-3.5" />
            {t('action.retry')}
          </button>
        )}
        {availability && (
          <button
            type="button"
            onClick={choose(availability.onToggle)}
            className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-xs text-foreground transition-colors hover:bg-muted"
          >
            {availability.availableOffline ? (
              <Cloud className="h-3.5 w-3.5" />
            ) : (
              <CloudDownload className="h-3.5 w-3.5" />
            )}
            {availability.availableOffline
              ? t('action.make_online_only')
              : t('action.make_available_offline')}
          </button>
        )}
        <button
          type="button"
          onClick={choose(onRemove)}
          className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-xs text-destructive transition-colors hover:bg-muted"
        >
          <Trash2 className="h-3.5 w-3.5" />
          {t('action.remove')}
        </button>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); setOpen(false); }}
          className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted"
        >
          <X className="h-3.5 w-3.5" />
          {t('action.cancel')}
        </button>
      </PopoverContent>
    </Popover>
    </span>
  );
}

export function EpubBookshelf({
  books,
  l2Code,
  cloudCapacity,
  onOpenBook,
  onOpenImport,
  onRemoveBook,
  onRemoveBooks,
  importing = [],
  onFilesProcessed,
  openingId,
  unreadable,
  error,
  remoteBooks,
  isOffline,
  onMakeOffline,
  onMakeOnlineOnly,
  isOnShelf,
  onOpenRemote,
  onRemoveRemote,
  downloadProgress,
  downloadingSha,
  uploadFailed,
  retryingUploads,
  onRetryUpload,
}: EpubBookshelfProps) {
  const t = useT();
  const locale = useLocale();
  const l2Primary = normalizeLanguageCode(l2Code);
  // Localized name in the current UI locale (e.g. 英语 for zh-Hans), so the
  // empty state never shows "No English books" inside a Chinese UI.
  const l2LocalizedName = displayLanguageName(l2Code, locale);
  // Books are tagged with the L2 they were uploaded under — no OPF language
  // sniffing. Only legacy untagged books still show in every language so
  // they can never silently disappear from the shelf.
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<BookShelfSort>('recent');
  const scroll = useRef<HTMLDivElement>(null);
  const latestSelection = importing.at(-1)?.id;
  const lastSelection = useRef(0);
  useEffect(() => {
    if (!latestSelection || latestSelection <= lastSelection.current) return;
    lastSelection.current = latestSelection;
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [latestSelection]);

  const activeHashes = new Set(importing.map(item => item.sha256));
  const visibleBooks = books.filter(
    b => !b.language || normalizeLanguageCode(b.language) === l2Primary,
  );
  // Use the same displayed-name matcher for local and online-only books.
  // A substring still matches a raw filename with its extension; NFC handles
  // canonically equivalent names from different filesystems.
  const q = filter.trim();
  const filteredBooks = visibleBooks.filter(
    (b) => bookBibliographicMatches(b, q),
  );

  /**
   * Online-only items for this language (SPEC-130). They are shelf contents for
   * the same reason local books are: making a book online-only is supposed to
   * replace its local card with a cloud card, not remove it from the shelf. An
   * untagged shelf item shows in every language, like an untagged local book.
   */
  const remoteVisible = (remoteBooks ?? []).filter(
    // Books only: the caller passes the account's whole shelf, and images are
    // the image reader's shelf (SPEC-130) — they must not appear as book cards.
    (item) =>
      !activeHashes.has(item.sha256) && item.kind === 'ebook' &&
      (!item.l2 || normalizeLanguageCode(item.l2) === l2Primary),
  );
  const filteredRemoteBooks = remoteVisible.filter(
    (item) => bookBibliographicMatches(item, q),
  );
  const shelfIsEmpty = visibleBooks.length === 0 && remoteVisible.length === 0;
  // A filter with no matches is not an empty shelf; pending imports are
  // visible shelf content even before their local/cloud records exist.
  const showShelfTitle = !importing.length && shelfIsEmpty;
  const quota = cloudCapacity && (
    <span className="shrink-0 whitespace-nowrap text-xs tabular-nums text-muted-foreground" data-testid="ebook-cloud-quota">
      {t('msg.epub_shelf_quota_count', { count: cloudCapacity.count, limit: cloudCapacity.limit })}
    </span>
  );

  // Books on screen whose record cannot be read. The bulk action only appears
  // for two or more: a single broken book has its own Remove on the card.
  const unreadableIds = filteredBooks
    .filter((b) => unreadable?.[b.id] ?? b.unavailable)
    .map((b) => b.id);

  return (
    <>
    {showShelfTitle && (
      <div className="mb-4 flex shrink-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <BookOpen className="h-6 w-6 shrink-0 self-center text-primary" />
        <h1 className="min-w-0 text-xl font-bold">{t('title.epub_reader')}</h1>
        {quota}
      </div>
    )}
    <div ref={scroll} className="flex min-h-0 flex-1 flex-col gap-6 overflow-auto">
      {!importing.length && books.length === 0 && remoteVisible.length === 0 ? (
        <>
          {/* Empty library — full-width upload row */}
          <EpubUpload onFilesProcessed={onFilesProcessed} error={error} compact />
          <p className="text-center text-sm text-muted-foreground">
            {t('msg.epub_library_empty')}
          </p>
        </>
      ) : !importing.length && shelfIsEmpty ? (
        <>
          {/* Books exist, but none match the current learning language */}
          <EpubUpload onFilesProcessed={onFilesProcessed} error={error} compact />
          <p className="text-center text-sm text-muted-foreground">
            {t('msg.epub_no_books_in_language', { language: l2LocalizedName })}
          </p>
        </>
      ) : (
        <section>
          {unreadableIds.length >= 2 && (
            <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3">
              <TriangleAlert className="h-4 w-4 flex-shrink-0 text-destructive" />
              <p className="min-w-0 flex-1 text-xs text-destructive">
                {t('msg.epub_unreadable_books', { n: unreadableIds.length })}
              </p>
              <Button variant="outline" size="sm" onClick={() => onRemoveBooks(unreadableIds)}>
                <Trash2 className="h-3.5 w-3.5" />
                {t('action.remove')}
              </Button>
            </div>
          )}

          {/* Filter the shelf by book name — full width, standard shadcn-styled
              input. Password-manager autofill is suppressed (this is a book
              filter, not a credential field). */}
          <div className="mb-3 flex flex-wrap items-center gap-2">
          <SearchField
            onClear={() => setFilter('')}
            clearLabel={t('action.clear')}
            wrapperClassName="min-w-0 flex-1 basis-40"
            type="text"
            name="book-filter"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            data-lpignore="true"
            data-1p-ignore="true"
            data-form-type="other"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t('placeholder.filter_books_metadata')}
            aria-label={t('placeholder.filter_books_metadata')}
            className="flex h-10 w-full rounded-md border border-border bg-background pl-9 pr-9 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
          />

          <div className="relative shrink-0">
          <ArrowDownUp aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <select
            aria-label={t('msg.sort_by', { sortBy: t('sort.' + sort) })}
            value={sort}
            onChange={event => setSort(event.target.value as BookShelfSort)}
            className="h-10 rounded-md border border-border bg-background ps-9 text-sm text-foreground"
          >
            {BOOK_SHELF_SORT_OPTIONS.map(option => <option key={option} value={option}>{t('sort.' + option)}</option>)}
          </select>
          </div>
          {quota}
          </div>

          {!importing.length && q && filteredBooks.length === 0 && filteredRemoteBooks.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t('msg.no_results')}</p>
          ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
            {sortedBookShelfRows(filteredBooks, importing, filteredRemoteBooks, sort, l2Code).map(row => {
              if ('remote' in row) {
                const item = row.remote;
              const bibliographic = bookBibliographicDisplay(item);
              const pageCount = pdfShelfPageCount(item);
              const pageCountLabel = pageCount === null ? null : t('msg.pdf_page_count', { count: pageCount });
              const displayName = bibliographic.title || item.fileId.slice(0, 8);
              const progress = downloadProgress?.[item.sha256];
              const busy = downloadingSha === item.sha256;
              return (
                <div
                  key={item.sha256}
                  role="button"
                  tabIndex={0}
                  title={bibliographic.fileName || displayName}
                  onClick={(e) => {
                    if (busy || fromCardMenu(e)) return;
                    (onOpenRemote ?? onMakeOffline)?.(item);
                  }}
                  onKeyDown={(e) => {
                    if (busy || fromCardMenu(e)) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      (onOpenRemote ?? onMakeOffline)?.(item);
                    }
                  }}
                  className="group flex cursor-pointer flex-col items-start gap-2 rounded-lg p-2 transition-colors hover:bg-muted/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden rounded-md border border-border bg-muted">
                    {item.coverFileId ? (
                      <CoverPreview key={item.coverFileId} fileId={item.coverFileId} />
                    ) : (
                      <GeneratedBookCover name={displayName} />
                    )}
                    {isPdfShelfBook(item) && <PdfCoverBadge />}
                    {busy && (
                      <div className="absolute inset-0 flex items-center justify-center bg-background/60">
                        <Loader2 className="h-6 w-6 animate-spin text-primary" />
                      </div>
                    )}
                  </div>
                  <div className="flex w-full items-center gap-1">
                    <span className="min-w-0 flex-1 line-clamp-2 [overflow-wrap:anywhere] text-sm font-medium text-foreground">
                      {displayName}
                    </span>
                    <BookActionsMenu
                      onRemove={() => (onRemoveRemote ?? (() => onRemoveBook(item.sha256)))?.(item)}
                      availability={{
                        availableOffline: false,
                        onToggle: () => onMakeOffline?.(item),
                      }}
                    />
                  </div>
                  {(bibliographic.author || bibliographic.publicationYear != null) && (
                    <div className="-mt-1.5 w-full truncate text-xs text-muted-foreground">
                      <span data-testid="book-byline">{bookBibliographicByline(bibliographic)}</span>
                    </div>
                  )}
                  {busy && progress !== undefined ? (
                    <span className="w-full">
                      <span className="mb-1 block text-xs text-muted-foreground">
                        {t('msg.downloading', { pct: Math.round(progress * 100) })}
                      </span>
                      <span className="block h-1 w-full overflow-hidden rounded-full bg-muted">
                        <span
                          className="block h-full rounded-full bg-primary"
                          style={{ width: `${Math.round(progress * 100)}%` }}
                        />
                      </span>
                    </span>
                  ) : (
                    <span className="w-full truncate text-xs text-muted-foreground" data-testid="book-availability-line">{bookShelfAvailabilityLine(pageCountLabel, t('msg.online_only'))}</span>
                  )}
                </div>
              );
              }
              if ('item' in row) {
                const { item } = row;
                const cover = books.find(book => book.id === (item.localId ?? item.sha256))?.coverUrl;
                const title = item.title || item.fileName.replace(/\.(epub|pdf)$/i, '');
                const pct = item.progress ?? 0;
                const canOpen = Boolean(onOpenImport || item.localId);
                const opening = openingId === `import-${item.id}` || Boolean(item.localId && openingId === item.localId);
                const open = () => {
                  if (openingId !== null) return;
                  if (onOpenImport) onOpenImport(item);
                  else if (item.localId) onOpenBook(item.localId);
                };
                return (
                  <div key={`import-${item.id}`} role={canOpen ? 'button' : undefined}
                    tabIndex={canOpen ? 0 : undefined} aria-label={canOpen ? title : undefined}
                    aria-disabled={canOpen ? openingId !== null : undefined} aria-busy="true"
                    onClick={canOpen ? open : undefined}
                    onKeyDown={canOpen ? e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } } : undefined}
                    className={`group flex min-w-0 flex-col gap-2 rounded-lg p-2 ${canOpen ? 'cursor-pointer transition-colors hover:bg-muted/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary' : ''}`}>
                    <div className="relative flex aspect-[2/3] w-full items-center justify-center overflow-hidden rounded-md border border-border bg-muted opacity-50">
                      {cover ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={cover} alt="" className="h-full w-full object-cover" />
                      ) : <BookOpen className="size-8 animate-pulse text-muted-foreground" />}
                      {isPdfShelfBook(item) && <PdfCoverBadge />}
                      {opening && <Loader2 className="absolute inset-0 m-auto h-6 w-6 animate-spin text-primary" />}
                    </div>
                    <span className="line-clamp-2 break-words text-sm font-medium text-muted-foreground">{title}</span>
                    <div className="text-xs text-muted-foreground">
                      {t(importStatus(item), { pct })}
                      <div role="progressbar" aria-label={title} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
                        className="mt-1 h-1 w-full overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  </div>
                );
              }
              const { book } = row;
              const pct = book.totalChars > 0
                ? Math.min(100, Math.round((book.readChars / book.totalChars) * 100))
                : null;
              const unavailable = unreadable?.[book.id] ?? book.unavailable;
              // A book whose stored record is unreadable may have no name of its
              // own (the name lived in the record that cannot be read). Keep the
              // title SHORT — the explanation ("could not read this file…") is
              // the recovery notice's job, and a long sentence repeated on every
              // card says nothing about which book is which.
              const bibliographic = bookBibliographicDisplay(book);
              const pageCount = pdfShelfPageCount(book);
              const displayName = bibliographic.title || t('msg.epub_unreadable_book');
              // SPEC-130 § States: a stopped upload is *not* a silent local
              // copy. The card says "Upload failed" and offers a retry; the
              // book itself keeps opening from this device.
              const failed = unavailable ? null : uploadFailed?.(book.id) ?? null;
              const retrying = retryingUploads?.has(book.id) ?? false;
              return (
                <div
                  key={book.id}
                  role="button"
                  tabIndex={0}
                  aria-disabled={openingId !== null}
                  title={book.fileName || displayName}
                  onClick={(e) => {
                    if (openingId !== null || fromCardMenu(e)) return;
                    onOpenBook(book.id);
                  }}
                  onKeyDown={(e) => {
                    if (openingId !== null || fromCardMenu(e)) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenBook(book.id);
                    }
                  }}
                  className={`group flex cursor-pointer flex-col items-start gap-2 rounded-lg p-2 transition-colors hover:bg-muted/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${openingId !== null ? 'opacity-70' : ''} ${unavailable ? 'border border-destructive/40 bg-destructive/5' : ''}`}
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden rounded-md border border-border bg-muted">
                    {book.coverUrl && !unavailable ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={book.coverUrl}
                        alt={book.fileName}
                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                    ) : unavailable ? (
                      <div className="flex h-full w-full items-center justify-center">
                        <TriangleAlert className="h-8 w-8 text-destructive/70" />
                      </div>
                    ) : book.coverFileId ? (
                      <CoverPreview key={book.coverFileId} fileId={book.coverFileId} />
                    ) : (
                      <GeneratedBookCover name={displayName} />
                    )}
                    {openingId === book.id && (
                      <div className="absolute inset-0 flex items-center justify-center bg-background/60">
                        <Loader2 className="h-6 w-6 animate-spin text-primary" />
                      </div>
                    )}
                    {isPdfShelfBook(book) && <PdfCoverBadge />}
                    {/* Available offline on this device (SPEC-130). Device
                        state, not the account's: another device may not hold
                        the copy. */}
                    {isOffline?.(book.id) && (
                      <span
                        className="absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-background/90 text-primary shadow-sm"
                        title={t('msg.available_offline')}
                        aria-label={t('msg.available_offline')}
                      >
                        <Check className="h-3 w-3" strokeWidth={3} />
                      </span>
                    )}
                    {failed && (
                      <span
                        className="absolute left-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-background/90 text-destructive shadow-sm"
                        title={t('msg.sync_failed')}
                        aria-label={t('msg.sync_failed')}
                      >
                        <TriangleAlert className="h-3 w-3" />
                      </span>
                    )}
                  </div>

                  {/* Title + "..." action menu */}
                  <div className="flex w-full items-center gap-1">
                    <span className="min-w-0 flex-1 line-clamp-2 [overflow-wrap:anywhere] text-sm font-medium text-foreground">
                      {displayName}
                    </span>
                    <BookActionsMenu
                      onRemove={() => {
                        // Recovery discards a broken local file only. A normal
                        // removal of a downloaded title also removes its row.
                        if (!unavailable && isOnShelf?.(book.id) && onRemoveRemote) {
                          onRemoveRemote(asShelfItem(book));
                        } else {
                          onRemoveBook(book.id);
                        }
                      }}
                      onRetryUpload={
                        failed && onRetryUpload ? () => onRetryUpload(book.id) : undefined
                      }
                      availability={
                        // Only an item on the account's shelf can move between
                        // "offline copy" and "online only". A local-only book
                        // gets no availability action (see BookActionsMenu).
                        isOnShelf?.(book.id)
                          ? {
                              availableOffline: isOffline?.(book.id) ?? false,
                              onToggle: () =>
                                isOffline?.(book.id)
                                  ? onMakeOnlineOnly?.(asShelfItem(book))
                                  : onMakeOffline?.(asShelfItem(book)),
                            }
                          : undefined
                      }
                    />
                  </div>

                  {/* Unreadable record: the card is badged (warning icon +
                      destructive tint) and offers the single recovery step
                      (remove, then import the file again). The explanation
                      lives in the shelf's recovery notice. */}
                  {(bibliographic.author || bibliographic.publicationYear != null) && (
                    <div className="-mt-1.5 w-full truncate text-xs text-muted-foreground">
                      <span data-testid="book-byline">{bookBibliographicByline(bibliographic)}</span>
                    </div>
                  )}
                  {pageCount !== null && <span data-testid="book-page-count" className="w-full truncate text-xs text-muted-foreground">{t('msg.pdf_page_count', { count: pageCount })}</span>}
                  {unavailable ? (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); onRemoveBook(book.id); }}
                      className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-destructive transition-colors hover:bg-destructive/10"
                    >
                      <Trash2 className="h-3 w-3" />
                      {t('action.remove')}
                    </button>
                  ) : failed ? (
                    /* Upload failed: the local copy still works, so the card
                       offers the retry instead of pretending it is synced. */
                    <div className="flex w-full flex-wrap items-center gap-1">
                      <span className="min-w-0 flex-1 text-xs text-destructive">
                        {t('msg.sync_failed')}
                      </span>
                      <button
                        type="button"
                        disabled={retrying}
                        onClick={(e) => { e.stopPropagation(); onRetryUpload?.(book.id); }}
                        aria-label={retrying ? t('msg.syncing') : `${t('msg.sync_failed')} ${t('action.retry')}`}
                        className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-foreground transition-colors hover:bg-muted disabled:opacity-60"
                      >
                        {retrying ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <RotateCw className="h-3 w-3" />
                        )}
                        {retrying ? t('msg.syncing') : t('action.retry')}
                      </button>
                    </div>
                  ) : pct !== null && (
                    <span className="w-full">
                      <span className="mb-1 block text-xs text-muted-foreground">
                        {t('msg.epub_progress', { pct })}
                      </span>
                      <span className="block h-1 w-full overflow-hidden rounded-full bg-muted">
                        <span
                          className="block h-full rounded-full bg-primary"
                          style={{ width: `${pct}%` }}
                        />
                      </span>
                    </span>
                  )}
                </div>
              );
            })}
            {/* Add-a-book slot — dashed tile after the last book */}
            <EpubUpload onFilesProcessed={onFilesProcessed} error={error} slot />
          </div>
          )}
        </section>
      )}
    </div>
    </>
  );
}
