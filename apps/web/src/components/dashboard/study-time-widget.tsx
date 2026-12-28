'use client';

import Link from 'next/link';
import { Clock } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { useStudySummary } from '@/hooks/use-study-summary';
import { StudyHeadlineMetrics, StudyLegacyLine, StudySummaryCue } from '@/components/study-time/summary-content';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetSkeleton, WidgetSignInState, WidgetMessage } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';

export function StudyTimeWidget({ refreshToken }: DashboardWidgetProps) {
  const t = useT();
  const { l1, l2 } = useLanguage();
  const pathname = usePathname();
  const router = useRouter();
  const state = useStudySummary(l2.code, refreshToken);
  const href = `/${l1.code}/${l2.code}/study-time`;
  return <DashboardWidgetShell id="study-time" title={t('title.study_time')} titleHref={href} icon={Clock}
    bodyClassName="px-3 pb-2">
    {state.loading ? <WidgetSkeleton variant="lines" />
      : !state.signedIn ? <WidgetSignInState compact message={t('study_time.sign_in')}
        onSignIn={() => router.push(`/login?callbackUrl=${encodeURIComponent(pathname)}`)} />
      : state.summary ? <Link href={href} aria-label={t('study_time.details')} className="flex flex-1 flex-col justify-center gap-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <StudyHeadlineMetrics state={state} locale={l1.code} compact />
          <div className="border-t border-border pt-1">
            <StudyLegacyLine summary={state.summary} locale={l1.code} />
            <StudySummaryCue state={state} locale={l1.code} compact />
          </div>
        </Link> : <WidgetMessage compact message={t(state.offline ? 'study_time.offline_unavailable' : 'study_time.unavailable')}
          action={state.offline ? undefined : { label: t('action.retry'), onClick: state.retry }} tone="error" />}
  </DashboardWidgetShell>;
}
