import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { useLanguage } from '@/contexts/LanguageContext';
import { useT } from '@/hooks/use-t';
import { useStudySummary } from '@/hooks/use-study-summary';
import { studyTimeDuration, studyLevelBreakdown, switcherLevelLabel } from '@langplayer/shared';
import { StudyLegacyLine, StudySummaryCue, StudySummaryGate } from './summary-content';

export function LearningPathEffort({ total }: { total: { low:number; high:number } }) {
  const t = useT();
  const router = useRouter();
  const { l1Lang, l2Lang } = useLanguage();
  const state = useStudySummary(l2Lang.code);
  return <View className="mb-6 flex-row flex-wrap gap-3">
    <View className="min-w-[140px] flex-1 gap-2 rounded-xl border border-border bg-card p-3">
      <Text accessibilityRole="header" className="text-sm font-semibold text-primary">{t('study_time.recorded_effort')}</Text>
      {state.summary ? <>
        <Text className="text-2xl font-bold text-foreground">{studyTimeDuration(state.metrics.measuredMs,l1Lang.code,t)}</Text>
        <Text className="text-xs text-muted-foreground">{t('study_time.measured_lifetime')}</Text>
        <StudyLegacyLine summary={state.summary} locale={l1Lang.code} />
        {!!studyLevelBreakdown(state.summary.lifetime.byLevel).length && <View className="gap-2 border-t border-border pt-2">
          <Text className="text-xs font-medium text-foreground">{t('study_time.by_selected_level')}</Text>
          {studyLevelBreakdown(state.summary.lifetime.byLevel).map(group =>
            <View key={group.level} className="flex-row justify-between gap-2">
              <Text className="text-sm text-foreground">{group.level === 'unknown' ? t('label.unknown') : switcherLevelLabel(Number(group.level),l2Lang.code)}</Text>
              <Text className="text-sm font-medium text-foreground">{studyTimeDuration(group.totalMs,l1Lang.code,t)}</Text>
            </View>)}
          <Text className="text-xs text-muted-foreground">{t('study_time.selected_level_note')}</Text>
        </View>}
        <StudySummaryCue state={state} locale={l1Lang.code} compact />
      </> : <StudySummaryGate state={state} />}
      <Pressable accessibilityRole="link" className="min-h-11 justify-center" onPress={() => router.push('/(tabs)/(vocab)/study-time' as never)}>
        <Text className="text-sm font-medium text-primary underline">{t('study_time.details')}</Text>
      </Pressable>
    </View>
    <View className="min-w-[140px] flex-1 gap-2 rounded-xl border border-border bg-muted/30 p-3">
      <Text accessibilityRole="header" className="text-sm font-semibold text-muted-foreground">{t('study_time.estimated_plan')}</Text>
      <Text className="text-lg font-semibold text-foreground">{t('path.total',{l2:l2Lang.name,low:total.low,high:total.high})}</Text>
      <Text className="text-xs text-muted-foreground">{t('study_time.effort_not_proficiency')}</Text>
    </View>
  </View>;
}
