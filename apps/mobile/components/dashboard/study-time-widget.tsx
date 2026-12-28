import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Clock } from 'lucide-react-native';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { useStudySummary } from '@/hooks/use-study-summary';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetSkeleton, WidgetMessage, WidgetSignInState } from './widget-state';
import { StudyHeadlineMetrics, StudyLegacyLine, StudySummaryCue } from '@/components/study-time/summary-content';

export function StudyTimeWidget({ refreshToken }: { refreshToken: number }) {
  const t = useT();
  const router = useRouter();
  const { l1Lang, l2Lang } = useLanguage();
  const state = useStudySummary(l2Lang.code, refreshToken);
  return <DashboardWidgetShell id="study-time" title={t('title.study_time')} icon={Clock}
    onTitlePress={() => router.push('/(tabs)/(vocab)/study-time' as never)}>
    {state.summary ? <View className="flex-1 justify-center gap-2 px-3 pb-2">
      <StudyHeadlineMetrics state={state} locale={l1Lang.code} compact />
      <StudyLegacyLine summary={state.summary} locale={l1Lang.code} />
      <StudySummaryCue state={state} locale={l1Lang.code} compact />
    </View> : state.loading ? <WidgetSkeleton /> : !state.signedIn ?
      <WidgetSignInState compact message={t('study_time.sign_in')} onSignIn={() => router.push('/login')} /> :
      <WidgetMessage compact tone="error" message={t(state.offline ? 'study_time.offline_unavailable' : 'study_time.unavailable')}
        action={state.offline ? undefined : { label: t('action.retry'), onPress: state.retry }} />}
  </DashboardWidgetShell>;
}
