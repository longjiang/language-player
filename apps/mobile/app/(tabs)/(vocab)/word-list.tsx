import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  FlatList,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronDown, ChevronRight } from 'lucide-react-native';
import {
  defaultWordListFilters,
  isHskWordListL2,
  keywordFields,
  posLabelKey,
  scaleHasPos,
  wordListScalesFor,
  type WordListFilters,
  type WordListKeywordField,
  type WordListPosGroup,
  type WordListResponse,
  type WordListScaleValue,
  type WordListWord,
} from '@langplayer/shared';
import { useLanguage } from '@/contexts/LanguageContext';
import { useDictionaryContext } from '@/contexts/DictionaryContext';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { gridColumnCount } from '@/lib/constants';
import { ICON_MUTED } from '@/lib/theme-colors';
import { PageContainer } from '@/components/layout/PageContainer';
import { OfflineFeatureNotice } from '@/components/OfflineFeatureNotice';
import { SearchBar } from '@/components/ui/search-bar';
import { Pressable } from '@/components/ui/pressable';
import { ErrorNotice } from '@/components/ui/error-notice';
import { useOfflineWordListState } from '@/hooks/use-offline-word-list';
import { Pill, Pills } from '@/components/ui/pills';
import { WordListCard } from '@/components/word-list/WordListCard';
import { WordGridRow, chunkWordGridRows, wordGridRowKey } from '@/components/word-list/WordGrid';
import { fetchWordListPage, WORD_LIST_PAGE_SIZE } from '@/lib/word-list';

interface CategoryState {
  open: boolean;
  loading: boolean;
  words: WordListWord[];
  total: number;
}

/**
 * Study → Word List (SPEC-126), mobile port.
 *
 * The chrome mirrors the grammar browser (scale pills, level pills, keyword,
 * advanced panel, list/category toggle) with the same two deliberate
 * differences as web: the rows are word cards, and there is no completion
 * checkbox. The filters are local state — a native screen has no shareable
 * query string — but the request itself is the shared
 * `wordListQueryString`, so both clients hit the same endpoint shape.
 */
export default function WordListScreen() {
  const { l1Lang, l2Lang } = useLanguage();
  const { setDetailHead, setSidebarSource, setCameFromSearch } = useDictionaryContext();
  const router = useRouter();
  const t = useT();
  const { width } = useResponsive();
  const numColumns = gridColumnCount(width);
  const l2 = l2Lang.code;

  const [filters, setFilters] = useState<WordListFilters>(() => defaultWordListFilters(l2));
  const [data, setData] = useState<WordListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offlineWordListState = useOfflineWordListState(l2);
  const offlineWordListBlocked =
    offlineWordListState === 'needs-update' ||
    offlineWordListState === 'requires-connection';
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [categories, setCategories] = useState<Record<string, CategoryState>>({});
  // Debounced keyword: each keystroke would otherwise hit the endpoint.
  const [keyword, setKeyword] = useState(filters.q);

  const isHsk = isHskWordListL2(l2);
  const showViewToggle = scaleHasPos(filters.scale);

  // A language switch starts the screen over (the previous L2's bands and
  // categories mean nothing for the new one).
  useEffect(() => {
    setFilters(defaultWordListFilters(l2));
    setData(null);
    setError(null);
    setCategories({});
  }, [l2]);

  // One fetch per filter set (the view is cosmetic and does not refetch).
  useEffect(() => {
    let cancelled = false;
    if (offlineWordListBlocked) {
      // Nothing on device to assemble the list from: show the notice and the
      // empty state instead of a raw network error.
      setLoading(false);
      setError(null);
      setData(null);
      return;
    }
    setLoading(true);
    setError(null);
    fetchWordListPage(l2, { ...filters, view: 'list' }, 0)
      .then((next) => {
        if (cancelled) return;
        setData(next);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the view is not a data filter
  }, [l2, filters.scale, filters.level, filters.q, filters.field, filters.pos, offlineWordListBlocked]);

  const update = useCallback(
    (patch: Partial<WordListFilters>) => {
      setFilters((prev) => {
        let next: WordListFilters = { ...prev, ...patch };
        if (next.scale !== prev.scale) {
          // Bands differ per scale, POS exists only on 2025, and pinyin is not
          // a CEFR field (SPEC-126 § Scale switch).
          next = {
            ...next,
            scale: next.scale,
            level: '',
            pos: '',
            field: '',
            view: 'list',
          };
        }
        if (next.view === 'categories' && !scaleHasPos(next.scale)) {
          next = { ...next, view: 'list' };
        }
        return next;
      });
      setCategories({});
    },
    [],
  );

  useEffect(() => {
    setKeyword(filters.q);
  }, [filters.q]);

  useEffect(() => {
    if (keyword === filters.q) return;
    const timer = setTimeout(() => update({ q: keyword }), 300);
    return () => clearTimeout(timer);
  }, [keyword, filters.q, update]);

  const words = data?.words ?? [];

  const rows = useMemo(
    () => chunkWordGridRows(words, numColumns),
    [words, numColumns],
  );

  const loadMore = useCallback(async () => {
    if (!data || loading || loadingMore) return;
    if (data.words.length >= data.total) return;
    setLoadingMore(true);
    try {
      const next = await fetchWordListPage(
        l2,
        { ...filters, view: 'list' },
        data.words.length,
        WORD_LIST_PAGE_SIZE,
      );
      setData((prev) =>
        prev ? { ...next, words: [...prev.words, ...next.words] } : next,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoadingMore(false);
    }
  }, [data, filters, l2, loading, loadingMore]);

  const retry = useCallback(() => {
    setError(null);
    setLoading(true);
    fetchWordListPage(l2, { ...filters, view: 'list' }, 0)
      .then((next) => setData(next))
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : String(cause)),
      )
      .finally(() => setLoading(false));
  }, [filters, l2]);

  /** Open the entry detail page with this grid as the sidebar's nav source. */
  const openWord = useCallback(
    (word: WordListWord) => {
      const entry = word.entry;
      if (!entry) return;

      const items = (data?.words ?? [])
        .flatMap((item) =>
          item.entry
            ? [
                {
                  id: item.entry.id,
                  head: item.entry.head,
                  dictionaryId: item.entry.dictionary?.id ?? 'unknown',
                  entryId: item.entry.id,
                },
              ]
            : [],
        );
      if (!items.some((item) => item.id === entry.id)) {
        items.push({
          id: entry.id,
          head: entry.head,
          dictionaryId: entry.dictionary?.id ?? 'unknown',
          entryId: entry.id,
        });
      }

      setDetailHead(entry.head);
      setSidebarSource({
        kind: 'wordlist',
        items,
        currentId: entry.id,
        source: 'wordlist',
      });
      setCameFromSearch(false);
      router.push(`word/${entry.id.replace(/,/g, '~')}` as any);
    },
    [data, router, setCameFromSearch, setDetailHead, setSidebarSource],
  );

  const toggleCategory = useCallback(
    async (group: WordListPosGroup) => {
      const existing = categories[group.key];
      if (existing?.open) {
        setCategories((prev) => ({
          ...prev,
          [group.key]: { ...existing, open: false },
        }));
        return;
      }
      if (existing && existing.words.length > 0) {
        setCategories((prev) => ({
          ...prev,
          [group.key]: { ...existing, open: true },
        }));
        return;
      }

      setCategories((prev) => ({
        ...prev,
        [group.key]: { open: true, loading: true, words: [], total: group.count },
      }));
      try {
        const next = await fetchWordListPage(
          l2,
          { ...filters, pos: group.key, view: 'list' },
          0,
        );
        setCategories((prev) => ({
          ...prev,
          [group.key]: {
            open: true,
            loading: false,
            words: next.words,
            total: next.total,
          },
        }));
      } catch (cause) {
        setCategories((prev) => ({
          ...prev,
          [group.key]: { open: true, loading: false, words: [], total: group.count },
        }));
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    },
    [categories, filters, l2],
  );

  const loadMoreCategory = useCallback(
    async (group: WordListPosGroup) => {
      const state = categories[group.key];
      if (!state) return;
      try {
        const next = await fetchWordListPage(
          l2,
          { ...filters, pos: group.key, view: 'list' },
          state.words.length,
        );
        setCategories((prev) => ({
          ...prev,
          [group.key]: { ...state, words: [...state.words, ...next.words] },
        }));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    },
    [categories, filters, l2],
  );

  const scaleOptions = wordListScalesFor(l2).map((scale) => ({
    value: scale.value,
    label: scale.label,
  }));

  const levelOptions = [
    { value: '', label: t('label.all') },
    ...(data?.levels ?? []).map((level) => ({ value: level.value, label: level.label })),
  ];

  const fieldOptions = keywordFields(l2).map((field) => ({
    value: field,
    label:
      field === 'head'
        ? t('label.headword')
        : field === 'pinyin'
          ? t('label.pinyin')
          : t('label.all_fields'),
  }));

  const posOptions = [
    { value: '', label: t('label.all') },
    ...(data?.posGroups ?? []).map((group) => ({
      value: group.key,
      label: t(posLabelKey(group.key)),
    })),
  ];

  const offlineNotice = (
    <OfflineFeatureNotice
      l2Code={l2}
      messageKey={
        offlineWordListState === 'needs-update'
          ? 'msg.offline_data_needs_update'
          : undefined
      }
    />
  );

  // First load: none of the chrome is usable before the first response — and
  // rendering it made the level-pill row (a horizontal ScrollView, which is
  // flexGrow/flexShrink by default) stretch into a full-height bar. Show only
  // the spinner. A later filter change keeps the cards and adds a spinner
  // beside the count (SPEC-126 § States, mobile).
  if (loading && !data) {
    return (
      <PageContainer maxWidth="7xl">
        {offlineNotice}
        <View className="flex-1 items-center justify-center py-24">
          <ActivityIndicator size="large" color={ICON_MUTED} />
        </View>
      </PageContainer>
    );
  }

  return (
    <PageContainer maxWidth="7xl">
      {offlineNotice}
      <View className="flex-row items-center justify-between gap-2 px-4 pt-4 pb-2">
        <Text className="flex-1 text-3xl font-bold text-foreground">
          {t('title.word_list')}
        </Text>
        {isHsk && (
          <Pills
            options={scaleOptions}
            value={filters.scale}
            onChange={(scale) => update({ scale: scale as WordListScaleValue })}
            label={t('label.scale')}
          />
        )}
      </View>


      {/* A horizontal ScrollView defaults to flexGrow/flexShrink 1, so in this
          column it either filled the screen (one pill stretched into a
          full-height bar) or was squeezed until the pill labels were clipped.
          Sizing it to its content, with the pills centered instead of
          stretched, fixes both (`RCTScrollView`'s own base style). */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, flexShrink: 0 }}
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingBottom: 4,
          gap: 6,
          alignItems: 'center',
        }}
      >
        {levelOptions.map((level) => (
          <Pill
            key={level.value || 'all'}
            label={level.label}
            active={filters.level === level.value}
            onPress={() => update({ level: level.value })}
          />
        ))}
      </ScrollView>

      <View className="flex-row items-center gap-2 px-4 pt-2 pb-2">
        <View className="min-w-0 flex-1">
          <SearchBar
            value={keyword}
            onChangeText={setKeyword}
            placeholder={t('label.keyword')}
          />
        </View>
        <Pressable
          onPress={() => setAdvancedOpen((open) => !open)}
          accessibilityRole="button"
          accessibilityLabel={t('action.advanced_search')}
          accessibilityState={{ expanded: advancedOpen }}
          className="flex-row items-center gap-1 rounded-md border border-border px-2.5 py-1.5"
        >
          <Text className="text-sm text-muted-foreground">{t('action.advanced_search')}</Text>
          <ChevronDown size={14} color={ICON_MUTED} />
        </Pressable>
      </View>

      {advancedOpen && (
        <View className="gap-2 px-4 pb-2">
          <Text className="text-xs text-muted-foreground">{t('label.keyword_in_field')}</Text>
          <Pills
            options={fieldOptions}
            value={filters.field}
            onChange={(field) => update({ field: field as WordListKeywordField })}
            label={t('label.keyword_in_field')}
          />
          {data?.hasPos && (
            <>
              <Text className="text-xs text-muted-foreground">{t('label.part_of_speech')}</Text>
              <Pills
                options={posOptions}
                value={filters.pos}
                onChange={(pos) => update({ pos })}
                label={t('label.part_of_speech')}
              />
            </>
          )}
        </View>
      )}

      <View className="flex-row items-center justify-between px-4 pb-2">
        <View className="flex-row items-center gap-1.5">
          <Text className="text-xs text-muted-foreground">
            {t('label.words', { count: data?.total ?? 0 })}
          </Text>
          {loading && (
            <ActivityIndicator size="small" color={ICON_MUTED} />
          )}
        </View>
        {showViewToggle && (
          <Pills
            options={[
              { value: 'list', label: t('label.list') },
              { value: 'categories', label: t('label.categories') },
            ]}
            value={filters.view}
            onChange={(view) => update({ view: view as WordListFilters['view'] })}
          />
        )}
      </View>

      {error && (
        <View className="px-4 pb-2">
          <ErrorNotice message={error} />
          <Pressable onPress={retry} className="mt-2 self-start rounded-md border border-border px-3 py-1.5">
            <Text className="text-sm text-foreground">{t('action.retry')}</Text>
          </Pressable>
        </View>
      )}

      {words.length === 0 && !loading ? (
        <View className="mx-4 mt-4 items-center rounded-lg border border-dashed border-border p-8">
          <Text className="text-sm text-muted-foreground">{t('msg.no_results')}</Text>
        </View>
      ) : filters.view === 'categories' && showViewToggle ? (
        <ScrollView contentContainerStyle={{ paddingBottom: 24 }} className="flex-1">
          {(data?.posGroups ?? []).map((group) => {
            const state = categories[group.key];
            return (
              <View key={group.key} className="mx-4 mb-3 overflow-hidden rounded-xl border border-border bg-card">
                <Pressable
                  onPress={() => void toggleCategory(group)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: Boolean(state?.open) }}
                  className="flex-row items-center gap-2 px-3 py-3"
                >
                  <ChevronRight
                    size={16}
                    color={ICON_MUTED}
                    style={{ transform: [{ rotate: state?.open ? '90deg' : '0deg' }] }}
                  />
                  <Text className="text-sm text-foreground">{t(posLabelKey(group.key))}</Text>
                  <Text className="ml-auto text-xs text-muted-foreground">{group.count}</Text>
                </Pressable>
                {state?.open && (
                  <View className="border-t border-border p-3">
                    {state.loading ? (
                      <View className="items-center py-6">
                        <ActivityIndicator color={ICON_MUTED} />
                      </View>
                    ) : (
                      <>
                        {chunkWordGridRows(state.words, numColumns).map((row, rowIndex) => (
                          <WordGridRow
                            key={wordGridRowKey(
                              row[0] ? `${row[0].head}-${row[0].level}` : undefined,
                              rowIndex,
                            )}
                            numColumns={numColumns}
                            className="mb-1 px-0"
                          >
                            {row.map((word) => (
                              <WordListCard
                                key={`${word.head}-${word.level}`}
                                word={word}
                                l1Code={l1Lang.code}
                                l2Code={l2}
                                onPress={openWord}
                              />
                            ))}
                          </WordGridRow>
                        ))}
                        {state.words.length < state.total && (
                          <Pressable
                            onPress={() => void loadMoreCategory(group)}
                            className="mt-3 self-center rounded-md border border-border px-4 py-2"
                          >
                            <Text className="text-sm text-foreground">{t('action.load_more')}</Text>
                          </Pressable>
                        )}
                      </>
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </ScrollView>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(row, index) =>
            wordGridRowKey(
              row[0] ? `${row[0].head}-${row[0].level}` : undefined,
              index,
            )
          }
          contentContainerStyle={{ paddingBottom: 24 }}
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={0.4}
          renderItem={({ item }) => (
            <WordGridRow numColumns={numColumns}>
              {item.map((word) => (
                <WordListCard
                  key={`${word.head}-${word.level}`}
                  word={word}
                  l1Code={l1Lang.code}
                  l2Code={l2}
                  onPress={openWord}
                />
              ))}
            </WordGridRow>
          )}
          ListFooterComponent={
            loadingMore ? (
              <View className="items-center py-4">
                <ActivityIndicator color={ICON_MUTED} />
              </View>
            ) : null
          }
        />
      )}
    </PageContainer>
  );
}
