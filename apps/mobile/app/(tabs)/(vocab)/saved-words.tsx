import React, { useMemo, useState, useCallback, useRef } from 'react';
import { View, Text, FlatList, ActivityIndicator, Alert } from 'react-native';
import { Button, buttonTextClass } from '@/components/ui/button';
import { SearchBar } from '@/components/ui/search-bar';
import { useRouter } from 'expo-router';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useLanguage } from '@/contexts/LanguageContext';
import { useDictionaryContext } from '@/contexts/DictionaryContext';
import { useSavedWords } from '@/hooks/use-saved-words';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { gridColumnCount } from '@/lib/constants';
import { decomposeWordId } from '@langplayer/shared';
import { Trash2, Download, BookOpen } from 'lucide-react-native';
import { ICON_MUTED } from '@/lib/theme-colors';
import { log, logwarn } from '@/lib/logger';
import { PageContainer } from '@/components/layout/PageContainer';
import { OfflineFeatureNotice } from '@/components/OfflineFeatureNotice';
import { SavedWordEntryCard } from '@/components/dictionary/SavedWordEntryCard';
import { WordGridRow, chunkWordGridRows, wordGridRowKey } from '@/components/word-list/WordGrid';
import { useSrs } from '@/hooks/use-srs';
import { getSrsReviewStatus, type SrsReviewStatus } from '@langplayer/utils';

/** Lazy enrichment: only fetch dictionary entries for rows visible on screen. */
const ENRICH_BUFFER = 20; // enrich visible + this many extra rows below

export default function SavedWordsScreen() {
  const { l1Lang, l2Lang } = useLanguage();
  const { setDetailHead, setSidebarSource, setCameFromSearch } = useDictionaryContext();
  const { savedWords, removeWord, clearAll, loaded, refreshEntry } = useSavedWords(l2Lang.code);
  const router = useRouter();
  const t = useT();
  const { width: screenWidth } = useResponsive();
  // One SRS store for the whole page: every `useSrs()` instance hydrates the
  // deck with its own `GET /srs`, so the cards must not call the hook
  // themselves (ADR-0040 § one-time hydration; mirrors the web saved-words page).
  const { getCard } = useSrs();

  // Responsive tiling like the explore/media grid (item 2.4).
  // Phones stay single-column; tablets/desktop tile.
  const numColumns = gridColumnCount(screenWidth);

  const [filterText, setFilterText] = useState('');
  const [exporting, setExporting] = useState(false);

  const allWords = useMemo(
    () => savedWords[l2Lang.code] ?? [],
    [savedWords, l2Lang.code],
  );

  // Review-status map, resolved once per deck change and passed down to the
  // cards (see ›One SRS store‹ above).
  const srsStatusByWordId = useMemo(() => {
    const map = new Map<string, SrsReviewStatus>();
    for (const w of allWords) {
      map.set(w.id, getSrsReviewStatus(getCard(l2Lang.code, w.id)));
    }
    return map;
  }, [allWords, getCard, l2Lang.code]);

  // Filter + keep newest-first order (matches Next.js — sort toggle removed).
  const words = useMemo(() => {
    let result = [...allWords];

    if (filterText.trim()) {
      const q = filterText.trim().toLowerCase();
      result = result.filter((w) => {
        const display = (w.head || w.forms?.[0] || w.id).toLowerCase();
        return display.includes(q);
      });
    }

    const getTs = (w: typeof allWords[number]) =>
      w.date ?? new Date(w.savedAt ?? 0).getTime();
    result.sort((a, b) => getTs(b) - getTs(a));
    return result;
  }, [allWords, filterText]);

  // Group by Today / Earlier (matches Next.js) and flatten into a row-based
  // model for responsive tiling: each element is either a section header or a
  // chunk of `numColumns` words rendered side-by-side.
  const rows = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const today: typeof words = [];
    const earlier: typeof words = [];
    for (const w of words) {
      const d = w.date ?? new Date(w.savedAt ?? 0).getTime();
      if (d >= startOfToday) today.push(w); else earlier.push(w);
    }
    const groups: { title: string; data: typeof words }[] = [];
    if (today.length > 0) groups.push({ title: t('msg.today'), data: today });
    if (earlier.length > 0) groups.push({ title: t('msg.earlier'), data: earlier });

    type Row =
      | { kind: 'header'; title: string; count: number }
      | { kind: 'words'; items: typeof words };
    const out: Row[] = [];
    for (const g of groups) {
      out.push({ kind: 'header', title: g.title, count: g.data.length });
      for (const items of chunkWordGridRows(g.data, numColumns)) {
        out.push({ kind: 'words', items });
      }
    }
    return out;
  }, [words, t, numColumns]);

  const handleWordPress = useCallback((word: typeof allWords[number]) => {
    const decomposed = decomposeWordId(word.id, l2Lang.code);
    if (!decomposed) return;
    setDetailHead(word.head || word.forms?.[0] || '');
    // Surface the saved-words list in the entry-page sidebar (like web's
    // setWordListNav with source 'saved') so prev/next stay available.
    setSidebarSource({
      kind: 'wordlist',
      source: 'saved',
      currentId: word.id,
      items: words.map((w) => {
        const dec = decomposeWordId(w.id, l2Lang.code);
        return {
          id: w.id,
          head: w.head || w.forms?.[0] || w.id,
          dictionaryId: dec?.dict ?? 'unknown',
          entryId: dec?.id ?? w.id,
        };
      }),
    });
    setCameFromSearch(false);
    const safeId = word.id.replace(/,/g, '~');
    router.push(`word/${safeId}` as any);
  }, [l2Lang.code, words, setDetailHead, setSidebarSource, setCameFromSearch, router]);

  const handleRemove = useCallback((word: typeof allWords[number]) => {
    removeWord(l2Lang.code, word.id);
  }, [l2Lang.code, removeWord]);

  const handleClearAll = useCallback(() => {
    clearAll(l2Lang.code);
  }, [l2Lang.code, clearAll]);

  const handleExport = useCallback(async () => {
    setExporting(true);
    try {
      const json = JSON.stringify(savedWords, null, 2);
      const fileName = `saved-words-${l2Lang.code}.json`;
      const fileUri = `${FileSystem.cacheDirectory}${fileName}`;
      await FileSystem.writeAsStringAsync(fileUri, json, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      const isAvailable = await Sharing.isAvailableAsync();
      if (!isAvailable) {
        // Sharing not available (e.g., on simulator) — skip silently
        return;
      }
      await Sharing.shareAsync(fileUri, {
        mimeType: 'application/json',
        dialogTitle: t('action.export'),
        UTI: 'public.json',
      });
    } catch (err) {
      logwarn('[SavedWords] export failed:', err);
      Alert.alert(t('error.general'), t('error.something_went_wrong'));
    } finally {
      setExporting(false);
    }
  }, [savedWords, l2Lang.code, t]);

  // ── Lazy enrichment: only fetch dictionary entries for cards visible on screen ──
  const enrichedRef = useRef<Set<string>>(new Set());

  const handleViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: Array<{ item: { kind: string; items?: typeof words }; index: number | null }> }) => {
      const toEnrich = viewableItems.slice(0, ENRICH_BUFFER);
      for (const vi of toEnrich) {
        const row = vi.item;
        if (row.kind !== 'words' || !row.items) continue;
        for (const w of row.items) {
          if (w.head && (w.canonicalEntry || w.llmEntry)) continue; // already enriched
          if (enrichedRef.current.has(w.id)) continue; // already requested
          enrichedRef.current.add(w.id);
          refreshEntry(l2Lang.code, w.id, l1Lang.code);
        }
      }
    },
    [l1Lang.code, l2Lang.code, refreshEntry],
  );

  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 10,
    minimumViewTime: 200,
  }).current;

  if (!loaded) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator size="large" color={ICON_MUTED} />
      </View>
    );
  }

  // ── Empty state ──
  if (allWords.length === 0) {
    return (
      <View className="flex-1 items-center justify-center bg-background px-8">
        <View className="w-full max-w-sm rounded-xl border border-dashed border-border p-12 items-center">
          <BookOpen size={48} color={ICON_MUTED} style={{ opacity: 0.5 }} />
          <Text className="mt-4 text-center text-lg text-muted-foreground">
            {t('msg.no_saved_words')}
          </Text>
          <Text className="mt-1 text-center text-sm text-muted-foreground/70">
            {t('msg.save_word_hint')}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <PageContainer maxWidth="7xl">
      <OfflineFeatureNotice l2Code={l2Lang.code} requiresDictionary />
      {/* Header row — title + export + clear */}
      <View className="flex-row items-center justify-between px-4 py-5">
        <View className="flex-1">
          <Text className="text-3xl font-bold text-foreground">{t('title.saved_words')}</Text>
          <Text className="mt-1 text-base text-muted-foreground">
            {t('msg.saved_words_desc', { count: allWords.length, l2: l2Lang.name })}
          </Text>
        </View>
        <View className="flex-row gap-2">
          <Button
            onPress={handleExport}
            disabled={exporting || allWords.length === 0}
            variant="outline"
            size="sm"
          >
            {exporting ? (
              <ActivityIndicator size="small" color={ICON_MUTED} />
            ) : (
              <Download size={14} color={ICON_MUTED} />
            )}
            <Text className={buttonTextClass('outline')}>{t('action.export')}</Text>
          </Button>
          <Button onPress={handleClearAll} variant="outline" size="sm">
            <Trash2 size={14} color={ICON_MUTED} />
            <Text className={buttonTextClass('outline')}>{t('action.clear_all')}</Text>
          </Button>
        </View>
      </View>

      {/* Toolbar: filter only (sort toggle removed — always newest-first) */}
      <View className="flex-row items-center gap-3 px-4 pb-3">
        <View className="flex-1">
          <SearchBar
            value={filterText}
            onChangeText={setFilterText}
            placeholder={t('placeholder.filter')}
          />
        </View>
      </View>

      {/* Tiled saved-word entry cards, grouped by Today / Earlier */}
      <FlatList
        data={rows}
        // Key rows by content, never by position: an index key re-identifies
        // every later row when one is removed, unmounting and remounting every
        // card below it (each mount costs SRS hydration + TTS enumeration).
        keyExtractor={(row, index) =>
          row.kind === 'header'
            ? `header-${row.title}-${row.count}`
            : wordGridRowKey(row.items[0]?.id, index)
        }
        onViewableItemsChanged={handleViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
        contentContainerStyle={{ paddingBottom: 16 }}
        renderItem={({ item }) => {
          if (item.kind === 'header') {
            return (
              <View className="mb-3 flex-row items-center gap-2 px-4 pt-1.5 pb-2">
                <Text className="text-lg font-semibold text-muted-foreground">{item.title}</Text>
                <View className="rounded-full bg-muted px-2 py-0.5">
                  <Text className="text-xs text-muted-foreground">{item.count}</Text>
                </View>
              </View>
            );
          }
          // Words row — the same grid row the Word List uses, so both grids
          // share one equal-height rule (SPEC-126 § Grid).
          return (
            <WordGridRow numColumns={numColumns}>
              {item.items.map((w) => (
                <SavedWordEntryCard
                  key={w.id}
                  word={w}
                  l1Code={l1Lang.code}
                  l2Code={l2Lang.code}
                  srsStatus={srsStatusByWordId.get(w.id)}
                  onClick={() => handleWordPress(w)}
                  onRemove={() => handleRemove(w)}
                />
              ))}
            </WordGridRow>
          );
        }}
        ListEmptyComponent={
          words.length === 0 && filterText.trim() ? (
            <View className="mx-4 mt-6 rounded-lg border border-dashed p-8 items-center">
              <Text className="text-sm text-muted-foreground">{t('msg.no_results')}</Text>
            </View>
          ) : null
        }
      />
    </PageContainer>
  );
}
