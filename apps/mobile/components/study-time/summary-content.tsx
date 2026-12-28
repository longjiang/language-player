import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { useT } from '@/hooks/use-t';
import { studyTimeDuration, studyAsOfLabel, type StudySummary } from '@langplayer/shared';
import type { useStudySummary } from '@/hooks/use-study-summary';
type SummaryState = ReturnType<typeof useStudySummary>;

export function StudyHeadlineMetrics({ state, locale, compact = false }: {
  state: SummaryState; locale: string; compact?: boolean;
}) {
  const t = useT();
  const metrics = [
    ['label.today', state.metrics.todayMs],
    ['study_time.this_week', state.metrics.weekMs],
    ['study_time.measured_lifetime', state.metrics.measuredMs],
  ] as const;
  return <View className="flex-row flex-wrap gap-1">
    {metrics.map(([key, val]) => <View key={key} className={compact
      ? 'min-w-[72px] flex-1 items-center'
      : 'min-w-[88px] flex-1 rounded-lg border border-border bg-card p-2'}>
      <Text className="text-xs text-muted-foreground" adjustsFontSizeToFit minimumFontScale={0.85} numberOfLines={2}>{t(key)}</Text>
      <Text className={compact ? 'mt-1 text-base font-semibold text-foreground' : 'mt-1 text-xl font-semibold text-foreground'}
        adjustsFontSizeToFit minimumFontScale={0.8} numberOfLines={1}>{studyTimeDuration(val, locale, t)}</Text>
    </View>)}
  </View>;
}

export function StudyLegacyLine({ summary, locale }: { summary: StudySummary; locale: string }) {
  const t = useT();
  return summary.lifetime.legacyEstimatedMs === null ? null :
    <Text className="text-xs text-muted-foreground">{t('study_time.legacy_estimate', {
      time: studyTimeDuration(summary.lifetime.legacyEstimatedMs, locale, t),
    })}</Text>;
}

export function StudySummaryCue({ state, locale, compact = false }: {
  state: SummaryState; locale: string; compact?: boolean;
}) {
  const t = useT();
  const messages: string[] = [];
  if (state.cached && state.summary) messages.push(t(compact ? 'study_time.cached_short' : 'study_time.cached_as_of',
    { date: studyAsOfLabel(state.summary, locale) }));
  if (state.sync.error) messages.push(t('study_time.sync_error'));
  else if (state.sync.pending > 0) messages.push(t('study_time.pending'));
  return messages.length ? <Text accessibilityLiveRegion="polite" className="text-xs text-muted-foreground">{messages.join(' · ')}</Text> : null;
}

export function StudySummaryGate({ state }: { state: SummaryState }) {
  const t = useT();
  const router = useRouter();
  if (state.loading) return <Text accessibilityRole="progressbar" className="text-sm text-muted-foreground">{t('msg.loading')}</Text>;
  if (!state.signedIn) return <View className="gap-2">
    <Text className="text-sm text-muted-foreground">{t('study_time.sign_in')}</Text>
    <Pressable accessibilityRole="link" className="min-h-11 justify-center" onPress={() => router.push('/login')}><Text className="text-primary underline">{t('action.sign_in')}</Text></Pressable>
  </View>;
  if (state.unavailable) return <View className="gap-2">
    <Text accessibilityLiveRegion="polite" className="text-sm text-muted-foreground">{t(state.offline ? 'study_time.offline_unavailable' : 'study_time.unavailable')}</Text>
    {!state.offline && <Pressable accessibilityRole="button" className="min-h-11 justify-center" onPress={state.retry}><Text className="text-primary underline">{t('action.retry')}</Text></Pressable>}
  </View>;
  return null;
}
