'use client';

import Link from 'next/link';
import { panel } from '@/components/ui/presentation';
import { useT } from '@/hooks/use-t';
import { studyTimeDuration, studyAsOfLabel } from '@langplayer/shared';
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
  return <dl className={compact
    ? 'flex flex-wrap justify-around gap-x-2 gap-y-1 text-center'
    : 'grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-3'}>
    {metrics.map(([key,val]) => (
      <div key={key} className={compact ? 'min-w-0 flex-1 basis-[4.25rem]' : `p-3 sm:p-4 ${panel}`}>
        <dt className={compact ? 'text-xs font-medium leading-snug text-muted-foreground' : 'text-sm text-muted-foreground'}>{t(key)}</dt>
        <dd className={compact ? 'mt-1 break-words text-base font-bold leading-snug tabular-nums' : 'mt-1 break-words text-xl font-semibold tabular-nums'}>
          {studyTimeDuration(val, locale, t)}
        </dd>
      </div>
    ))}
  </dl>;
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
  if (!messages.length) return null;
  return <p role="status" className="text-xs leading-tight text-muted-foreground">{messages.join(' · ')}</p>;
}

export function StudySummaryGate({ state, signInHref }: { state: SummaryState; signInHref: string }) {
  const t = useT();
  if (state.loading) return <p role="status" className="text-sm text-muted-foreground">{t('msg.loading')}</p>;
  if (!state.signedIn) return <div className="space-y-2">
    <p className="text-sm text-muted-foreground">{t('study_time.sign_in')}</p>
    <Link href={signInHref} className="text-sm font-medium text-highlight-foreground underline">{t('action.sign_in')}</Link>
  </div>;
  if (state.unavailable) return <div className="space-y-2">
    <p role="status" className="text-sm text-muted-foreground">{t(state.offline ? 'study_time.offline_unavailable' : 'study_time.unavailable')}</p>
    {!state.offline && <button type="button" onClick={state.retry} className="text-sm text-highlight-foreground underline">{t('action.retry')}</button>}
  </div>;
  return null;
}
