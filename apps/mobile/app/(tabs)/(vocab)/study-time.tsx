import { panel } from '@/components/ui/presentation';
import { cn } from '@/lib/utils';
import { PageHeading } from '@/components/ui/page-heading';
import React from 'react';
import { Platform, ScrollView, Text, View, Linking } from 'react-native';
import { useLanguage } from '@/contexts/LanguageContext';
import { Clock, Ellipsis, ExternalLink } from 'lucide-react-native';
import { ICON_MUTED } from '@/lib/theme-colors';
import { MenuView } from '@/components/ui/menu-view';
import { useT } from '@/hooks/use-t';
import { useStudySummary } from '@/hooks/use-study-summary';
import { useStudyReset } from '@/hooks/use-study-reset';
import * as Dialog from '@/components/ui/dialog';
import { Button, buttonTextClass } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { logwarn } from '@/lib/logger';
import { PageContainer } from '@/components/layout/PageContainer';
import { StudyHeadlineMetrics, StudySummaryCue, StudySummaryGate } from '@/components/study-time/summary-content';
import { classicStudyTimeManageUrl, STUDY_ACTIVITY_LABEL_KEYS, studyActivityBreakdown, studyDateLabel, studyDatePlus, studyTimeDuration, studyWeekBars, studyLevelBreakdown, switcherLevelLabel } from '@langplayer/shared';

export default function StudyTimeScreen() {
  const t = useT();
  const { l1Lang, l2Lang } = useLanguage();
  const locale = l1Lang.code;
  const state = useStudySummary(l2Lang.code);
  const summary = state.summary;
  const reset = useStudyReset({...state,l2:l2Lang.code});
  const breakdown = summary ? studyActivityBreakdown(summary) : [];
  return <PageContainer maxWidth="3xl">
    <ScrollView className="flex-1" contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 40, gap: 16 }}>
      <View className="flex-row items-center justify-between gap-2">
        <PageHeading icon={Clock} title={t('study_time.detail_title', { language: l2Lang.name })} className="flex-1" />
        {state.signedIn && !state.offline && <MenuView
          actions={[{id:'refresh',title:t('action.refresh'),image:Platform.select({ios:'arrow.clockwise',android:'ic_menu_rotate'})}, ...(reset.canReset('measured')?[{id:'delete',title:t('action.delete'),image:Platform.select({ios:'trash',android:'ic_menu_delete'}),attributes:{destructive:true}}]:[])]}
          onPressAction={({nativeEvent}) => nativeEvent.event==='delete'?reset.open('measured'):state.retry()}>
          <View accessible accessibilityRole="button" accessibilityLabel={t('action.more')} className="min-h-11 min-w-11 items-center justify-center">
            <Ellipsis size={24} color={ICON_MUTED} />
          </View>
        </MenuView>}
      </View>
      {!summary ? <StudySummaryGate state={state} /> : <>
        <StudyHeadlineMetrics state={state} locale={locale} />
        <StudySummaryCue state={state} locale={locale} />
        <View className={cn(panel, 'gap-3 p-3')}>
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
        <View className={cn(panel, 'gap-3 p-4')}>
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
        <View className={cn(panel, 'gap-3 p-4')}>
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
        {summary.lifetime.legacyEstimatedMs !== null && <View className="gap-2 rounded-2xl border border-border/80 bg-card p-4">
          <Text accessibilityRole="header" className="font-semibold text-foreground">{t('study_time.legacy_title')}</Text>
          <Text className="text-xl font-semibold text-foreground">{studyTimeDuration(summary.lifetime.legacyEstimatedMs,locale,t)}</Text>
          <Text className="text-sm text-muted-foreground">{t('study_time.legacy_note')}</Text>
          <Text className="text-xs text-muted-foreground">{t('study_time.manage_classic_note')}</Text>
          <Pressable accessibilityRole="link" className="min-h-11 self-start flex-row items-center gap-1" onPress={() => {
            void Linking.openURL(classicStudyTimeManageUrl(l1Lang.code,l2Lang.code)).catch(error => {
              logwarn('[LP Mobile] Classic link failed',error); // non-info-level: OS link failure — stack trace needed
            });
          }}>
            <Text className="text-sm font-medium text-primary underline">{t('study_time.manage_classic')}</Text><ExternalLink size={14} color={ICON_MUTED} />
          </Pressable>
        </View>}
      </>}
    </ScrollView>
    <Dialog.Root open={!!reset.intent} onOpenChange={open => { if(!open) reset.close(); }}>
      <Dialog.Portal>
        <Dialog.Content containerClassName="px-4">
          <Dialog.Title>{t('study_time.delete_title')}</Dialog.Title>
          <Dialog.Description>{t('study_time.delete_confirm',{language:l2Lang.name})}</Dialog.Description>
          {reset.error && <Text accessibilityLiveRegion="polite" className="text-sm text-destructive">{t(reset.error==='conflict'?'study_time.delete_conflict':'study_time.delete_failed')}</Text>}
          <View className="flex-row flex-wrap justify-end gap-2">
            <Button variant="outline" disabled={reset.pending} onPress={reset.close}><Text className={buttonTextClass('outline')}>{t('action.cancel')}</Text></Button>
            <Button variant="destructive" disabled={reset.pending||state.offline||reset.error==='conflict'} onPress={() => void reset.confirm()}><Text className={buttonTextClass('destructive')}>{t(reset.pending?'msg.loading':'action.delete')}</Text></Button>
          </View>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </PageContainer>;
}
