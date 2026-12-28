import { useStudySurface } from '@/lib/study-time';
import { DemandKeyboardScrollView as KeyboardAwareScrollView } from '@/components/TranslationDemandViewport';
import type { KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { PageContainer } from '@/components/layout/PageContainer';
import { Pressable } from '@/components/ui/pressable';
import { GrammarPointPanel } from '@/components/grammar/GrammarPointPanel';
import { ICON_MUTED } from '@/lib/theme-colors';
import { log } from '@/lib/logger';
import {
  browserPath,
  detailPath,
  filterRows,
  filtersFromQuery,
  is2025,
  levelLabel,
  returnedQuery,
  rowCode,
  rowKey,
  rowLevel,
  rowsFor,
  type GrammarData,
  type GrammarRow as GrammarRowData,
  type GrammarScale,
} from '@/lib/grammar';
import { supportsGrammar } from '@/lib/grammar-scale';
import { loadGrammarData, type GrammarLoadResult } from '@/lib/grammar-data';

/**
 * One grammar point (SPEC-119 § Detail page / § Mobile port).
 *
 * The body is `GrammarPointPanel` — shared with the Focus on Form dialog (SPEC-121) — so this
 * route only adds the page chrome: back-to-list, the title, and `‹`/`›` through the list the
 * reader arrived from (a direct visit walks the active scale's full order), disabled at the ends.
 *
 * `id` is the 2025 item id or the 2010 bank row id (a 2010 `code` is not unique, so it cannot be
 * the key), and the `scale` + `return` query parameters are the browser's.
 */
export default function GrammarDetailScreen() {
  const t = useT();
  const router = useRouter();
  const { l2Lang } = useLanguage();
  const params = useLocalSearchParams<{ id: string; scale?: string; return?: string }>();
  const id = typeof params.id === 'string' ? params.id : '';

  const [result, setResult] = useState<GrammarLoadResult | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    void loadGrammarData().then((next) => {
      if (!cancelled) setResult(next);
    });
    return () => {
      cancelled = true;
    };
  }, [retryKey]);

  const scale: GrammarScale = params.scale === '2010' ? '2010' : '2025';
  const returnQuery = returnedQuery({ return: params.return });

  const open = (target: GrammarRowData) => {
    router.push(detailPath(rowKey(scale, target), scale, returnQuery ?? '') as never);
  };

  // A new point starts at the top of its own page.
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [id]);

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    // A deep link has no list underneath: land on the browser, restoring the filters the link
    // carried (the browser's state is screen state, so it can rebuild from `restore`).
    router.replace(browserPath(returnQuery) as never);
  };

  const data: GrammarData | null = result?.ok ? result.data : null;

  const rows = useMemo<GrammarRowData[]>(() => (data ? rowsFor(scale, data) : []), [data, scale]);

  const row = useMemo(
    () => rows.find((candidate) => rowKey(scale, candidate) === id) ?? null,
    [rows, scale, id],
  );
  useStudySurface('lesson',l2Lang.code,!!row);

  // Neighbours follow the list the reader came from; a direct visit walks the scale's full order
  // (SPEC-119 § Detail page).
  const ordered = useMemo(() => {
    if (!data) return [] as GrammarRowData[];
    const filters = filtersFromQuery(returnQuery, scale).filters;
    return filterRows(scale, rows, filters);
  }, [data, rows, returnQuery, scale]);

  const index = useMemo(
    () => ordered.findIndex((candidate) => rowKey(scale, candidate) === id),
    [ordered, scale, id],
  );

  const prev = index > 0 ? ordered[index - 1]! : null;
  const next = index >= 0 && index < ordered.length - 1 ? ordered[index + 1]! : null;

  // The matched 2010 point, as a link to that bank row's detail (2025 only). The corpus items
  // carry the match's code and structure, and the bank row id is resolved by matching them —
  // the same rule web's detail page applies (a code alone spans several rows).
  const matchedBank = useMemo(() => {
    if (!data || !row || scale !== '2025' || !is2025(row) || !row['2010_code']) return null;
    const byCode = data.bank.filter((candidate) => candidate.code === row['2010_code']);
    const found =
      byCode.find((candidate) => candidate.structure === row['2010_structure'])
      ?? byCode[0]
      ?? null;
    if (!found) return null;
    return {
      label: `${found.code} ${found.structure}`,
      onPress: () => router.push(detailPath(found.id, '2010', returnQuery ?? '') as never),
    };
  }, [data, returnQuery, router, row, scale]);

  if (!supportsGrammar(l2Lang.code)) {
    // Unreachable from the nav (hidden for other L2s); a stale link goes back to Study.
    log('[LP Mobile] grammar detail: %s has no grammar data, leaving', l2Lang.code);
    return <Redirect href={'/(tabs)/(vocab)' as never} />;
  }

  if (result === null) {
    return (
      <PageContainer maxWidth="4xl">
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={ICON_MUTED} />
        </View>
      </PageContainer>
    );
  }

  if (!result.ok) {
    return (
      <PageContainer maxWidth="4xl">
        <View className="flex-1 items-center justify-center px-4">
          <Text className="text-center text-sm text-muted-foreground">
            {t('msg.something_wrong')}
          </Text>
          <Pressable
            onPress={() => setRetryKey((key) => key + 1)}
            accessibilityRole="button"
            className="mt-4 rounded-md border border-border px-3 py-1.5"
          >
            <Text className="text-sm text-foreground">{t('action.retry')}</Text>
          </Pressable>
        </View>
      </PageContainer>
    );
  }

  if (!row) {
    // A URL that no longer names a point is a normal 404-ish landing: the id can be stale (the
    // corpus is a committed artifact) or belong to the other syllabus.
    log('[LP Mobile] grammar detail: %s not found in %s', id, scale);
    return (
      <PageContainer maxWidth="4xl">
        <View className="flex-1 items-center justify-center px-4">
          <Text className="text-center text-sm text-muted-foreground">
            {t('msg.no_grammar_matches')}
          </Text>
          <Pressable
            onPress={goBack}
            accessibilityRole="button"
            className="mt-4 rounded-md border border-border px-3 py-1.5"
          >
            <Text className="text-sm text-foreground">{t('label.back_to_list')}</Text>
          </Pressable>
        </View>
      </PageContainer>
    );
  }

  const code = rowCode(scale, row);
  const level = rowLevel(scale, row);

  return (
    <PageContainer maxWidth="4xl">
      {/* Header: back arrow, title (also goes back), prev/next. */}
      <View className="flex-row items-center justify-between gap-2 px-4 pt-4 pb-2">
        <Pressable
          onPress={goBack}
          accessibilityRole="button"
          accessibilityLabel={t('label.back_to_list')}
          className="p-1.5"
        >
          <ArrowLeft size={18} color={ICON_MUTED} />
        </Pressable>

        <Pressable onPress={goBack} accessibilityRole="button" className="min-w-0 flex-1">
          <Text className="text-center text-sm font-medium text-foreground" numberOfLines={1}>
            HSK ({scale}) {t('title.grammar')} {code}
            {scale === '2025' && level ? ` (${t('label.level')} ${levelLabel(scale, level)})` : ''}
          </Text>
        </Pressable>

        <View className="flex-row items-center gap-1">
          <Pressable
            onPress={() => prev && open(prev)}
            disabled={!prev}
            accessibilityRole="button"
            accessibilityLabel={prev ? `${t('action.previous')}: ${rowCode(scale, prev)}` : undefined}
            className={`p-1.5 ${prev ? '' : 'opacity-30'}`}
          >
            <ChevronLeft size={18} color={ICON_MUTED} />
          </Pressable>
          <Pressable
            onPress={() => next && open(next)}
            disabled={!next}
            accessibilityRole="button"
            accessibilityLabel={next ? `${t('action.next')}: ${rowCode(scale, next)}` : undefined}
            className={`p-1.5 ${next ? '' : 'opacity-30'}`}
          >
            <ChevronRight size={18} color={ICON_MUTED} />
          </Pressable>
        </View>
      </View>

      <KeyboardAwareScrollView bottomOffset={16} keyboardShouldPersistTaps="handled" ref={scrollRef} contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
        <GrammarPointPanel keyboardAwareParent row={row} scale={scale} matchedBank={matchedBank} />
      </KeyboardAwareScrollView>
    </PageContainer>
  );
}
