import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, Image, type LayoutChangeEvent } from 'react-native';
import { router } from 'expo-router';
import { BookOpen, Upload } from 'lucide-react-native';
import { EBOOK_SYNC_MAX_BYTES, bookBibliographicDisplay, isPdfShelfBook, type BookImport } from '@langplayer/shared';
import { PdfCoverBadge } from '@/components/reader/PdfCoverBadge';
import { baseCode, BOOK_IMPORT_FORMATS } from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useT } from '@/hooks/use-t';
import { useEpub } from '@/hooks/use-epub';
import { listShelf } from '@/lib/shelf-sync';
import { getBookCover, discardBookCover } from '@/lib/book-cover-cache';
import { setLastOpenBook, clearReaderClosed } from '@/lib/epub-store';
import { dashboardBookProgress, dashboardBooksColumns } from '@/lib/dashboard-format';
import { logwarn } from '@/lib/logger';
import { ICON_MUTED } from '@/lib/theme-colors';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetSignInState } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';
import { useDashboardPreview } from './use-dashboard-preview';
import { OfflinePreviewMessage, PreviewCue, useRemotePreviewAction } from './preview-state';

interface BookCard {
  key: string;
  title: string;
  author?: string;
  publicationYear?: number | null;
  localId?: string;
  sha256?: string;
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
  const norm = (value: string) => value.toLowerCase().split(/[-_]/)[0] ?? value;
  return norm(code) === norm(active);
}

/**
 * Books — portrait covers, most recently read first, each with a small
 * reading-progress bar at the bottom. 2×1 fits one row of covers (four or
 * five depending on width/height); 2×2 fits two rows (SPEC-146 follow-up).
 * The empty state opens the same document picker/upload flow as the shelf.
 */
export function BooksWidget({ size, refreshToken = 0 }: DashboardWidgetProps) {
  const { l2Lang } = useLanguage();
  const t = useT();
  const { user, loading: authLoading } = useAuth();
  const { loaded: settingsLoaded } = useSettingsContext();
  const { books: localBooks, refreshBooks, pickFile, importing, ready: epubReady } = useEpub(l2Lang.code);
  const l2Code = baseCode(l2Lang.code);
  const signedIn = !authLoading && !!user;
  const [gridBox, setGridBox] = useState({ width: 0, height: 0 });
  const rows = size?.rows === 2 ? 2 : 1;
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  useEffect(() => {
    if (!epubReady) return;
    void refreshBooks()
      .catch((err) => logwarn('[LP Mobile] dashboard books: local shelf read failed', String(err))); // non-info-level: caught local shelf read error — stack trace needed
  }, [epubReady, refreshBooks, refreshToken]);

  const columns = dashboardBooksColumns(gridBox.width, gridBox.height - 16 - rows * 26, rows);
  const booksPerPage = Math.max(1, columns * rows);
  const tileWidth = gridBox.width > 0 ? (gridBox.width - 12 - 8 * (columns - 1)) / columns : undefined;
  const measureGrid = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setGridBox({ width, height });
  };
  const localHashes = useMemo(() => new Set(localBooks.filter(book => !book.unavailable).map(book => book.bookId)), [localBooks]);
  const load = useCallback(async () => {
    const { items } = await listShelf('ebook');
    return items.filter((item) => item.kind === 'ebook' && sameLanguage(item.l2, l2Code))
      .map((item): BookCard => ({
        key: `remote:${item.sha256}`, ...bookBibliographicDisplay(item), sha256: item.sha256, coverFileId: item.coverFileId ?? null,
        isPdf: isPdfShelfBook(item),
        progressPct: null, lastReadAt: item.lastOpenedAt ?? 0, addedAt: item.addedAt ?? 0,
      }))
      .sort((a, b) => (b.lastReadAt - a.lastReadAt) || (b.addedAt - a.addedAt));
  }, [l2Code]);

  const preview = useDashboardPreview({
    feed: `books:${rows}`, enabled: signedIn && epubReady, load, refreshToken,
    prepare: (items) => {
      // Cover signatures are fetched on demand and never written to disk.
      const first = items.filter((item) => !localHashes.has(item.sha256)).slice(0, rows * 5);
      // Stable cover identity is metadata, not a signed URL. Book tiles share
      // the dedicated private cache, while other dashboard preview feeds remain unchanged.
      return { items: first, previews: [] };
    },
  });

  const cards = useMemo<BookCard[]>(() => {
    const locals = localBooks
      .filter((book) => sameLanguage(book.language, l2Code))
      .map((book): BookCard => ({
        key: `local:${book.id}`,
        ...bookBibliographicDisplay({ ...book, bookTitle: book.bookTitle || book.title, fileName: book.fileName || t('title.books') }),
        localId: book.unavailable ? undefined : book.id,
        isPdf: isPdfShelfBook(book),
        coverUrl: book.coverUrl,
        coverFileId: preview.items.find((entry) => entry.sha256 === book.bookId)?.coverFileId ?? null,
        progressPct: book.unavailable ? null : dashboardBookProgress(book),
        lastReadAt: book.lastReadAt || 0,
        addedAt: book.addedAt || 0,
      }));
    const remotes = preview.items.filter((item) => !localHashes.has(item.sha256));
    return [...locals, ...remotes]
      .sort((a, b) => (b.lastReadAt - a.lastReadAt) || (b.addedAt - a.addedAt))
      .slice(0, 30);
  }, [l2Code, localBooks, localHashes, preview.items, t]);

  const pendingImports: BookImport[] = (importing ?? []).filter((item) => item.localId);
  const waiting = !epubReady || authLoading || (signedIn && preview.loading && cards.length === 0);

  const handleUpload = useCallback(async () => {
    setUploadError(null);
    setBusy(true);
    try {
      await pickFile(l2Code);
      await refreshBooks();
      preview.retry();
    } catch (err) {
      logwarn('[LP Mobile] dashboard books: import failed', String(err)); // non-info-level: caught import error — stack trace needed
      setUploadError(t('msg.epub_file_unreadable'));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }, [pickFile, refreshBooks, l2Code, preview.retry, t]);

  return (
    <DashboardWidgetShell
      id="books"
      title={t('title.books')}
      onTitlePress={() => router.push({ pathname: '/(tabs)/(reading)/epub', params: { view: 'shelf' } })}
      icon={BookOpen}
      bodyClassName="px-1.5 pb-1.5"
    >
      <PreviewCue saved={preview.saved} />
      {!settingsLoaded || waiting ? (
        <View className="flex-1 flex-col" onLayout={measureGrid} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View className="h-full w-full justify-center p-1.5">
            <View className="w-full flex-row flex-wrap gap-2">
              {Array.from({ length: booksPerPage }, (_, index) => (
                <View key={index} className="min-w-0" style={{ width: tileWidth ?? '19%' }}>
                  <View className="aspect-[2/3] w-full rounded-md bg-muted" />
                  <View className="mt-1 min-h-[22px] gap-1 pt-0.5">
                    <View className="h-1.5 w-4/5 rounded-sm bg-muted" />
                    <View className="h-1.5 w-3/5 rounded-sm bg-muted" />
                  </View>
                </View>
              ))}
            </View>
          </View>
        </View>
      ) : !signedIn && cards.length === 0 ? (
        <WidgetSignInState compact onSignIn={() => router.push('/login' as any)} />
      ) : cards.length === 0 && preview.offline ? <OfflinePreviewMessage />
      : cards.length === 0 && preview.error ? <WidgetErrorState onRetry={preview.retry} />
      : cards.length === 0 ? (
        <View className="flex-1 justify-center px-1 pb-0.5">
          {(busy || pendingImports.length > 0) && (
            <Text className="mb-1 text-center text-[10px] text-muted-foreground">
              {t('msg.upload_pending')}
            </Text>
          )}
          <Pressable
            onPress={() => void handleUpload()}
            accessibilityRole="button"
            accessibilityLabel={t('action.upload') + ', ' + BOOK_IMPORT_FORMATS.join(', ') + ', ' + t('msg.book_upload_limit', { size: EBOOK_SYNC_MAX_BYTES / (1024 * 1024) })}
            className="flex-1 items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-muted-foreground/30 px-2 py-1.5"
            testID="dashboard-books-upload"
          >
            <View className="h-9 flex-row items-center justify-center gap-2 rounded-md border border-input bg-background px-3">
              <Upload size={16} color={ICON_MUTED} />
              <Text className="text-sm font-medium text-foreground">{t('action.upload')}</Text>
            </View>
            <View className="max-w-full flex-row flex-wrap justify-center gap-x-2 gap-y-0.5">
              {BOOK_IMPORT_FORMATS.map(format => (
                <Text key={format} className="text-xs font-medium text-muted-foreground">{format}</Text>
              ))}
            </View>
            <Text className="text-center text-[11px] text-muted-foreground">
              {t('msg.book_upload_limit', { size: EBOOK_SYNC_MAX_BYTES / (1024 * 1024) })}
            </Text>
            {uploadError && (
              <Text className="text-center text-[10px] leading-snug text-destructive" numberOfLines={2}>
                {uploadError}
              </Text>
            )}
          </Pressable>
        </View>
      ) : (
        <View
          className="flex-1 flex-col"
          onLayout={measureGrid}
        >
          <WidgetCarousel
            items={cards}
            stateKey={`books:${l2Code}`}
            ariaLabel={t('title.books')}
            itemsPerPage={booksPerPage}
            renderPage={(pageItems) => (
              <View className="h-full w-full justify-center p-1.5">
                <View
                  className="w-full flex-row flex-wrap gap-2"
                >
                  {pageItems.map((card) => (
                    <BookTile
                      key={`${user?.id}:${card.key}:${card.coverFileId ?? ''}`}
                      owner={user?.id}
                      card={card}
                      offline={preview.offline}
                      cachedCover={preview.images[card.key]}
                      l2Code={l2Code}
                      width={tileWidth}
                    />
                  ))}
                </View>
              </View>
            )}
          />
        </View>
      )}
    </DashboardWidgetShell>
  );
}

function BookTile({ owner, card, l2Code, width, offline, cachedCover }: { owner?: string; card: BookCard; l2Code: string; width?: number; offline: boolean; cachedCover?: string }) {
  const remoteAction = useRemotePreviewAction(offline);
  const t = useT();
  const pct = card.progressPct ?? 0;
  const [coverUri, setCoverUri] = useState<string | null>(card.coverUrl ?? null);
  const [failed, setFailed] = useState(false);
  const [retried, setRetried] = useState(false);
  const coverEpoch = useRef(0);
  useEffect(() => {
    const epoch = ++coverEpoch.current;
    let active = true;
    setFailed(false); setRetried(false);
    if (card.coverUrl && /^(file|data):/.test(card.coverUrl)) {
      setCoverUri(card.coverUrl);
    } else if (card.coverFileId) {
      setCoverUri(null);
      void getBookCover(owner, card.coverFileId, !offline).then(uri => {
        if (active && epoch === coverEpoch.current) setCoverUri(uri);
      });
    } else {
      // Older dashboard snapshots did not retain a cover ID.
      setCoverUri(offline ? cachedCover ?? null : card.coverUrl ?? null);
    }
    return () => { active = false; ++coverEpoch.current; };
  }, [owner, card.coverFileId, card.coverUrl, offline, cachedCover]);

  const retryCover = useCallback(() => {
    if (offline || retried || !owner || !card.coverFileId) { setFailed(true); return; }
    setRetried(true);
    const epoch = ++coverEpoch.current;
    void discardBookCover(owner, card.coverFileId)
      .then(() => epoch === coverEpoch.current ? getBookCover(owner, card.coverFileId!) : null)
      .then(uri => { if (epoch === coverEpoch.current) { if (uri) setCoverUri(uri); else setFailed(true); } });
  }, [owner, card.coverFileId, retried, offline]);

  const open = useCallback(async () => {
    if (card.localId) {
      // Same markers the EPUB screen's mounted auto-open reads: the book was
      // left open (not explicitly closed), so the reader resumes this one.
      await setLastOpenBook(l2Code, card.localId).catch(() => {});
      await clearReaderClosed(l2Code).catch(() => {});
    }
    router.push('/(tabs)/(reading)/epub' as any);
  }, [card.localId, l2Code]);

  return (
    <Pressable
      onPress={() => card.localId ? void open() : remoteAction(() => void open())}
      accessibilityRole="link"
      accessibilityLabel={(card.isPdf ? card.title + ", PDF" : card.title) + (offline && !card.localId ? " — " + t('dashboard.online_preview_requires_connection') : "")}
      // The badge is part of the link's spoken name, not a separate control.
      style={{ width: width ?? '19%' }}
      className="min-w-0"
    >
      <View className="relative aspect-[2/3] overflow-hidden rounded-md border border-border bg-muted shadow-sm">
      {coverUri && !failed ? (
        <Image
          source={{ uri: coverUri }}
          style={{ width: '100%', height: '100%' }}
          resizeMode="cover"
          onError={() => retryCover()}
        />
      ) : (
        <View className="h-full w-full items-center justify-center">
          <BookOpen size={22} color={ICON_MUTED} />
        </View>
      )}
      {card.isPdf && <PdfCoverBadge />}
      {offline && !card.localId && (
        <Text numberOfLines={2} className="absolute inset-x-0 bottom-1 bg-card/95 px-0.5 text-center text-[9px] text-muted-foreground">
          {t('dashboard.online_preview_requires_connection')}
        </Text>
      )}
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={t('dashboard.reading_progress', { pct })}
        className="absolute inset-x-0 bottom-0 h-1 bg-foreground/30"
      >
        <View className="h-full bg-primary" style={{ width: `${pct}%` }} />
      </View>
      </View>
      <View className="mt-1 min-h-[22px]">
        <Text className="text-[9px] font-medium text-foreground" style={{ includeFontPadding: false, lineHeight: 11 }} numberOfLines={2}>{card.title}</Text>
      </View>
    </Pressable>
  );
}
