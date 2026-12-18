import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, Image, type LayoutChangeEvent } from 'react-native';
import { router } from 'expo-router';
import { BookOpen, Upload } from 'lucide-react-native';
import { ebookShelf, type BookImport, type ShelfItem } from '@langplayer/shared';
import { baseCode } from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useT } from '@/hooks/use-t';
import { useEpub } from '@/hooks/use-epub';
import { useShelf } from '@/hooks/use-shelf';
import { bookCoverUrl } from '@/lib/shelf-sync';
import { setLastOpenBook, clearReaderClosed } from '@/lib/epub-store';
import { dashboardBookProgress, dashboardBooksColumns } from '@/lib/dashboard-format';
import { logwarn } from '@/lib/logger';
import { ICON_MUTED } from '@/lib/theme-colors';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetSignInState, WidgetSkeleton } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';

interface BookCard {
  key: string;
  title: string;
  localId?: string;
  coverUrl?: string | null;
  coverFileId?: string | null;
  progressPct: number | null;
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
  const shelf = useShelf(true);
  const l2Code = baseCode(l2Lang.code);
  const signedIn = !authLoading && !!user;
  const [gridBox, setGridBox] = useState({ width: 0, height: 0 });
  const rows = size?.rows === 2 ? 2 : 1;
  const [retryKey, setRetryKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  useEffect(() => {
    if (!epubReady) return;
    void refreshBooks()
      .catch((err) => logwarn('[LP Mobile] dashboard books: local shelf read failed', String(err))); // non-info-level: caught local shelf read error — stack trace needed
  }, [epubReady, refreshBooks, refreshToken]);

  useEffect(() => {
    if (refreshToken > 0) void shelf.refresh();
  }, [refreshToken, shelf.refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const { local, remote } = useMemo(
    () => (epubReady
      ? ebookShelf(localBooks, shelf.items, shelf.accountLoaded, shelf.isOffline, (book) => book.bookId)
      : { local: [], remote: [] }),
    [epubReady, localBooks, shelf.items, shelf.accountLoaded, shelf.isOffline],
  );

  const cards = useMemo<BookCard[]>(() => {
    const locals: BookCard[] = local
      .filter((book) => sameLanguage(book.language, l2Code))
      .map((book) => ({
        key: `local:${book.id}`,
        title: book.title || book.fileName.replace(/\.[^.]+$/, '') || t('title.books'),
        localId: book.id,
        coverUrl: book.coverUrl,
        coverFileId: book.coverFileId ?? null,
        progressPct: book.unavailable ? null : dashboardBookProgress(book),
        lastReadAt: book.lastReadAt || 0,
        addedAt: book.addedAt || 0,
      }));
    const remotes: BookCard[] = remote
      .filter((item: ShelfItem) => item.kind === 'ebook' && sameLanguage(item.l2, l2Code))
      .map((item) => ({
        key: `remote:${item.sha256}`,
        title: item.title || t('title.books'),
        coverFileId: item.coverFileId ?? null,
        progressPct: null,
        lastReadAt: item.lastOpenedAt ?? 0,
        addedAt: item.addedAt ?? 0,
      }));
    // Most recently READ first; never-read books follow (newest additions
    // first). Remote rows without lastOpenedAt must not outrank a read book.
    return [...locals, ...remotes]
      .sort((a, b) => (b.lastReadAt - a.lastReadAt) || (b.addedAt - a.addedAt))
      .slice(0, 30);
  }, [l2Code, local, remote, t]);

  const columns = dashboardBooksColumns(gridBox.width, gridBox.height - 16, rows);
  const booksPerPage = Math.max(1, columns * rows);
  const pendingImports: BookImport[] = (importing ?? []).filter((item) => item.localId);
  const waiting = !epubReady || authLoading || (signedIn && !shelf.accountLoaded);

  const handleUpload = useCallback(async () => {
    setUploadError(null);
    setBusy(true);
    try {
      await pickFile(l2Code);
      await refreshBooks();
      await shelf.refresh();
    } catch (err) {
      logwarn('[LP Mobile] dashboard books: import failed', String(err)); // non-info-level: caught import error — stack trace needed
      setUploadError(t('msg.epub_file_unreadable'));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }, [pickFile, refreshBooks, l2Code, shelf, t]);

  const shelHref = '/(tabs)/(reading)/epub';

  return (
    <DashboardWidgetShell
      id="books"
      title={t('title.books')}
      onTitlePress={() => router.push(shelHref as any)}
      icon={BookOpen}
      bodyClassName="px-1.5 pb-1.5"
    >
      {!settingsLoaded || waiting ? (
        <WidgetSkeleton variant="strip" columns={columns} rows={rows} />
      ) : !signedIn && cards.length === 0 ? (
        <WidgetSignInState compact onSignIn={() => router.push('/login' as any)} />
      ) : cards.length === 0 ? (
        <View className="flex-1 justify-center px-1 pb-0.5">
          {(busy || pendingImports.length > 0) && (
            <Text className="mb-1 text-center text-[10px] text-muted-foreground">
              {t('msg.upload_pending')}
            </Text>
          )}
          <Pressable
            onPress={() => void handleUpload()}
            accessibilityRole="button"
            accessibilityLabel={t('action.upload')}
            className="flex-1 items-center justify-center gap-1 rounded-xl border-2 border-dashed border-muted-foreground/30 px-3"
            testID="dashboard-books-upload"
          >
            <Upload size={22} color={ICON_MUTED} />
            <Text className="text-center text-xs text-muted-foreground" numberOfLines={2}>
              {t('msg.epub_library_empty')}
            </Text>
            <View className="mt-1 rounded-md bg-primary px-3 py-1.5">
              <Text className="text-xs font-medium text-primary-foreground">{t('action.upload')}</Text>
            </View>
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
          onLayout={(event: LayoutChangeEvent) => {
            const { width, height } = event.nativeEvent.layout;
            setGridBox({ width, height });
          }}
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
                      key={card.key}
                      expanded={rows > 1}
                      card={card}
                      l2Code={l2Code}
                      width={gridBox.width > 0 ? (gridBox.width - 12 - 8 * (columns - 1)) / columns : undefined}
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

function BookTile({ expanded, card, l2Code, width }: { expanded: boolean; card: BookCard; l2Code: string; width?: number }) {
  const t = useT();
  const pct = card.progressPct ?? 0;
  const [coverUri, setCoverUri] = useState<string | null>(card.coverUrl ?? null);
  const [failed, setFailed] = useState(false);
  const [retried, setRetried] = useState(false);
  useEffect(() => {
    let active = true;
    setFailed(false);
    setRetried(false);
    if (card.coverUrl) {
      setCoverUri(card.coverUrl);
      return () => { active = false; };
    }
    if (!card.coverFileId) {
      setCoverUri(null);
      return () => { active = false; };
    }
    void bookCoverUrl(card.coverFileId).then(
      (url) => { if (active) setCoverUri(url); },
      () => { if (active) setCoverUri(null); },
    );
    return () => { active = false; };
  }, [card.coverFileId, card.coverUrl]);

  // A cover URL is signed for a few minutes; if the image request arrives
  // after it expires (slow network / long-lived mounted tile), resolve a fresh
  // URL once and retry before giving up on the fallback icon.
  const retryCover = useCallback(() => {
    if (retried || !card.coverFileId) return;
    setRetried(true);
    void bookCoverUrl(card.coverFileId).then(
      (url) => setCoverUri(`${url}`),
      () => setFailed(true),
    );
  }, [card.coverFileId, retried]);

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
      onPress={() => void open()}
      accessibilityRole="link"
      accessibilityLabel={card.title}
      style={{ width: width ?? '19%' }}
      className="relative aspect-[2/3] overflow-hidden rounded-lg border border-border bg-muted shadow-sm"
    >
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
          <Text className="px-1 text-center text-xs text-foreground" numberOfLines={3}>{card.title}</Text>
        </View>
      )}
      {expanded && coverUri && !failed && (
        <Text numberOfLines={1} className="absolute inset-x-0 bottom-1 bg-card/95 px-1 py-1 text-xs font-medium text-foreground">{card.title}</Text>
      )}
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={t('dashboard.reading_progress', { pct })}
        className="absolute inset-x-0 bottom-0 h-1 bg-foreground/30"
      >
        <View className="h-full bg-primary" style={{ width: `${pct}%` }} />
      </View>
    </Pressable>
  );
}
