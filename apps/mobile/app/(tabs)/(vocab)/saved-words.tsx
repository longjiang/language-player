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
import { decomposeWordId, resolveSavedEntrySnapshot, WORD_LIST_POS_KEYS, EMPTY_SAVED_WORD_FILTERS, hasSavedWordFilters, matchSavedWordFilters, savedWordLevelOptions, type SavedWordFilters } from '@langplayer/shared';
import { Pressable } from '@/components/ui/pressable';
import { MenuView } from '@/components/ui/menu-view';
import * as Dialog from '@/components/ui/dialog';
import { useReviewCounts } from '@/hooks/use-review-counts';
import { BookOpen, Layers, ChevronRight, ChevronDown, Ellipsis, SlidersHorizontal } from 'lucide-react-native';
import { ICON_MUTED } from '@/lib/theme-colors';
import { log, logwarn } from '@/lib/logger';
import { PageContainer } from '@/components/layout/PageContainer';
import { OfflineFeatureNotice } from '@/components/OfflineFeatureNotice';
import { SavedWordEntryCard } from '@/components/dictionary/SavedWordEntryCard';
import { WordGridRow, chunkWordGridRows, wordGridRowKey } from '@/components/word-list/WordGrid';
import { useSrs } from '@/contexts/SrsContext';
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
  // The shared shell SRS store (ADR-0064) supplies every card's status: this
  // page resolves the dots once and passes them down rather than subscribing
  // each row to the SRS context (mirrors the web saved-words page).
  const { getCard } = useSrs();

  // Responsive tiling like the explore/media grid (item 2.4).
  // Phones stay single-column; tablets/desktop tile.
  const numColumns = gridColumnCount(screenWidth);

  const [filterText, setFilterText] = useState('');
  const [filters, setFilters] = useState<SavedWordFilters>(EMPTY_SAVED_WORD_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const activeFilters = hasSavedWordFilters(filters);
  const { loaded: reviewLoaded, counts, totalDue } = useReviewCounts();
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

  // Use existing snapshots and normal visible-row enrichment; unknown
  // metadata stays visible instead of being silently filtered out.
  const { words, unknownCount } = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    let unknownCount = 0;
    const result = allWords.filter(w => {
      const textFields = [w.head, ...(w.forms ?? []), w.context?.text, w.context?.videoTitle,
        ...(w.instances ?? []).flatMap(i => [i.form, i.context.text, i.context.videoTitle])];
      if (q && !textFields.some(field => typeof field === 'string' && field.toLowerCase().includes(q))) return false;
      const entry = w.canonicalEntry ?? resolveSavedEntrySnapshot(w.id, l2Lang.code, w.entrySnapshot)?.entry;
      const match = matchSavedWordFilters(filters, l2Lang.code,
        w.date ?? (w.savedAt ? Date.parse(w.savedAt) : undefined), entry);
      if (match.matches && match.unknown) unknownCount++;
      return match.matches;
    });
    const getTs = (w: typeof allWords[number]) => w.date ?? new Date(w.savedAt ?? 0).getTime();
    result.sort((a, b) => getTs(b) - getTs(a));
    return { words: result, unknownCount };
  }, [allWords, filterText, filters, l2Lang.code]);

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
      items: allWords.map((w) => {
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
  }, [l2Lang.code, allWords, setDetailHead, setSidebarSource, setCameFromSearch, router]);

  const handleRemove = useCallback((word: typeof allWords[number]) => {
    removeWord(l2Lang.code, word.id);
  }, [l2Lang.code, removeWord]);

  const handleClearAll = useCallback(() => {
    Alert.alert(t('action.clear_all'), t('msg.confirm_clear_words'), [
      { text: t('action.cancel'), style: 'cancel' },
      { text: t('action.clear_all'), style: 'destructive', onPress: () => clearAll(l2Lang.code) },
    ]);
  }, [l2Lang.code, clearAll, t]);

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
      <View className="flex-row flex-wrap items-center justify-between gap-3 px-4 py-5">
        <View className="min-w-[160px] flex-1">
          <Text className="text-3xl font-bold text-foreground">{t('title.saved_words')}</Text>
          <Text className="mt-1 text-base text-muted-foreground">
            {t('msg.saved_words_desc', { count: allWords.length, l2: l2Lang.name })}
          </Text>
        </View>
        <Pressable accessibilityRole="link"
          accessibilityLabel={reviewLoaded ? [t('title.review'), t('dashboard.review_total', { count: totalDue }), t('dashboard.review_new') + ' ' + counts.newCount, t('dashboard.review_learning') + ' ' + counts.againCount, t('dashboard.review_review') + ' ' + counts.reviewCount].join(', ') : t('title.review')}
          onPress={() => router.push('/(tabs)/(vocab)/review' as any)}
          className="min-h-12 flex-row items-center gap-3 rounded-xl border border-border bg-card px-3 py-2">
          <Layers size={20} color={ICON_MUTED} />
          <View>
            <Text className="text-sm font-semibold text-foreground">{reviewLoaded ? t('dashboard.review_total', { count: totalDue }) : t('msg.loading')}</Text>
            {reviewLoaded && <View className="flex-row gap-2">
              <Text className="text-xs font-semibold text-level5-text">{counts.newCount}</Text>
              <Text className="text-xs font-semibold text-level4-text">{counts.againCount}</Text>
              <Text className="text-xs font-semibold text-level7-text">{counts.reviewCount}</Text>
            </View>}
          </View>
          <ChevronRight size={16} color={ICON_MUTED} />
        </Pressable>
      </View>

      <View className="flex-row items-center gap-2 px-4 pb-3">
        <View className="min-w-0 flex-1">
          <SearchBar value={filterText} onChangeText={setFilterText} placeholder={t('placeholder.filter')} />
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t('label.filters')} accessibilityState={{ selected: activeFilters }}
          onPress={() => setFilterOpen(true)} className={`h-11 w-11 items-center justify-center rounded-md border border-border ${activeFilters ? 'bg-accent' : 'bg-background'}`}>
          <SlidersHorizontal size={19} color={ICON_MUTED} />
        </Pressable>
        <MenuView actions={[
          { id: 'export', title: t('action.export'), attributes: { disabled: exporting } },
          { id: 'clear', title: t('action.clear_all'), attributes: { destructive: true } },
        ]} onPressAction={({ nativeEvent }) => nativeEvent.event === 'export' ? void handleExport() : handleClearAll()}>
          <View accessible accessibilityRole="button" accessibilityLabel={t('action.more')} className="h-11 w-11 items-center justify-center rounded-md border border-border">
            {exporting ? <ActivityIndicator size="small" color={ICON_MUTED} /> : <Ellipsis size={22} color={ICON_MUTED} />}
          </View>
        </MenuView>
      </View>
      {unknownCount > 0 && <Text accessibilityLiveRegion="polite" className="px-4 pb-3 text-sm text-muted-foreground">{t('msg.saved_words_unclassified')}</Text>}
      <Dialog.Root open={filterOpen} onOpenChange={setFilterOpen}>
        <Dialog.Portal>
          <Dialog.Content containerClassName="px-4">
            <Dialog.Title>{t('label.filters')}</Dialog.Title>
            {([
              ['pos', 'label.part_of_speech', WORD_LIST_POS_KEYS.map(pos => [pos, t('pos.' + pos)])],
              ['level', 'label.level', savedWordLevelOptions(l2Lang.code).map(level => [level, level])],
              ['date', 'title.date', [['today', t('msg.today')], ['earlier', t('msg.earlier')], ['7', t('range.last_7_days')], ['30', t('range.last_30_days')]]],
            ] as const).map(([key, label, options]) => {
              const selected = options.find(([value]) => value === filters[key])?.[1] ?? t('label.all');
              return <View key={key} className="gap-2">
                <Text className="text-sm font-medium text-foreground">{t(label)}</Text>
                <MenuView actions={[
                  { id: '__all__', title: t('label.all'), state: filters[key] === '' ? 'on' : 'off' },
                  ...options.map(([value, name]) => ({ id: value, title: name, state: (filters[key] === value ? 'on' : 'off') as 'on' | 'off' })),
                ]} onPressAction={({ nativeEvent }) => setFilters(prev => ({ ...prev, [key]: nativeEvent.event === '__all__' ? '' : nativeEvent.event }))}>
                  <View accessible accessibilityRole="button" accessibilityLabel={t(label) + ': ' + selected}
                    className="min-h-11 flex-row items-center justify-between rounded-md border border-border px-3 py-2">
                    <Text className="text-sm text-foreground">{selected}</Text>
                    <ChevronDown size={16} color={ICON_MUTED} />
                  </View>
                </MenuView>
              </View>;
            })}
            <View className="flex-row justify-end gap-2">
              <Button variant="outline" onPress={() => setFilters(EMPTY_SAVED_WORD_FILTERS)}><Text className={buttonTextClass('outline')}>{t('action.reset')}</Text></Button>
              <Button onPress={() => setFilterOpen(false)}><Text className={buttonTextClass()}>{t('action.close')}</Text></Button>
            </View>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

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
          words.length === 0 && (filterText.trim() || activeFilters) ? (
            <View className="mx-4 mt-6 rounded-lg border border-dashed p-8 items-center">
              <Text className="text-sm text-muted-foreground">{t('msg.no_results')}</Text>
            </View>
          ) : null
        }
      />
    </PageContainer>
  );
}
