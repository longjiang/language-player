import React from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { useLanguage } from '@/contexts/LanguageContext';
import { Ellipsis } from 'lucide-react-native';
import { ICON_MUTED } from '@/lib/theme-colors';
import { MenuView } from '@/components/ui/menu-view';
import { useT } from '@/hooks/use-t';
import { useStudySummary } from '@/hooks/use-study-summary';
import { PageContainer } from '@/components/layout/PageContainer';
import { StudyHeadlineMetrics, StudySummaryCue, StudySummaryGate } from '@/components/study-time/summary-content';
import { STUDY_ACTIVITY_LABEL_KEYS, studyActivityBreakdown, studyDateLabel, studyDatePlus, studyTimeDuration, studyWeekBars, studyLevelBreakdown, switcherLevelLabel } from '@langplayer/shared';

export default function StudyTimeScreen() {
  const t = useT();
  const { l1Lang, l2Lang } = useLanguage();
  const locale = l1Lang.code;
  const state = useStudySummary(l2Lang.code);
  const summary = state.summary;
  const breakdown = summary ? studyActivityBreakdown(summary) : [];
  return <PageContainer maxWidth="3xl">
    <ScrollView className="flex-1" contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 40, gap: 16 }}>
      <View className="flex-row items-center justify-between gap-2">
        <Text accessibilityRole="header" className="flex-1 text-2xl font-bold text-foreground">{t('study_time.detail_title', { language: l2Lang.name })}</Text>
        {state.signedIn && !state.offline && <MenuView
          actions={[{id:'refresh',title:t('action.refresh'),image:Platform.select({ios:'arrow.clockwise',android:'ic_menu_rotate'})}]}
          onPressAction={() => state.retry()}>
          <View accessible accessibilityRole="button" accessibilityLabel={t('action.more')} className="min-h-11 min-w-11 items-center justify-center">
            <Ellipsis size={24} color={ICON_MUTED} />
          </View>
        </MenuView>}
      </View>
      {!summary ? <StudySummaryGate state={state} /> : <>
        <StudyHeadlineMetrics state={state} locale={locale} />
        <StudySummaryCue state={state} locale={locale} />
        <View className="gap-3 rounded-xl border border-border bg-card p-3">
          <Text accessibilityRole="header" className="text-lg font-semibold text-foreground">{t(state.metrics.comparable ? 'study_time.this_week' : 'study_time.saved_period')}</Text>
          <Text className="text-sm text-muted-foreground">{studyDateLabel(summary.range.from, locale)} – {studyDateLabel(studyDatePlus(summary.range.to,-1),locale)} · {summary.timeZone}</Text>
          <Text className="text-2xl font-bold text-foreground">{studyTimeDuration(summary.range.totalMs, locale, t)}</Text>
          <View accessibilityLabel={t('study_time.daily')} className="flex-row gap-1">
            {studyWeekBars(summary).map(bar => {
              const duration = studyTimeDuration(bar.totalMs, locale, t);
              return <View key={bar.date} accessible accessibilityLabel={studyDateLabel(bar.date,locale) + ': ' + duration} className="min-w-0 flex-1 items-center gap-1">
                <View className="h-28 w-full items-center justify-end rounded-md bg-muted/30">
                  {bar.fraction !== null && bar.fraction > 0 && <View className="w-3/5 rounded-t-sm bg-primary" style={{ height: Math.max(2, bar.fraction * 112) }} />}
                </View>
                <Text numberOfLines={1} adjustsFontSizeToFit className="text-xs text-muted-foreground">{studyDateLabel(bar.date,locale,true)}</Text>
                <Text className="text-xs font-medium text-foreground" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.65}>{duration}</Text>
              </View>;
            })}
          </View>
        </View>
        <View className="gap-3 rounded-xl border border-border bg-card p-4">
          <Text accessibilityRole="header" className="text-lg font-semibold text-foreground">{t('study_time.activity_breakdown')}</Text>
          {!breakdown.length ? <Text className="text-sm text-muted-foreground">{t('study_time.no_activity')}</Text> :
            breakdown.map(item => <View key={item.activity} className="gap-1">
              <View className="flex-row justify-between gap-2">
                <Text className="flex-1 text-sm text-foreground">{t(STUDY_ACTIVITY_LABEL_KEYS[item.activity])}</Text>
                <Text className="text-sm font-medium text-foreground">{studyTimeDuration(item.totalMs,locale,t)}</Text>
              </View>
              <View className="h-2 flex-row overflow-hidden rounded-full bg-muted">
                <View className="rounded-full bg-primary" style={{flex:item.fraction}} />
                <View style={{flex:1-item.fraction}} />
              </View>
            </View>)}
        </View>
        <View className="gap-3 rounded-xl border border-border bg-card p-4">
          <Text accessibilityRole="header" className="text-lg font-semibold text-foreground">{t('study_time.by_selected_level')}</Text>
          <Text className="text-sm text-muted-foreground">{t('study_time.selected_level_note')}</Text>
          <View className="flex-row flex-wrap gap-4">
          {([['study_time.saved_period', summary.range.byLevel], ['study_time.measured_lifetime', summary.lifetime.byLevel]] as const).map(([key,values]) =>
            <View key={key} className="min-w-[220px] flex-1 gap-2">
              <Text accessibilityRole="header" className="text-sm font-semibold text-foreground">{t(key === 'study_time.saved_period' && state.metrics.comparable ? 'study_time.this_week' : key)}</Text>
              {studyLevelBreakdown(values).length ? studyLevelBreakdown(values).map(group =>
                <View key={group.level} className="flex-row justify-between gap-2">
                  <Text className="text-sm text-foreground">{group.level === 'unknown' ? t('label.unknown') : switcherLevelLabel(Number(group.level),l2Lang.code)}</Text>
                  <Text className="text-sm font-medium text-foreground">{studyTimeDuration(group.totalMs,locale,t)}</Text>
                </View>) : <Text className="text-sm text-muted-foreground">{t('study_time.no_activity')}</Text>}
            </View>)}
          </View>
        </View>
        {summary.lifetime.legacyEstimatedMs !== null && <View className="gap-2 rounded-xl border border-border bg-card p-4">
          <Text accessibilityRole="header" className="font-semibold text-foreground">{t('study_time.legacy_title')}</Text>
          <Text className="text-xl font-semibold text-foreground">{studyTimeDuration(summary.lifetime.legacyEstimatedMs,locale,t)}</Text>
          <Text className="text-sm text-muted-foreground">{t('study_time.legacy_note')}</Text>
        </View>}
      </>}
    </ScrollView>
  </PageContainer>;
}
