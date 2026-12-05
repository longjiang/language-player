import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { formatNumericLevel, primaryScale } from '@langplayer/shared';
import { baseCode, roundToSignificant } from '@langplayer/utils';
import Toast from 'react-native-toast-message';
import { useLanguage } from '@/contexts/LanguageContext';
import { useProgress } from '@/hooks/use-progress';
import { useT } from '@/hooks/use-t';
import { useLevelTest } from '@/hooks/use-level-test';
import { PageContainer } from '@/components/layout/PageContainer';
import { Button } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { ICON_MUTED } from '@/lib/theme-colors';

/**
 * Study → Level Test (SPEC-127), mobile port.
 *
 * Same run as web — intro, one word at a time, result — from the same shared
 * estimator. The only platform differences are the chrome and AsyncStorage.
 */
export default function LevelTestScreen() {
  const { l1Lang, l2Lang } = useLanguage();
  const t = useT();
  const router = useRouter();
  const l2Code = baseCode(l2Lang.code);
  const { level: appliedLevel, setLevel } = useProgress(l2Code);
  const controller = useLevelTest({
    l2: l2Code,
    l1: l1Lang.code,
    l2Name: l2Lang.name,
    l1Name: l1Lang.name,
    startBand: appliedLevel,
  });
  const [confirmQuit, setConfirmQuit] = useState(false);
  const itemStartedAt = useRef<number>(Date.now());
  const answeredRef = useRef<string | null>(null);

  useEffect(() => {
    itemStartedAt.current = Date.now();
    answeredRef.current = null;
  }, [controller.item?.id]);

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
    },
    [label, setLevel, t],
  );

  const onSeeWords = useCallback(
    (level: number) => {
      const rung = controller.result?.ladder.find((entry) => entry.numeric === level);
      const query = rung ? `?level=${encodeURIComponent(rung.value)}` : '';
      router.push(`/(tabs)/(vocab)/word-list${query}` as never);
    },
    [controller.result, router],
  );

  const header = (
    <View className="mb-4 flex-row items-center gap-2">
      <Pressable onPress={() => router.back()} accessibilityRole="button" className="p-1">
        <ChevronLeft size={22} color={ICON_MUTED} />
      </Pressable>
      <Text className="text-lg font-semibold text-foreground">{t('title.level_test')}</Text>
    </View>
  );

  // ── Result ──
  if (controller.phase === 'finished' && controller.result) {
    const result = controller.result;
    const size = result.size;
    const sizeText = !size
      ? ''
      : size.denominator === 'syllabus'
        ? t('level_test.size_syllabus', {
            known: String(roundToSignificant(size.known)),
            benchmark: String(size.benchmark),
            scale: result.scale === 'hsk_2010' ? 'HSK 2010' : 'HSK 2025',
          })
        : t('level_test.size_frequency', {
            known: String(roundToSignificant(size.known)),
            benchmark: String(size.benchmark),
          });
    const alreadyApplied = appliedLevel === result.level;
    return (
      <PageContainer>
        <ScrollView contentContainerClassName="pb-10">
          {header}
          <View className="items-center gap-1">
            <Text className="text-2xl font-semibold text-foreground">
              {t('level_test.result_title', { level: label(result.level) })}
            </Text>
            {result.levelLow !== result.levelHigh && (
              <Text className="text-sm text-muted-foreground">
                {t('level_test.result_range', {
                  low: label(result.levelLow),
                  high: label(result.levelHigh),
                })}
              </Text>
            )}
          </View>

          {size ? (
            <View className="mt-4 rounded-lg border border-border bg-card p-4">
              <Text className="text-center text-base font-medium text-foreground">{sizeText}</Text>
              <Text className="mt-1 text-center text-sm text-muted-foreground">
                {t('level_test.size_range', {
                  low: String(roundToSignificant(size.low)),
                  high: String(roundToSignificant(size.high)),
                })}
              </Text>
            </View>
          ) : null}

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
                    {label(band.numeric).split(' ').slice(-1)[0]}
                  </Text>
                </View>
              );
            })}
          </View>
          <Text className="mt-2 text-center text-xs text-muted-foreground">
            {t('level_test.measured_on', { count: String(result.answered) })}
          </Text>

          <View className="mt-6 gap-2">
            <Button onPress={() => onApply(result.level)} disabled={alreadyApplied}>
              {alreadyApplied ? t('level_test.applied') : t('level_test.apply', { level: label(result.level) })}
            </Button>
            <Button variant="outline" onPress={() => onSeeWords(result.level)}>
              {t('level_test.see_words', { level: label(result.level) })}
            </Button>
            <Button variant="ghost" onPress={controller.start} disabled={controller.cooldownDays > 0}>
              {controller.cooldownDays > 0
                ? t('level_test.retake_wait', { days: controller.cooldownDays })
                : t('level_test.retake')}
            </Button>
          </View>

          <Text className="mt-4 text-center text-xs text-muted-foreground">
            {t('level_test.disclaimer')}
          </Text>
          <Text className="mt-1 text-center text-xs text-muted-foreground">
            {result.scale === 'cefr'
              ? t('level_test.provenance_bands', { version: result.scaleVersion ?? '' })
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
        <ScrollView contentContainerClassName="pb-10">
          {header}
          <View className="items-center gap-3 pt-6">
            <Text className="text-center text-sm text-muted-foreground">
              {t('level_test.intro_body')}
            </Text>
            <Text className="text-center text-xs text-muted-foreground">
              {t('level_test.intro_meta')}
            </Text>
            {controller.cooldownDays > 0 ? (
              <Text className="rounded-lg border border-border bg-muted/40 p-3 text-center text-sm text-muted-foreground">
                {t('level_test.retake_wait', { days: controller.cooldownDays })}
              </Text>
            ) : (
              <View className="w-full gap-2 pt-2">
                {controller.hasSavedRun && (
                  <Button onPress={controller.resume}>{t('level_test.resume')}</Button>
                )}
                <Button variant={controller.hasSavedRun ? 'outline' : 'default'} onPress={controller.start}>
                  {controller.hasSavedRun ? t('level_test.start_over') : t('level_test.start')}
                </Button>
              </View>
            )}
          </View>
        </ScrollView>
      </PageContainer>
    );
  }

  // ── Paused / error ──
  if (controller.phase === 'paused' || controller.phase === 'error') {
    return (
      <PageContainer>
        <ScrollView contentContainerClassName="pb-10">
          {header}
          <View className="items-center gap-3 pt-10">
            <Text className="text-center text-sm text-muted-foreground">
              {controller.phase === 'paused' ? t('level_test.paused') : t('level_test.generating_failed')}
            </Text>
            <View className="flex-row gap-2">
              <Button onPress={controller.retryItem}>{t('action.retry')}</Button>
              <Button variant="outline" onPress={controller.skipItem}>
                {t('action.skip')}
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
      <ScrollView contentContainerClassName="pb-10">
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
