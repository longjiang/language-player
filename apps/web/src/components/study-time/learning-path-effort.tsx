'use client';
import Link from 'next/link';
import { useT } from '@/hooks/use-t';
import { useStudySummary } from '@/hooks/use-study-summary';
import { studyTimeDuration, studyLevelBreakdown, switcherLevelLabel } from '@langplayer/shared';
import { StudySummaryScope } from './summary-scope';
import { StudyLegacyLine, StudySummaryCue, StudySummaryGate } from './summary-content';

interface Props {
  l1: string; l2: string; language: string; total: { low: number; high: number };
}
export function LearningPathEffort(props: Props) {
  return <StudySummaryScope l1={props.l1} l2={props.l2}><Effort {...props} /></StudySummaryScope>;
}
function Effort({ l1, l2, language, total }: Props) {
  const t = useT();
  const state = useStudySummary(l2);
  const path = `/${l1}/${l2}/study-time`;
  return <div className="mb-6 grid gap-3 sm:grid-cols-2">
    <section className="space-y-2 rounded-xl border border-border bg-card p-4">
      <h2 className="text-sm font-semibold text-primary">{t('study_time.recorded_effort')}</h2>
      {state.summary ? <>
        <p className="text-2xl font-bold tabular-nums">{studyTimeDuration(state.metrics.measuredMs,l1,t)}</p>
        <p className="text-xs text-muted-foreground">{t('study_time.measured_lifetime')}</p>
        <StudyLegacyLine summary={state.summary} locale={l1} />
        {!!studyLevelBreakdown(state.summary.lifetime.byLevel).length && <div className="space-y-2 border-t border-border pt-2">
          <h3 className="text-xs font-medium">{t('study_time.by_selected_level')}</h3>
          <dl className="space-y-1">{studyLevelBreakdown(state.summary.lifetime.byLevel).map(group =>
            <div key={group.level} className="flex justify-between gap-2 text-sm">
              <dt>{group.level === 'unknown' ? t('label.unknown') : switcherLevelLabel(Number(group.level),l2)}</dt>
              <dd className="font-medium tabular-nums">{studyTimeDuration(group.totalMs,l1,t)}</dd>
            </div>)}</dl>
          <p className="text-xs text-muted-foreground">{t('study_time.selected_level_note')}</p>
        </div>}
        <StudySummaryCue state={state} locale={l1} compact />
      </> : <StudySummaryGate state={state} signInHref={`/login?callbackUrl=${encodeURIComponent(`/${l1}/${l2}/learning-path`)}`} />}
      <Link className="text-sm font-medium text-primary underline" href={path}>{t('study_time.details')}</Link>
    </section>
    <section className="space-y-2 rounded-xl border border-border bg-muted/30 p-4">
      <h2 className="text-sm font-semibold text-muted-foreground">{t('study_time.estimated_plan')}</h2>
      <p className="text-xl font-semibold">{t('path.total', { l2:language, low:total.low, high:total.high })}</p>
      <p className="text-xs text-muted-foreground">{t('study_time.effort_not_proficiency')}</p>
    </section>
  </div>;
}
