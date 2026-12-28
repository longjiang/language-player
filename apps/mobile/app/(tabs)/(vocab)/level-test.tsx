import { useStudySurface } from '@/lib/study-time';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, ActivityIndicator } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { BookText, Check, ChevronDown, ChevronLeft, ChevronUp, X } from 'lucide-react-native';
import { formatNumericLevel, getLevelLabelWithFallback, primaryScale, supportsLevelTest, supportsWordList } from '@langplayer/shared';
import { baseCode } from '@langplayer/utils';
import Toast from 'react-native-toast-message';
import { subscribeConnectivity } from '@/lib/connectivity';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useResponsive } from '@/hooks/use-responsive';
import { useProgress } from '@/hooks/use-progress';
import { useT } from '@/hooks/use-t';
import { useLevelTest } from '@/hooks/use-level-test';
import { PageContainer } from '@/components/layout/PageContainer';
import { Button, buttonTextClass } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { ICON_MUTED, ICON_ON_PRIMARY } from '@/lib/theme-colors';
import { loadLevelTestHistory, canImportLevelTestHistory, importLevelTestHistory, refreshLevelTestHistory, takeLevelTestReturnTo } from '@/lib/level-test';
import type { StoredLevelTestResult } from '@langplayer/shared';

/** Page padding for every phase of the screen: 16px top (the title must clear
 *  the app header rule), 16px sides (PageContainer is a width cap, not an
 *  inset, so on a phone the buttons would otherwise run edge-to-edge) and a
 *  40px bottom scroll tail. Matches the sibling vocab screens' px-4/pt-4. */
const PAGE_PADDING = { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 40 };

/**
 * Study → Level Test (SPEC-127), mobile port.
 *
 * Same run as web — intro, one word at a time, result — from the same shared
 * estimator. The only platform differences are the chrome and AsyncStorage.
 */
export default function LevelTestScreen() {
  const { user, loading } = useAuth();
  const { l2Lang } = useLanguage();
  if (loading) return <ActivityIndicator />;
  if (!supportsLevelTest(l2Lang.code)) {
    return <Redirect href={supportsWordList(l2Lang.code) ? '/(tabs)/(vocab)/word-list' : '/(tabs)/(vocab)'} />;
  }
  return <LevelTestAccountScreen key={JSON.stringify([user?.id, l2Lang.code])} userId={user?.id} />;
}
function LevelTestAccountScreen({ userId }: { userId?: string }) {
  const { l1Lang, l2Lang } = useLanguage();
  const t = useT();
  const router = useRouter();
  const { isSm } = useResponsive();
  const l2Code = baseCode(l2Lang.code);
  const { level: appliedLevel, setLevel } = useProgress(l2Code);
  const controller = useLevelTest({
    userId,
    l2: l2Code,
    l1: l1Lang.code,
    l2Name: l2Lang.name,
    l1Name: l1Lang.name,
    startBand: appliedLevel,
  });
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [history, setHistory] = useState<StoredLevelTestResult[] | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  useStudySurface('lesson',l2Code,!!controller.item&&!historyOpen&&controller.phase!=='finished'&&controller.phase!=='paused'&&controller.phase!=='error');
  const [selectedResult, setSelectedResult] = useState<StoredLevelTestResult | null>(null);
  const [canImport, setCanImport] = useState(false);
  useEffect(() => {
    if (!userId) return;
    return subscribeConnectivity(state => {
      if (state === 'online') void refreshLevelTestHistory(l2Code, userId).then(results => setHistory(previous => previous === null ? null : results));
    });
  }, [l2Code, userId]);
  useEffect(() => { setHistoryOpen(false); setHistory(null); setSelectedResult(null); }, [l2Code]);
  useEffect(() => {
    if (!historyOpen) return;
    let active = true;
    void (async () => {
      const cached = await loadLevelTestHistory(l2Code, userId);
      if (active) setHistory(cached);
      if (userId) {
        const available = await canImportLevelTestHistory(l2Code);
        if (active) setCanImport(available);
        const results = await refreshLevelTestHistory(l2Code, userId);
        if (active) setHistory(results);
      }
    })();
    return () => { active = false; };
  }, [historyOpen, l2Code, userId, controller.result]);
  const [showAnswers, setShowAnswers] = useState(false);
  useEffect(() => setShowAnswers(false), [controller.result?.completedAt]);
  const itemStartedAt = useRef<number>(Date.now());
  const answeredRef = useRef<string | null>(null);

  useEffect(() => {
    itemStartedAt.current = Date.now();
    answeredRef.current = null;
  }, [controller.item?.id]);

  // Per-level labels on the L2's own scale; CEFR only where it has no label.
  const scaleId = primaryScale(l2Code);
  const label = useCallback(
    (numeric: number) => formatNumericLevel(numeric, scaleId).short,
    [scaleId],
  );

  const onAnswer = useCallback(
    (choiceId: string) => {
      if (!controller.item || answeredRef.current === controller.item.id) return;
      answeredRef.current = controller.item.id;
      controller.answer(choiceId, Date.now() - itemStartedAt.current);
    },
    [controller],
  );

  const onApply = useCallback(
    (level: number) => {
      setLevel(level);
      Toast.show({ type: 'success', text1: t('level_test.applied_toast', { level: label(level) }) });
      // Finishes onboarding / the switch prompt when the test was opened from
      // a level step; from the drawer there is no target and we stay.
      void takeLevelTestReturnTo().then((target) => {
        if (target) router.replace(target as never);
      });
    },
    [label, router, setLevel, t],
  );

  const onSeeWords = useCallback(
    (level: number) => {
      const rung = controller.result?.ladder.find((entry) => entry.numeric === level);
      const query = rung ? `?level=${encodeURIComponent(rung.value)}` : '';
      router.push(`/(tabs)/(vocab)/word-list${query}` as never);
    },
    [controller.result, router],
  );

  const openHistory = () => { setHistory(null); setHistoryOpen(true); };
  const header = (
    <View className="mb-4 flex-row items-center gap-2">
      <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('action.back')} className="p-1">
        <ChevronLeft size={22} color={ICON_MUTED} />
      </Pressable>
      <Text className="flex-1 text-lg font-semibold text-foreground">{t('title.level_test')}</Text>
      {controller.phase === "idle" && <Button variant="outline" size="sm" className="h-auto min-h-11 max-w-[45%] px-2 py-2" onPress={openHistory}>
        <Text className={buttonTextClass('outline') + ' flex-shrink text-center'}>{t('level_test.past_scores')}</Text>
      </Button>}
    </View>
  );

  const historyHeader = (
    <View className="mb-4 flex-row items-center justify-between gap-2">
      <Button variant="ghost" onPress={() => {
        if (selectedResult) { setSelectedResult(null); setShowAnswers(false); }
        else setHistoryOpen(false);
      }}>
        <Text className={buttonTextClass('ghost')}>{t('action.back')}</Text>
      </Button>
      <Text className="text-lg font-semibold text-foreground">{t('level_test.past_scores')}</Text>
    </View>
  );

  if (historyOpen && (!selectedResult || selectedResult.l2 !== l2Code)) {
    const currentHistory = history?.filter(result => result.l2 === l2Code);
    return (
      <PageContainer>
        <ScrollView contentContainerStyle={PAGE_PADDING}>
          {historyHeader}
          {userId && canImport && (
            <Button variant="outline" onPress={() => {
              setCanImport(false);
              void importLevelTestHistory(l2Code, userId).then(results => setHistory(previous => previous === null ? null : results));
            }}><Text className={buttonTextClass('outline')}>{t('level_test.import_device_history')}</Text></Button>
          )}
          {currentHistory === undefined ? <ActivityIndicator /> : currentHistory.length ? (
            <View className="gap-2">
              {currentHistory.map((result, index) => (
                <Pressable key={result.completedAt + index} accessibilityRole="button"
                  onPress={() => { setSelectedResult(result); setShowAnswers(false); }}
                  className="flex-row items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
                  <Text className="flex-1 text-sm text-foreground">{new Date(result.completedAt).toLocaleString(l1Lang.code)}</Text>
                  <Text className="text-sm font-medium text-foreground">{label(result.level)}</Text>
                </Pressable>
              ))}
            </View>
          ) : <Text className="text-center text-muted-foreground">{t('msg.no_results')}</Text>}
        </ScrollView>
      </PageContainer>
    );
  }

  // ── Result ──
  const visibleResult = historyOpen ? selectedResult : controller.phase === 'finished' ? controller.result : null;
  if (visibleResult) {
    const result = visibleResult;
    const alreadyApplied = appliedLevel === result.level;
    return (
      <PageContainer>
        {/* Page padding: the screen sits directly under the app header, so
            without it the title hugs the header rule and (on a phone, where
            PageContainer adds no inset of its own) the buttons run
            edge-to-edge. 16px matches the sibling vocab screens (px-4 pt-4). */}
        <ScrollView contentContainerStyle={PAGE_PADDING}>
          {historyOpen ? historyHeader : header}
          {historyOpen && <Text className="mb-2 text-center text-xs text-muted-foreground">{new Date(result.completedAt).toLocaleString(l1Lang.code)}</Text>}
          <View className="items-center gap-1">
            <Text className="text-2xl font-semibold text-foreground">
              {t('level_test.result_title', { level: label(result.level) })}
            </Text>
            {result.levelLow !== result.levelHigh && (
              <>
                <Text className="text-sm text-muted-foreground">
                  {t('level_test.result_range', {
                    low: label(result.levelLow),
                    high: label(result.levelHigh),
                  })}
                </Text>
                <Text className="text-xs text-muted-foreground">{t('level_test.range_note')}</Text>
              </>
            )}
          </View>

          <View className="mt-4 flex-row items-end justify-between gap-1">
            {result.bands.map((band) => {
              const active = band.numeric >= result.levelLow && band.numeric <= result.levelHigh;
              return (
                <View key={band.numeric} className="flex-1 items-center gap-1">
                  <View className="h-20 w-full items-end justify-end rounded bg-muted/40">
                    <View
                      className={active ? 'w-full rounded bg-primary' : 'w-full rounded bg-muted-foreground/40'}
                      style={{ height: `${Math.max(4, Math.round(band.p * 100))}%` }}
                    />
                  </View>
                  <Text className={active ? 'text-xs font-medium text-foreground' : 'text-xs text-muted-foreground'}>
                    {getLevelLabelWithFallback(band.numeric, scaleId).label}
                  </Text>
                </View>
              );
            })}
          </View>
          <Text className="mt-2 text-center text-xs text-muted-foreground">
            {t('level_test.measured_on', { count: String(result.answered) })}
          </Text>

          {!historyOpen && (
            <View className={isSm ? "mt-6 flex-row gap-2" : "mt-6 gap-2"}>
              <Button variant="outline" accessibilityRole="button"
                className={(isSm ? "flex-1" : "w-full") + " h-auto min-h-12 px-4 py-3"} onPress={() => onSeeWords(result.level)}>
                <BookText size={16} color={ICON_MUTED} />
                <Text className={buttonTextClass('outline') + ' flex-shrink text-center text-base'}>{t('level_test.see_words', {level: label(result.level)})}</Text>
              </Button>
              <Button onPress={() => onApply(result.level)} disabled={alreadyApplied} accessibilityRole="button" accessibilityState={{disabled: alreadyApplied}}
                className={(isSm ? "flex-1" : "w-full") + " h-auto min-h-12 px-4 py-3"}>
                <Check size={16} color={ICON_ON_PRIMARY} />
                <Text className={buttonTextClass('default') + ' flex-shrink text-center text-base'}>
                  {alreadyApplied ? t('level_test.applied') : t('level_test.apply', {level: label(result.level)})}
                </Text>
              </Button>
            </View>
          )}

          {result.responses && result.responses.length > 0 && (
            <View className="mt-6 gap-2">
              <Button variant="ghost" accessibilityRole="button" accessibilityState={{expanded: showAnswers}}
                className="h-auto min-h-11 self-center gap-1.5 px-3 py-2" onPress={() => setShowAnswers(open => !open)}>
                <Text className="text-sm font-medium text-foreground flex-shrink text-center">
                  {showAnswers ? t('level_test.hide_answers') : t('level_test.show_answers')}
                </Text>
                {showAnswers ? <ChevronUp size={16} color={ICON_MUTED} /> : <ChevronDown size={16} color={ICON_MUTED} />}
              </Button>
              {showAnswers && (
                <View className="gap-1.5">
                  {result.responses.map((row) => (
                    <View key={`${row.head}-${row.band}`} className="flex-row gap-3 rounded-lg border border-border bg-card px-3 py-2.5">
                      {row.correct ? <Check size={16} color={ICON_MUTED} /> : <X size={16} color={ICON_MUTED} />}
                      <View className="min-w-0 flex-1 gap-0.5">
                        <Text className="text-sm font-medium text-foreground">{row.head}</Text>
                        <Text className="text-sm text-muted-foreground">{row.chosen ?? '—'}</Text>
                        {!row.correct && (
                          <Text className="text-sm text-foreground">
                            <Text className="text-muted-foreground">{t('level_test.answer_key')}: </Text>{row.answer}
                          </Text>
                        )}
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}

          {!historyOpen && (
            <View className="mt-4 flex-row flex-wrap items-center justify-center">
              <Pressable accessibilityRole="button" className="min-h-11 justify-center px-3 py-2" onPress={openHistory}>
                <Text className="text-center text-sm text-muted-foreground">{t('level_test.past_scores')}</Text>
              </Pressable>
              <Text accessible={false} accessibilityElementsHidden className="text-muted-foreground">·</Text>
              <Pressable accessibilityRole="button" className="min-h-11 justify-center px-3 py-2" onPress={controller.start}>
                <Text className="text-center text-sm text-muted-foreground">{t('level_test.retake')}</Text>
              </Pressable>
            </View>
          )}

          <Text className="mt-4 text-center text-xs text-muted-foreground">
            {t('level_test.disclaimer')}
          </Text>
          <Text className="mt-1 text-center text-xs text-muted-foreground">
            {result.scale === 'cefr'
              ? t('level_test.provenance_bands')
              : t('level_test.provenance_syllabus', {
                  scale: result.scale === 'hsk_2010' ? 'HSK 2010' : 'HSK 2025',
                })}
          </Text>
        </ScrollView>
      </PageContainer>
    );
  }

  // ── Intro ──
  if (controller.phase === 'idle') {
    return (
      <PageContainer>
        <ScrollView contentContainerStyle={PAGE_PADDING}>
          {header}
          <View className="items-center gap-3 pt-6">
            <Text className="text-center text-sm text-muted-foreground">
              {t('level_test.intro_body')}
            </Text>
            <Text className="text-center text-xs text-muted-foreground">
              {t('level_test.intro_meta')}
            </Text>
            <View className="w-full gap-2 pt-2">
              {controller.hasDeviceRun && !controller.hasSavedRun && (
                <Button variant="outline" onPress={controller.resumeDevice}>
                  <Text className={buttonTextClass('outline')}>{t('level_test.resume_device_test')}</Text>
                </Button>
              )}
              {controller.hasSavedRun && (
                <Button onPress={controller.resume}>
                  <Text className={buttonTextClass('default')}>{t('level_test.resume')}</Text>
                </Button>
              )}
              <Button variant={controller.hasSavedRun ? 'outline' : 'default'} onPress={controller.start}>
                <Text className={buttonTextClass(controller.hasSavedRun ? 'outline' : 'default')}>
                  {controller.hasSavedRun ? t('level_test.start_over') : t('level_test.start')}
                </Text>
              </Button>
            </View>
          </View>
        </ScrollView>
      </PageContainer>
    );
  }

  // ── Paused / error ──
  if (controller.phase === 'paused' || controller.phase === 'error') {
    return (
      <PageContainer>
        <ScrollView contentContainerStyle={PAGE_PADDING}>
          {header}
          <View className="items-center gap-3 pt-10">
            <Text className="text-center text-sm text-muted-foreground">
              {controller.phase === 'paused' ? t('level_test.paused') : t('level_test.generating_failed')}
            </Text>
            <View className="flex-row gap-2">
              <Button onPress={controller.retryItem}>
                <Text className={buttonTextClass('default')}>{t('action.retry')}</Text>
              </Button>
              <Button variant="outline" onPress={controller.skipItem}>
                <Text className={buttonTextClass('outline')}>{t('action.skip')}</Text>
              </Button>
            </View>
          </View>
        </ScrollView>
      </PageContainer>
    );
  }

  // ── Running / loading ──
  const progress = Math.min(controller.total, controller.answered + 1);
  return (
    <PageContainer>
      <ScrollView contentContainerStyle={PAGE_PADDING}>
        {header}
        <View className="gap-1">
          <View className="flex-row items-center justify-between">
            <Text className="text-xs text-muted-foreground">
              {t('level_test.progress', { current: progress, total: controller.total })}
            </Text>
            {confirmQuit ? (
              <View className="flex-row items-center gap-2">
                <Text className="text-xs text-foreground">{t('level_test.quit_confirm')}</Text>
                <Pressable onPress={controller.quit}>
                  <Text className="text-xs text-primary underline">{t('level_test.quit')}</Text>
                </Pressable>
                <Pressable onPress={() => setConfirmQuit(false)}>
                  <Text className="text-xs text-muted-foreground underline">{t('action.cancel')}</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable onPress={() => setConfirmQuit(true)}>
                <Text className="text-xs text-muted-foreground underline">{t('level_test.quit')}</Text>
              </Pressable>
            )}
          </View>
          <View className="h-1.5 w-full overflow-hidden rounded bg-muted">
            <View
              className="h-full bg-primary"
              style={{ width: `${Math.round((controller.answered / controller.total) * 100)}%` }}
            />
          </View>
        </View>

        {controller.item && controller.item.choices ? (
          <View className="mt-6 gap-2">
            <Text className="text-center text-xl font-semibold text-foreground">
              {t('level_test.choose_prompt', { word: controller.item.head })}
            </Text>
            {controller.item.pronunciation ? (
              <Text className="text-center text-sm text-muted-foreground">
                {controller.item.pronunciation}
              </Text>
            ) : null}
            <View className="mt-2 gap-2">
              {controller.item.choices.map((choice, index) => (
                <Pressable
                  key={choice.id}
                  onPress={() => onAnswer(choice.id)}
                  accessibilityRole="radio"
                  className="flex-row items-center gap-3 rounded-lg border border-border bg-card px-4 py-3"
                >
                  <Text className="text-xs text-muted-foreground">{index + 1}</Text>
                  <Text className="flex-1 text-sm text-foreground">{choice.text}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : (
          <View className="items-center gap-3 pt-16">
            <ActivityIndicator />
            <Text className="text-sm text-muted-foreground">{t('level_test.generating')}</Text>
          </View>
        )}
      </ScrollView>
    </PageContainer>
  );
}
