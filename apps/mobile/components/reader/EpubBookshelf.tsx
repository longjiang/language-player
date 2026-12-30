import { field } from '@/components/ui/presentation';
import { cn } from '@/lib/utils';
import { usePalette } from '@/hooks/use-palette';
import { PageHeading } from '@/components/ui/page-heading';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Image, FlatList, Alert, ActivityIndicator, Platform, type ViewToken } from 'react-native';
import { MenuView } from '@/components/ui/menu-view';
import { Pressable } from '@/components/ui/pressable';
import {
  ArrowDownUp, ChevronDown, BookOpen, Check, Cloud, CloudDownload, MoreVertical, Trash2, TriangleAlert, Upload,
} from 'lucide-react-native';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { baseCode, BOOK_IMPORT_FORMATS } from '@langplayer/utils';
import { PdfCoverBadge } from "./PdfCoverBadge";
import { bookBibliographicDisplay, bookBibliographicMatches, bookShelfRows, BOOK_SHELF_SORT_OPTIONS, sortedBookShelfRows, type BookShelfSort, importStatus, isPdfShelfBook, pdfShelfPageCount, bookShelfAvailabilityLine, type BookImport, type ShelfItem } from '@langplayer/shared';
import { ICON_MUTED, ICON_DESTRUCTIVE } from '@/lib/theme-colors';
import { Button, buttonTextClass } from '@/components/ui/button';
import { SearchBar } from '@/components/ui/search-bar';
import type { EpubSummary } from '@/lib/epub-store';
import { getBookCover, discardBookCover } from '@/lib/book-cover-cache';
import { GeneratedBookCover } from './GeneratedBookCover';

function CoverPreview({ owner, fileId, resolved }: {
  owner: string | null | undefined; fileId: string; resolved: Map<string, string>;
}) {
  const t = useT();
  const [uri, setUri] = useState<string | undefined>(() => resolved.get(fileId));
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const retryEpoch = useRef(0);
  useEffect(() => {
    const epoch = ++retryEpoch.current;
    let active = true;
    const retained = resolved.get(fileId);
    if (retained) {
      setUri(retained); setFailed(false);
    } else {
      setUri(undefined); setFailed(false);
      void getBookCover(owner, fileId).then(url => {
        // A successfully authorized file can finish after its tile scrolls
        // away. The map is scoped to this visit, owner and language.
        if (url) {
          resolved.delete(fileId);
          resolved.set(fileId, url);
          while (resolved.size > 256) resolved.delete(resolved.keys().next().value!);
        }
        if (active && epoch === retryEpoch.current) { setUri(url ?? undefined); setFailed(!url); }
      }, () => { if (active) setFailed(true); });
    }
    return () => { active = false; ++retryEpoch.current; };
  }, [owner, fileId, retry, resolved]);
  return uri ? (
    <Image source={{ uri }} className="absolute inset-0 h-full w-full" resizeMode="cover" resizeMethod="resize" onError={() => {
      if (resolved.get(fileId) === uri) resolved.delete(fileId);
      setUri(undefined);
      if (owner && retry === 0) {
        const epoch = ++retryEpoch.current;
        void discardBookCover(owner, fileId).then(() => { if (epoch === retryEpoch.current) setRetry(1); });
      } else setFailed(true);
    }} />
  ) : (
    <View className="absolute inset-0 items-center justify-center bg-muted">
      {failed ? <TriangleAlert size={28} color={ICON_MUTED} accessibilityLabel={t('msg.failed_to_load_images')} /> : <ActivityIndicator color={ICON_MUTED} accessibilityLabel={t('msg.loading')} />}
    </View>
  );
}

/**
 * What one availability menu choice means. `localBookId` is the local handle of
 * the book this action is about (empty for an online-only card): mobile's local
 * id is name-derived, not the sha256, so the caller needs it to drop exactly
 * this device's copy.
 */
export interface AvailabilityToggle {
  sha256: string;
  /** True when the menu row was "Make online only" (this device holds the bytes). */
  availableOffline: boolean;
  localBookId: string;
}

interface EpubBookshelfProps {
  owner?: string | null;
  /** Stored books (metadata only), sorted by last read. */
  books: (EpubSummary & { coverFileId?: string | null })[];
  /** Current target-language code — the shelf only shows books in it. */
  l2Code: string;
  /** Localized name of the target language (empty-state message). */
  l2Name: string;
  /** Id of the book currently being opened (spinner on its card). */
  openingId: string | null;
  /** Remove several books at once (the bulk unreadable recovery). */
  onRemoveBooks: (ids: string[]) => void;
  /** Books currently being imported — one provisional card each. */
  importing?: BookImport[];
  failedUploads?: ReadonlySet<string>;
  onRetryUpload?: (id: string) => void;
  /** Localized import/parse error to display. */
  error?: string | null;
  /** Open a stored book at its saved location (straight to content). */
  onOpenBook: (id: string) => void;
  /** Remove a book from the shelf. */
  onRemoveBook: (id: string) => void;
  /** Import a new EPUB (document picker). */
  onAddBook: () => void;
  /** True while the shelf is loading for the first time. */
  loading?: boolean;
  /** Items on the account's shelf that this device does not hold (SPEC-130).
   *  Rendered after the local books: tap to download and open. */
  remoteBooks?: ShelfItem[];
  /** This device holds the bytes for a sha256 (the green check). */
  isOffline?: (sha256: string) => boolean;
  /** True when the item is on the account's shelf (so it has a server copy). */
  isOnShelf?: (sha256: string) => boolean;
  /** The single availability menu entry (download, or drop the local copy). */
  onToggleAvailability?: (toggle: AvailabilityToggle) => void;
  /** Remote card tap: download and then open the book. */
  onOpenRemote?: (item: ShelfItem) => void;
  /** Remove an online-only item from the account's shelf on every device. */
  onRemoveShelfItem?: (item: ShelfItem) => void;
  /** Download in flight, keyed by sha256 (0–1). */
  downloadProgress?: Record<string, number>;
  /** The sha256 currently being materialised, if any. */
  downloadingSha?: string | null;
}

type LocalShelfRow = ReturnType<typeof bookShelfRows<EpubBookshelfProps['books'][number]>>[number];
type ShelfGridItem =
  | { key: string; type: 'local'; row: LocalShelfRow }
  | { key: string; type: 'remote'; item: ShelfItem }
  | { key: string; type: 'add' };

/**
 * Per-book EPUB bookshelf (SPEC-049 §9.2/9.3): cover tiles with reading
 * progress, a native "…" action menu (iOS UIMenu / Android PopupMenu via
 * `@react-native-menu/menu`), an add-a-book slot, and a language filter that
 * only shows books tagged with the current L2 (books are tagged with the L2
 * they were uploaded under — no OPF language sniffing; only legacy untagged
 * books appear everywhere so they never disappear).
 *
 * SPEC-130 adds the account's shelf: online-only cards (cloud icon, tap
 * downloads then opens), a small green check on items this device holds, and
 * exactly ONE availability entry in the action menu.
 */
export function EpubBookshelf({
  owner,
  books,
  l2Code,
  l2Name,
  openingId,
  importing = [],
  failedUploads,
  onRetryUpload,
  error,
  onOpenBook,
  onRemoveBook,
  onRemoveBooks,
  onAddBook,
  loading = false,
  remoteBooks,
  isOffline,
  isOnShelf,
  onToggleAvailability,
  onOpenRemote,
  onRemoveShelfItem,
  downloadProgress,
  downloadingSha,
}: EpubBookshelfProps) {
  const t = useT();
  const colors = usePalette();
  const { width: windowWidth } = useResponsive();
  // Covers whose file:// URI can't be resolved (e.g. a purged temp cover)
  // fall back to the placeholder icon instead of an empty tile.
  const [coverFailedIds, setCoverFailedIds] = useState<Set<string>>(new Set());
  /** Bookshelf name filter — case-insensitive match on the file name. */
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<BookShelfSort>('recent');

  // The FlatList may unmount an offscreen tile, but its resolved file path
  // is tiny. Retain paths, never decoded image objects or signed URLs.
  const resolvedCovers = useMemo(() => new Map<string, string>(), [owner, l2Code]);
  const [visibleKeys, setVisibleKeys] = useState<ReadonlySet<string>>(new Set());
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken<ShelfGridItem>[] }) => {
    const keys = new Set(viewableItems.map(({ item }) => item.key));
    setVisibleKeys(previous =>
      previous.size === keys.size && [...keys].every(key => previous.has(key)) ? previous : keys,
    );
  }).current;
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 10 }).current;

  // iOS SF Symbol for a menu item; Android's PopupMenu renders text-only, so
  // no image is passed there. `imageColor` is REQUIRED on New-Architecture
  // builds running iOS 26+ (see ChannelActionsMenu) — the remove action uses
  // the destructive color so the icon matches the red label.
  const sf = (name: string) => (Platform.OS === 'ios' ? name : undefined);

  const columns = windowWidth >= 1280 ? 5 : windowWidth >= 768 ? 4 : windowWidth >= 640 ? 3 : 2;
  const gap = 16;
  const cardWidth = Math.floor((windowWidth - 32 - gap * (columns - 1)) / columns);

  const scroll = useRef<FlatList<ShelfGridItem>>(null);
  const latestSelection = importing.at(-1)?.id;
  const lastSelection = useRef(0);
  useEffect(() => {
    if (!latestSelection || latestSelection <= lastSelection.current) return;
    lastSelection.current = latestSelection;
    scroll.current?.scrollToOffset({ offset: 0, animated: false });
  }, [latestSelection]);

  const activeHashes = new Set(importing.map(item => item.sha256));
  const visibleBooks = books.filter(
    (b) => !b.language || baseCode(b.language) === baseCode(l2Code),
  );

  /**
   * Online-only items for this language (SPEC-130). They are shelf contents for
   * the same reason local books are: making a book online-only is supposed to
   * replace its local card with a cloud card, not remove it from the shelf. An
   * untagged shelf item shows in every language, like an untagged local book.
   */
  const remoteVisible = (remoteBooks ?? []).filter(
    // Books only: the screen passes the account's whole shelf, and images are
    // the image reader's shelf (SPEC-130) — they must not appear as book cards.
    (item) =>
      !activeHashes.has(item.sha256) && item.kind === 'ebook' &&
      (!item.l2 || baseCode(item.l2) === baseCode(l2Code)),
  );

  // Both local files and online-only cards share the same case-insensitive,
  // Unicode-normalized name match. Match what the user sees (including the
  // fallback name for unreadable/untitled items) without dropping either pool.
  const q = filter.trim();
  const filteredBooks = q
    ? visibleBooks.filter((b) => bookBibliographicMatches({ ...b, fileName: b.fileName || t('msg.epub_unreadable_book'), bookTitle: b.bookTitle || b.title }, q))
    : visibleBooks;
  const filteredRemote = q
    ? remoteVisible.filter((item) => bookBibliographicMatches({ ...item, title: item.title || item.sha256.slice(0, 8) }, q))
    : remoteVisible;

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator size="large" color={ICON_MUTED} />
      </View>
    );
  }

  // The "no books yet" empty states must not hide in-flight import skeletons,
  // and an online-only item is a book on the shelf like any other.
  // Books on screen whose stored file can no longer be read.
  const unreadableIds = filteredBooks.filter((b) => b.unavailable).map((b) => b.id);

  const shelfIsEmpty = visibleBooks.length === 0 && remoteVisible.length === 0;
  const showEmptyState = books.length === 0 && importing.length === 0 && remoteVisible.length === 0;
  const showNoLanguage = !showEmptyState && shelfIsEmpty && importing.length === 0;

  /** One-click recovery for a book whose file can no longer be read: remove
   *  the entry (the file is already gone), then import it again. */
  const confirmRemove = (book: EpubSummary) => {
    Alert.alert(
      book.fileName,
      t('msg.confirm_delete_book', { title: book.fileName }),
      [
        { text: t('action.cancel'), style: 'cancel' },
        { text: t('action.remove'), style: 'destructive', onPress: () => onRemoveBook(book.id) },
      ],
    );
  };

  /** Remove an online-only item from the account's shelf (every device). */
  const confirmRemoveRemote = (item: ShelfItem) => {
    Alert.alert(
      item.title || item.sha256.slice(0, 8),
      t('msg.confirm_delete_book', { title: item.title || item.sha256.slice(0, 8) }),
      [
        { text: t('action.cancel'), style: 'cancel' },
        {
          text: t('action.remove'),
          style: 'destructive',
          onPress: () => onRemoveShelfItem?.(item),
        },
      ],
    );
  };

  const noResults = !importing.length && q.length > 0 && !filteredBooks.length && !filteredRemote.length;
  const grid: ShelfGridItem[] = showEmptyState || showNoLanguage || noResults ? [] : [
    ...sortedBookShelfRows(filteredBooks, importing, filteredRemote, sort, l2Code).map((row): ShelfGridItem =>
      'remote' in row
        ? { type: 'remote', key: `remote-${row.remote.sha256}`, item: row.remote }
        : { type: 'local', key: 'item' in row ? `import-${row.item.id}` : `local-${row.book.id}`, row }
    ),
    { type: 'add', key: 'add' },
  ];

  const renderLocal = (row: LocalShelfRow) => {
    if ('item' in row) {
      const { item } = row;
      return <ImportingBookCard key={`import-${item.id}`} width={cardWidth} item={item} />;
    }
    const { book } = row;
    const pageCount = pdfShelfPageCount(book);
    const bibliography = bookBibliographicDisplay({ ...book, fileName: book.fileName || t('msg.epub_unreadable_book'), bookTitle: book.bookTitle || book.title });
    const showCover = visibleKeys.has(`local-${book.id}`);
    const pct = book.totalChars > 0
      ? Math.min(100, Math.round((book.readChars / book.totalChars) * 100))
      : null;
    // Availability is keyed by the SHA-256 (the shelf key), which a
    // local book carries as `bookId` — not by its local handle.
    const sha256 = book.bookId ?? '';
    const failed = failedUploads?.has(book.id) && !isOnShelf?.(sha256);
    const availableOffline = sha256 ? isOffline?.(sha256) ?? false : false;
    const onShelf = sha256 ? isOnShelf?.(sha256) ?? false : false;
    return (
      <View key={book.id} style={{ width: cardWidth }}>
        <Pressable
          accessibilityRole="button"
          disabled={openingId !== null}
          onPress={() => onOpenBook(book.id)}
          className={`rounded-xl bg-card p-2 active:bg-muted ${openingId !== null ? 'opacity-70' : ''}`}
        >
          {/* Cover. A book whose stored file can no longer be read is
              badged (warning icon + destructive tint) and never shows a
              cover: the file it came from is gone. */}
          <View
            className={`relative w-full overflow-hidden rounded-lg border bg-muted ${book.unavailable ? 'border-destructive/40 bg-destructive/5' : 'border-border'}`}
            style={{ aspectRatio: 2 / 3 }}
          >
            {book.unavailable ? (
              <View className="h-full w-full items-center justify-center">
                <TriangleAlert size={32} color={ICON_DESTRUCTIVE} />
              </View>
            ) : showCover && book.coverUrl && !coverFailedIds.has(book.id) ? (
              <Image
                source={{ uri: book.coverUrl }}
                className="h-full w-full"
                resizeMode="cover" resizeMethod="resize"
                onError={() =>
                  setCoverFailedIds((prev) => {
                    const next = new Set(prev);
                    next.add(book.id);
                    return next;
                  })
                }
              />
            ) : !book.coverUrl && !book.coverFileId ? (
              <GeneratedBookCover name={bibliography.title} width={cardWidth - 16} />
            ) : (
              <View className="h-full w-full items-center justify-center">
                {coverFailedIds.has(book.id) && !book.coverFileId ? <TriangleAlert size={28} color={ICON_MUTED} /> : null}
              </View>
            )}
            {showCover && !book.unavailable && (!book.coverUrl || coverFailedIds.has(book.id)) && book.coverFileId && (
              <CoverPreview key={`${owner}:${l2Code}:${book.coverFileId}`} owner={owner} fileId={book.coverFileId} resolved={resolvedCovers} />
            )}
            {openingId === book.id && (
              <View className="absolute inset-0 items-center justify-center bg-background/60">
                <ActivityIndicator size="small" color={ICON_MUTED} />
              </View>
            )}
            {isPdfShelfBook(book) && <PdfCoverBadge />}
            {/* Available offline on this device (SPEC-130). Device
                state, not the account's: another device may not hold
                the copy. */}
            {availableOffline && (
              <View
                className="absolute bottom-1 right-1 h-5 w-5 items-center justify-center rounded-full bg-background/90"
                accessibilityLabel={t('msg.available_offline')}
              >
                <Check size={12} color={colors.highlightForeground} strokeWidth={3} />
              </View>
            )}
          </View>

          {/* Title row — right padding keeps the truncated title
              clear of the "…" button, which floats above as a
              sibling of the opening Pressable (see below). */}
          <View className="mt-2 gap-0.5">
            <Text
              className={`min-w-0 pr-8 text-sm font-semibold ${book.unavailable ? 'text-destructive' : 'text-foreground'}`}
              numberOfLines={2}
            >
              {bibliography.title}
            </Text>
            <BibliographicSubtitle {...bibliography} />
            {pageCount !== null && <Text className="text-xs text-muted-foreground" numberOfLines={1}>{t('msg.pdf_page_count', { count: pageCount })}</Text>}
          </View>
          {book.unavailable ? (
            <Text className="mt-1 text-xs text-destructive" numberOfLines={2}>
              {t('msg.epub_file_unreadable')}
            </Text>
          ) : !failed && pct !== null && (
            <View className="mt-2 w-full">
              <Text className="mb-1 text-xs text-muted-foreground">
                {t('msg.epub_progress', { pct })}
              </Text>
              <View className="h-1 w-full overflow-hidden rounded-full bg-muted">
                <View className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
              </View>
            </View>
          )}
        </Pressable>

        {failed && !book.unavailable && (
          <Pressable onPress={() => onRetryUpload?.(book.id)} accessibilityRole="button" className="px-2 pb-2">
            <Text className="text-xs text-destructive">{t('msg.sync_failed')}</Text>
            <Text className="text-xs text-highlight-foreground">{t('action.retry')}</Text>
          </Pressable>
        )}
        {/* "…" action menu — native UIMenu (iOS) / PopupMenu
            (Android) via MenuView (same pattern as ChannelActionsMenu).
            Rendered OUTSIDE the opening Pressable, as an absolutely
            positioned sibling over the title row, so a tap on the
            menu can never bubble to the book-open handler. */}
        <View
          className="absolute z-10"
          style={{ right: 2, top: 10 + (cardWidth - 16) * 1.5 }}
        >
          <MenuView
            onPressAction={({ nativeEvent }) => {
              if (nativeEvent.event === 'availability') {
                // Exactly ONE availability entry: a book that is on
                // the account's shelf and held here can be made
                // online-only, one that is on the shelf but not held
                // here can be made available offline. A local-only
                // book gets no entry at all — "make online only"
                // there would delete its only copy.
                onToggleAvailability?.({
                  sha256,
                  availableOffline,
                  localBookId: book.id,
                });
              } else if (nativeEvent.event === 'remove') {
                confirmRemove(book);
              }
            }}
            actions={[
              ...(onShelf
                ? [{
                    id: 'availability',
                    title: availableOffline
                      ? t('action.make_online_only')
                      : t('action.make_available_offline'),
                    image: sf(availableOffline ? 'cloud' : 'icloud.and.arrow.down'),
                    imageColor: ICON_MUTED,
                  }]
                : []),
              {
                id: 'remove',
                title: t('action.remove'),
                attributes: { destructive: true },
                image: sf('trash'),
                imageColor: ICON_DESTRUCTIVE,
              },
            ]}
          >
            <Pressable
              className="size-9 items-center justify-center rounded-xl active:bg-muted"
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t('action.more')}
            >
              <MoreVertical size={17} color={colors.mutedForeground} />
            </Pressable>
          </MenuView>
        </View>
      </View>
    );
  };

  const renderRemote = (item: ShelfItem) => {
    const pageCount = pdfShelfPageCount(item);
    const pageCountLabel = pageCount === null ? null : t('msg.pdf_page_count', { count: pageCount });
    const bibliography = bookBibliographicDisplay({ ...item, title: item.title || item.sha256.slice(0, 8) });
    const progress = downloadProgress?.[item.sha256];
    const busy = downloadingSha === item.sha256;
    const showCover = visibleKeys.has(`remote-${item.sha256}`);
    return (
      <View key={`remote-${item.sha256}`} style={{ width: cardWidth }}>
        <Pressable
          onPress={() => {
            // Opening is the card tap's job; a download in flight must
            // not start a second one.
            if (busy || openingId !== null) return;
            onOpenRemote?.(item);
          }}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={[bibliography.title, bibliography.author, bibliography.publicationYear, isPdfShelfBook(item) ? "PDF" : ""].filter(Boolean).join(", ")}
          className="rounded-xl bg-card p-2 active:bg-muted"
        >
          <View
            className="relative w-full overflow-hidden rounded-lg border border-border bg-muted"
            style={{ aspectRatio: 2 / 3 }}
          >
            {!item.coverFileId && <GeneratedBookCover name={bibliography.title} width={cardWidth - 16} />}
            {showCover && item.coverFileId && <CoverPreview key={`${owner}:${l2Code}:${item.coverFileId}`} owner={owner} fileId={item.coverFileId} resolved={resolvedCovers} />}
            {isPdfShelfBook(item) && <PdfCoverBadge />}
            {busy && (
              <View className="absolute inset-0 items-center justify-center bg-background/60">
                <ActivityIndicator size="small" color={ICON_MUTED} />
              </View>
            )}
          </View>

          <View className="mt-2 gap-0.5">
            <Text
              className="min-w-0 pr-8 text-sm font-semibold text-foreground"
              numberOfLines={2}
            >
              {bibliography.title}
            </Text>
            <BibliographicSubtitle {...bibliography} />
          </View>
          {busy && progress !== undefined ? (
            <View className="mt-2 w-full">
              <Text className="mb-1 text-xs text-muted-foreground">
                {t('msg.downloading', { pct: Math.round(progress * 100) })}
              </Text>
              <View className="h-1 w-full overflow-hidden rounded-full bg-muted">
                <View
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${Math.round(progress * 100)}%` }}
                />
              </View>
            </View>
          ) : (
            <Text className="mt-1 text-xs text-muted-foreground" numberOfLines={1}>{bookShelfAvailabilityLine(pageCountLabel, t('msg.online_only'))}</Text>
          )}
        </Pressable>

        <View
          className="absolute z-10"
          style={{ right: 2, top: 10 + (cardWidth - 16) * 1.5 }}
        >
          <MenuView
            onPressAction={({ nativeEvent }) => {
              if (nativeEvent.event === 'availability') {
                onToggleAvailability?.({
                  sha256: item.sha256,
                  availableOffline: false,
                  localBookId: '',
                });
              } else if (nativeEvent.event === 'remove') {
                confirmRemoveRemote(item);
              }
            }}
            actions={[
              {
                id: 'availability',
                title: t('action.make_available_offline'),
                image: sf('icloud.and.arrow.down'),
                imageColor: ICON_MUTED,
              },
              {
                id: 'remove',
                title: t('action.remove'),
                attributes: { destructive: true },
                image: sf('trash'),
                imageColor: ICON_DESTRUCTIVE,
              },
            ]}
          >
            <Pressable
              className="size-9 items-center justify-center rounded-xl active:bg-muted"
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={t('action.more')}
            >
              <MoreVertical size={17} color={colors.mutedForeground} />
            </Pressable>
          </MenuView>
        </View>
      </View>
    );
  };

  const header = (
    <>
      {(showEmptyState || showNoLanguage) && (
        <PageHeading compact icon={BookOpen} title={t('title.epub_reader')} className="mb-4" />
      )}
      {error ? (
        <View className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3">
          <Text className="text-sm text-destructive">{error}</Text>
        </View>
      ) : null}

      {showEmptyState ? (
        <>
          <AddBookTile width={cardWidth} onPress={onAddBook} t={t} />
          <Text className="mt-6 text-center text-sm text-muted-foreground">
            {t('msg.epub_library_empty')}
          </Text>
        </>
      ) : showNoLanguage ? (
        <>
          <AddBookTile width={cardWidth} onPress={onAddBook} t={t} />
          <Text className="mt-6 text-center text-sm text-muted-foreground">
            {t('msg.epub_no_books_in_language', { language: l2Name })}
          </Text>
        </>
      ) : (
        <>
          {/* Filter the shelf by book name — full width, larger. Password
              manager autofill is suppressed (this is a book filter, not a
              credential field). */}
          <View className="mb-3 flex-row flex-wrap items-center gap-2">
            <SearchBar
              className="min-w-[156px] flex-1"
              size="large"
              value={filter}
              onChangeText={setFilter}
              placeholder={t('placeholder.filter_books_metadata')}
              inputProps={{
                autoComplete: 'off',
                textContentType: 'none',
                importantForAutofill: 'no',
                spellCheck: false,
              }}
            />

            <MenuView
              actions={BOOK_SHELF_SORT_OPTIONS.map(option => ({ id: option, title: t('sort.' + option), state: sort === option ? 'on' : 'off' }))}
              onPressAction={({ nativeEvent }) => {
                if (BOOK_SHELF_SORT_OPTIONS.includes(nativeEvent.event as BookShelfSort)) setSort(nativeEvent.event as BookShelfSort);
              }}
            >
              <View className={cn(field, "min-h-11 flex-row items-center justify-center gap-2 px-3")} accessibilityRole="button" accessibilityLabel={t('msg.sort_by', { sortBy: t('sort.' + sort) })}>
                <ArrowDownUp size={16} color={colors.mutedForeground} />
                <Text className="text-sm text-foreground">{t('sort.' + sort)}</Text>
                <ChevronDown size={16} color={colors.mutedForeground} />
              </View>
            </MenuView>
          </View>

          {/* Bulk recovery: a library that lost its bytes can be cleared in one
              action instead of one card at a time. Only for two or more — a
              single broken book has its own Remove in the card menu. */}
          {unreadableIds.length >= 2 && (
            <View className="mb-3 flex-row items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3">
              <TriangleAlert size={16} color={ICON_DESTRUCTIVE} />
              <Text className="flex-1 text-xs text-destructive">
                {t('msg.epub_unreadable_books', { n: unreadableIds.length })}
              </Text>
              <Button variant="outline" size="sm" onPress={() => onRemoveBooks(unreadableIds)}>
                <Trash2 size={14} color={ICON_DESTRUCTIVE} />
                <Text className={buttonTextClass('outline')}>{t('action.remove')}</Text>
              </Button>
            </View>
          )}
          {noResults ? (
            <Text className="py-8 text-center text-sm text-muted-foreground">{t('msg.no_results')}</Text>
          ) : null}
        </>
      )}
    </>
  );

  // Compressed JPEG size does not bound decoded memory. Virtualize the actual
  // tile rows, so only covers near the viewport are requested and mounted.
  return (
    <FlatList
      key={columns}
      ref={scroll}
      className="flex-1 bg-background"
      contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 20 }}
      data={grid}
      keyExtractor={item => item.key}
      numColumns={columns}
      columnWrapperStyle={{ gap, marginBottom: gap }}
      ListHeaderComponent={header}
      keyboardShouldPersistTaps="handled"
      extraData={visibleKeys}
      onViewableItemsChanged={onViewableItemsChanged}
      viewabilityConfig={viewabilityConfig}
      initialNumToRender={2}
      maxToRenderPerBatch={3}
      windowSize={3}
      renderItem={({ item }) => {
        if (item.type === 'local') return renderLocal(item.row);
        if (item.type === 'remote') return renderRemote(item.item);
        return <AddBookTile width={cardWidth} onPress={onAddBook} t={t} />;
      }}
    />
  );
}


function AddBookTile({
  width,
  onPress,
  t,
}: {
  width: number;
  onPress: () => void;
  t: (id: string, values?: Record<string, string | number>) => string;
}) {
  const colors = usePalette();
  return (
    <Pressable
      onPress={onPress}
      className="items-center justify-center rounded-xl border-2 border-dashed border-muted-foreground/60 bg-card p-3 active:bg-muted"
      style={{ width, aspectRatio: 2 / 3 }}
      accessibilityRole="button"
      accessibilityLabel={`${t('action.browse')}, ${BOOK_IMPORT_FORMATS.join(', ')}`}
    >
      <Upload size={24} color={colors.highlightForeground} />
      <Text className="my-3 text-center text-sm font-semibold text-foreground">
        {t('msg.add_book')}
      </Text>
      <View className="flex-row flex-wrap justify-center gap-1">
        {BOOK_IMPORT_FORMATS.map(format => (
          <Text key={format} className="rounded-md border border-border bg-muted px-1.5 py-0.5 text-[11px] font-medium text-foreground">
            {format}
          </Text>
        ))}
      </View>
    </Pressable>
  );
}

function ImportingBookCard({ width, item }: { width: number; item: BookImport }) {
  const t = useT();
  const pct = item.progress ?? 0;
  const title = item.title || item.fileName.replace(/\.(epub|pdf)$/i, '');
  return (
    <View style={{ width }} className="rounded-lg p-2">
      <View className="relative w-full items-center justify-center overflow-hidden rounded-md border border-border bg-muted opacity-50" style={{ aspectRatio: 2 / 3 }}>
        {item.coverUrl ? (
          <Image source={{ uri: item.coverUrl }} className="h-full w-full" resizeMode="cover" resizeMethod="resize" />
        ) : <BookOpen size={32} color={ICON_MUTED} />}
        {isPdfShelfBook(item) && <PdfCoverBadge />}
      </View>
      <Text className="mt-2 text-sm font-medium text-muted-foreground" numberOfLines={2}>{title}</Text>
      <Text className="mb-1 mt-2 text-xs text-muted-foreground">{t(importStatus(item), { pct })}</Text>
      <View accessibilityRole="progressbar" accessibilityLabel={title}
        accessibilityValue={{ min: 0, max: 100, now: pct }} className="h-1 w-full overflow-hidden rounded-full bg-muted">
        <View className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </View>
    </View>
  );
}

function BibliographicSubtitle({ author, publicationYear }: { author: string; publicationYear: number | null }) {
  const text = [author, publicationYear].filter(Boolean).join(' · ');
  return text ? <Text className="text-xs text-muted-foreground" style={{ includeFontPadding: false }} numberOfLines={1}>{text}</Text> : null;
}
