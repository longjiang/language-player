import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Image, ScrollView, Alert, ActivityIndicator, Animated, Platform, TextInput } from 'react-native';
import { MenuView } from '@/components/ui/menu-view';
import { Pressable } from '@/components/ui/pressable';
import {
  BookOpen, Check, Cloud, CloudDownload, MoreVertical, Search, Trash2, TriangleAlert, Upload, X,
} from 'lucide-react-native';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { baseCode } from '@langplayer/utils';
import type { ShelfItem } from '@langplayer/shared';
import { ICON_MUTED, ICON_DESTRUCTIVE, ICON_PRIMARY } from '@/lib/theme-colors';
import { Button, buttonTextClass } from '@/components/ui/button';
import type { EpubSummary } from '@/lib/epub-store';
import { bookCoverUrl } from '@/lib/shelf-sync';

function CoverPreview({ fileId }: { fileId: string }) {
  const [uri, setUri] = useState<string>();
  useEffect(() => {
    let active = true;
    void bookCoverUrl(fileId).then(url => { if (active) setUri(url); }, () => {});
    return () => { active = false; };
  }, [fileId]);
  return uri ? (
    <Image source={{ uri }} className="absolute inset-0 h-full w-full" resizeMode="cover" onError={() => setUri(undefined)} />
  ) : null;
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
  /** Books currently being imported — one pulsating skeleton card each. */
  importing?: Array<{ id: string; fileName: string; phase: number }>;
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
  books,
  l2Code,
  l2Name,
  openingId,
  importing = [],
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
  const { width: windowWidth } = useResponsive();
  // Covers whose file:// URI can't be resolved (e.g. a purged temp cover)
  // fall back to the placeholder icon instead of an empty tile.
  const [coverFailedIds, setCoverFailedIds] = useState<Set<string>>(new Set());
  /** Bookshelf name filter — case-insensitive match on the file name. */
  const [filter, setFilter] = useState('');

  // iOS SF Symbol for a menu item; Android's PopupMenu renders text-only, so
  // no image is passed there. `imageColor` is REQUIRED on New-Architecture
  // builds running iOS 26+ (see ChannelActionsMenu) — the remove action uses
  // the destructive color so the icon matches the red label.
  const sf = (name: string) => (Platform.OS === 'ios' ? name : undefined);

  const columns = windowWidth >= 1280 ? 5 : windowWidth >= 768 ? 4 : windowWidth >= 640 ? 3 : 2;
  const gap = 16;
  const cardWidth = Math.floor((windowWidth - 32 - gap * (columns - 1)) / columns);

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
      item.kind === 'ebook' &&
      (!item.l2 || baseCode(item.l2) === baseCode(l2Code)),
  );

  // Name filter: case-insensitive match against the file name with the
  // extension stripped, so "Botchan" finds "botchan.epub". Online-only items
  // are filtered by their title, so one query narrows the whole shelf.
  const q = filter.trim().toLowerCase();
  const filteredBooks = q
    ? visibleBooks.filter((b) => {
        const name = b.fileName.replace(/\.[^.]+$/, '').toLowerCase();
        return name.includes(q) || b.fileName.toLowerCase().includes(q);
      })
    : visibleBooks;
  const filteredRemote = q
    ? remoteVisible.filter((item) => {
        const name = (item.title || item.fileId).toLowerCase();
        return name.includes(q);
      })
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

  return (
    <ScrollView className="flex-1 bg-background" contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 20 }}>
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
          <View className="mb-3 flex-row items-center rounded-md border border-border bg-background px-3">
            <Search size={16} color={ICON_MUTED} />
            <TextInput
              value={filter}
              onChangeText={setFilter}
              placeholder={t('placeholder.filter_books')}
              placeholderTextColor={ICON_MUTED}
              className="ml-2 h-11 flex-1 py-1 text-sm text-foreground"
              accessibilityLabel={t('placeholder.filter_books')}
              autoComplete="off"
              textContentType="none"
              importantForAutofill="no"
              autoCorrect={false}
              autoCapitalize="none"
              spellCheck={false}
            />
            {filter.length > 0 && (
              <Pressable
                onPress={() => setFilter('')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={t('action.clear')}
                className="rounded p-1 active:bg-muted"
              >
                <X size={14} color={ICON_MUTED} />
              </Pressable>
            )}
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

          {q && filteredBooks.length === 0 && filteredRemote.length === 0 ? (
            <Text className="py-8 text-center text-sm text-muted-foreground">{t('msg.no_results')}</Text>
          ) : (
          <View className="flex-row flex-wrap" style={{ gap }}>
            {filteredBooks.map((book) => {
              const pct = book.totalChars > 0
                ? Math.min(100, Math.round((book.readChars / book.totalChars) * 100))
                : null;
              // Availability is keyed by the SHA-256 (the shelf key), which a
              // local book carries as `bookId` — not by its local handle.
              const sha256 = book.bookId ?? '';
              const availableOffline = sha256 ? isOffline?.(sha256) ?? false : false;
              const onShelf = sha256 ? isOnShelf?.(sha256) ?? false : false;
              return (
                <View key={book.id} style={{ width: cardWidth }}>
                  <Pressable
                    onPress={() => { if (openingId === null) onOpenBook(book.id); }}
                    className={`rounded-lg p-2 active:bg-muted ${openingId !== null ? 'opacity-70' : ''}`}
                  >
                    {/* Cover. A book whose stored file can no longer be read is
                        badged (warning icon + destructive tint) and never shows a
                        cover: the file it came from is gone. */}
                    <View
                      className={`relative w-full overflow-hidden rounded-md border bg-muted ${book.unavailable ? 'border-destructive/40 bg-destructive/5' : 'border-border'}`}
                      style={{ aspectRatio: 2 / 3 }}
                    >
                      {book.unavailable ? (
                        <View className="h-full w-full items-center justify-center">
                          <TriangleAlert size={32} color={ICON_DESTRUCTIVE} />
                        </View>
                      ) : book.coverUrl && !coverFailedIds.has(book.id) ? (
                        <Image
                          source={{ uri: book.coverUrl }}
                          className="h-full w-full"
                          resizeMode="cover"
                          onError={() =>
                            setCoverFailedIds((prev) => {
                              const next = new Set(prev);
                              next.add(book.id);
                              return next;
                            })
                          }
                        />
                      ) : (
                        <View className="h-full w-full items-center justify-center">
                          <BookOpen size={32} color={ICON_MUTED} style={{ opacity: 0.5 }} />
                        </View>
                      )}
                      {!book.unavailable && (!book.coverUrl || coverFailedIds.has(book.id)) && book.coverFileId && (
                        <CoverPreview key={book.coverFileId} fileId={book.coverFileId} />
                      )}
                      {openingId === book.id && (
                        <View className="absolute inset-0 items-center justify-center bg-background/60">
                          <ActivityIndicator size="small" color={ICON_MUTED} />
                        </View>
                      )}
                      {/* Available offline on this device (SPEC-130). Device
                          state, not the account's: another device may not hold
                          the copy. */}
                      {availableOffline && (
                        <View
                          className="absolute bottom-1 right-1 h-5 w-5 items-center justify-center rounded-full bg-background/90"
                          accessibilityLabel={t('msg.available_offline')}
                        >
                          <Check size={12} color={ICON_PRIMARY} strokeWidth={3} />
                        </View>
                      )}
                    </View>

                    {/* Title row — right padding keeps the truncated title
                        clear of the "…" button, which floats above as a
                        sibling of the opening Pressable (see below). */}
                    <View className="mt-2 flex-row items-center">
                      <Text
                        className={`min-w-0 flex-1 pr-7 text-sm font-medium ${book.unavailable ? 'text-destructive' : 'text-foreground'}`}
                        numberOfLines={2}
                      >
                        {book.fileName ? book.fileName.replace(/\.(epub|pdf)$/i, '') : t('msg.epub_unreadable_book')}
                      </Text>
                    </View>

                    {book.unavailable ? (
                      <Text className="mt-1 text-xs text-destructive" numberOfLines={2}>
                        {t('msg.epub_file_unreadable')}
                      </Text>
                    ) : pct !== null && (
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

                  {/* "…" action menu — native UIMenu (iOS) / PopupMenu
                      (Android) via MenuView (same pattern as ChannelActionsMenu).
                      Rendered OUTSIDE the opening Pressable, as an absolutely
                      positioned sibling over the title row, so a tap on the
                      menu can never bubble to the book-open handler. */}
                  <View
                    className="absolute z-10"
                    style={{ right: 8, top: 16 + (cardWidth - 16) * 1.5 }}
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
                        className="rounded p-1 active:bg-muted"
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={t('action.more')}
                      >
                        <MoreVertical size={14} color={ICON_MUTED} />
                      </Pressable>
                    </MenuView>
                  </View>
                </View>
              );
            })}

            {/* Online-only books on this account's shelf (SPEC-130). They are
                listed with no bytes on this device; a tap downloads and opens. */}
            {filteredRemote.map((item) => {
              const progress = downloadProgress?.[item.sha256];
              const busy = downloadingSha === item.sha256;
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
                    accessibilityLabel={item.title || item.sha256.slice(0, 8)}
                    className="rounded-lg p-2 active:bg-muted"
                  >
                    <View
                      className="relative w-full overflow-hidden rounded-md border border-border bg-muted"
                      style={{ aspectRatio: 2 / 3 }}
                    >
                      <View className="h-full w-full items-center justify-center">
                        <CloudDownload size={32} color={ICON_MUTED} style={{ opacity: 0.5 }} />
                      </View>
                      {item.coverFileId && <CoverPreview key={item.coverFileId} fileId={item.coverFileId} />}
                      {busy && (
                        <View className="absolute inset-0 items-center justify-center bg-background/60">
                          <ActivityIndicator size="small" color={ICON_MUTED} />
                        </View>
                      )}
                    </View>

                    <View className="mt-2 flex-row items-center">
                      <Text
                        className="min-w-0 flex-1 pr-7 text-sm font-medium text-foreground"
                        numberOfLines={2}
                      >
                        {item.title || item.sha256.slice(0, 8)}
                      </Text>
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
                      <Text className="mt-1 text-xs text-muted-foreground">{t('msg.online_only')}</Text>
                    )}
                  </Pressable>

                  <View
                    className="absolute z-10"
                    style={{ right: 8, top: 16 + (cardWidth - 16) * 1.5 }}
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
                        className="rounded p-1 active:bg-muted"
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel={t('action.more')}
                      >
                        <MoreVertical size={14} color={ICON_MUTED} />
                      </Pressable>
                    </MenuView>
                  </View>
                </View>
              );
            })}

            {/* In-flight imports — one pulsating placeholder card each, with
                the title from the file name (known immediately). Phase is the
                overall 0–1 import pipeline (copy → parse → save → upload). */}
            {importing.map((item) => (
              <ImportingBookCard key={`importing-${item.id}`} width={cardWidth} item={item} />
            ))}

            {/* Add-a-book slot — dashed tile after the last book */}
            <AddBookTile width={cardWidth} onPress={onAddBook} t={t} />
          </View>
          )}
        </>
      )}
    </ScrollView>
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
  return (
    <Pressable
      onPress={onPress}
      className="items-center justify-center rounded-md border-2 border-dashed border-muted-foreground/30 p-3 active:bg-muted"
      style={{ width, aspectRatio: 2 / 3 }}
      accessibilityLabel={t('action.browse')}
    >
      <Upload size={24} color={ICON_MUTED} style={{ opacity: 0.5 }} />
      <Text className="my-3 text-center text-xs leading-snug text-muted-foreground">
        {t('msg.add_book')}
      </Text>
    </Pressable>
  );
}

/**
 * Pulsating placeholder card for a book being imported: the cover area is a
 * muted placeholder that pulses (opacity animation), the title comes from
 * the file name (known immediately), and a progress bar tracks the overall
 * import pipeline (copy → parse → save → upload) inside the cover.
 */
function ImportingBookCard({
  width,
  item,
}: {
  width: number;
  item: { id: string; fileName: string; phase: number };
}) {
  const pulse = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    // Looping opacity pulse; stops when the card unmounts (import finished).
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.45, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const pct = Math.round(Math.min(1, Math.max(0, item.phase)) * 100);

  return (
    <View style={{ width }} accessibilityLabel={item.fileName}>
      <View className="rounded-lg p-2">
        <View className="relative w-full items-center justify-center overflow-hidden rounded-md border border-border bg-muted" style={{ aspectRatio: 2 / 3 }}>
          <Animated.View
            className="absolute inset-0 bg-muted-foreground/15"
            style={{ opacity: pulse }}
          />
          <BookOpen size={32} color={ICON_MUTED} style={{ opacity: 0.5 }} />
          {/* Import progress bar inside the book cover */}
          <View className="absolute bottom-2 left-2 right-2 h-1 overflow-hidden rounded-full bg-background/70">
            <View
              className="h-full rounded-full bg-primary"
              style={{ width: `${pct}%` }}
            />
          </View>
        </View>
        <View className="mt-2 flex-row items-center">
          <Text
            className="min-w-0 flex-1 pr-7 text-sm font-medium text-muted-foreground"
            numberOfLines={2}
          >
            {item.fileName.replace(/\.epub$/i, '')}
          </Text>
        </View>
      </View>
    </View>
  );
}
