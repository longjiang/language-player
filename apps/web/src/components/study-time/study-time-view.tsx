'use client';
import { useState } from 'react';
import { Clock, Ellipsis, RefreshCw, Trash2, ExternalLink } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { useStudySummary } from '@/hooks/use-study-summary';
import { useStudyReset } from '@/hooks/use-study-reset';
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { languageName } from '@/lib/language-data';
import { Button } from '@/components/ui/button';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import {
  classicStudyTimeManageUrl, STUDY_ACTIVITY_LABEL_KEYS, studyActivityBreakdown, studyDateLabel, studyDatePlus, studyTimeDuration, studyWeekBars, studyLevelBreakdown, switcherLevelLabel,
} from '@langplayer/shared';
import { StudySummaryScope } from './summary-scope';
import { StudyHeadlineMetrics, StudySummaryCue, StudySummaryGate } from './summary-content';

export function StudyTimeView({ l1, l2 }: { l1: string; l2: string }) {
  return <StudySummaryScope l1={l1} l2={l2}><Detail l1={l1} l2={l2} /></StudySummaryScope>;
}

function Detail({ l1, l2 }: { l1: string; l2: string }) {
  const t = useT();
  const state = useStudySummary(l2);
  const summary = state.summary;
  const reset = useStudyReset({ ...state, l2 });
  const [menuOpen, setMenuOpen] = useState(false);
  const bars = summary ? studyWeekBars(summary) : [];
  const breakdown = summary ? studyActivityBreakdown(summary) : [];
  const path = `/${l1}/${l2}/study-time`;
  return <main className="mx-auto max-w-3xl space-y-5 px-4 py-6">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <Clock aria-hidden="true" className="size-6 text-primary" />
          {t('study_time.detail_title', { language: languageName(l2,l1) })}
        </h1>
      </div>
      {state.signedIn && !state.offline && <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverTrigger asChild><Button variant="outline" size="icon" aria-label={t('action.more')}>
          <Ellipsis className="size-5" aria-hidden="true" />
        </Button></PopoverTrigger>
        <PopoverContent align="end" className="w-40 p-1">
          <button type="button" className="flex w-full items-center gap-2 rounded px-3 py-2 text-start hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => { setMenuOpen(false); state.retry(); }}>
            <RefreshCw className="size-4" aria-hidden="true" /> {t('action.refresh')}
          </button>
          {reset.canReset('measured') && <button type="button" className="flex w-full items-center gap-2 rounded px-3 py-2 text-start text-destructive hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => { setMenuOpen(false); reset.open('measured'); }}>
            <Trash2 className="size-4" aria-hidden="true" /> {t('action.delete')}
          </button>}
        </PopoverContent>
      </Popover>}
    </header>
    {!summary ? <StudySummaryGate state={state} signInHref={`/login?callbackUrl=${encodeURIComponent(path)}`} /> : <>
      <StudyHeadlineMetrics state={state} locale={l1} />
      <StudySummaryCue state={state} locale={l1} />
      <section className="rounded-xl border border-border bg-card p-4 space-y-4">
        <header>
          <h2 className="text-lg font-semibold">{t(state.metrics.comparable ? 'study_time.this_week' : 'study_time.saved_period')}</h2>
          <p className="text-sm text-muted-foreground">
            {studyDateLabel(summary.range.from,l1)} – {studyDateLabel(studyDatePlus(summary.range.to,-1),l1)} · {summary.timeZone}
          </p>
          <p className="mt-2 text-2xl font-bold tabular-nums">{studyTimeDuration(summary.range.totalMs,l1,t)}</p>
        </header>
        <div role="list" aria-label={t('study_time.daily')} className="grid grid-cols-7 gap-1 sm:gap-3">
          {bars.map(bar => {
            const duration = studyTimeDuration(bar.totalMs,l1,t);
            const day = studyDateLabel(bar.date,l1);
            return <div role="listitem" key={bar.date} className="min-w-0 text-center"
              aria-label={`${day}: ${duration}`}>
              <div className="flex h-28 items-end justify-center rounded-md bg-muted/30" aria-hidden="true">
                {bar.fraction !== null && bar.fraction > 0 && <div className="w-3/5 rounded-t-sm bg-primary"
                  style={{ height: `${bar.fraction*100}%`, minHeight: 2 }} />}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{studyDateLabel(bar.date,l1,true)}</p>
              <p className="break-words text-xs font-medium tabular-nums">{duration}</p>
            </div>;
          })}
        </div>
      </section>
      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h2 className="text-lg font-semibold">{t('study_time.activity_breakdown')}</h2>
        {!breakdown.length ? <p className="text-sm text-muted-foreground">{t('study_time.no_activity')}</p> : <ul className="space-y-3">
          {breakdown.map(item => <li key={item.activity}>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
              <span>{t(STUDY_ACTIVITY_LABEL_KEYS[item.activity])}</span>
              <span className="font-medium tabular-nums">{studyTimeDuration(item.totalMs,l1,t)}</span>
            </div>
            <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{width:`${item.fraction*100}%`}} />
            </div>
          </li>)}
        </ul>}
      </section>
      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h2 className="text-lg font-semibold">{t('study_time.by_selected_level')}</h2>
        <p className="text-sm text-muted-foreground">{t('study_time.selected_level_note')}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {([['study_time.saved_period', summary.range.byLevel], ['study_time.measured_lifetime', summary.lifetime.byLevel]] as const).map(([key,values]) =>
            <div key={key}>
              <h3 className="mb-2 text-sm font-semibold">{t(key === 'study_time.saved_period' && state.metrics.comparable ? 'study_time.this_week' : key)}</h3>
              {studyLevelBreakdown(values).length ? <dl className="space-y-2">{studyLevelBreakdown(values).map(group =>
                <div key={group.level} className="flex justify-between gap-2 text-sm">
                  <dt>{group.level === 'unknown' ? t('label.unknown') : switcherLevelLabel(Number(group.level),l2)}</dt>
                  <dd className="font-medium tabular-nums">{studyTimeDuration(group.totalMs,l1,t)}</dd>
                </div>)}</dl> : <p className="text-sm text-muted-foreground">{t('study_time.no_activity')}</p>}
            </div>)}
        </div>
      </section>
      {summary.lifetime.legacyEstimatedMs !== null && <section className="rounded-xl border border-border bg-card p-4 space-y-2">
        <h2 className="font-semibold">{t('study_time.legacy_title')}</h2>
        <p className="text-xl font-semibold tabular-nums">{studyTimeDuration(summary.lifetime.legacyEstimatedMs,l1,t)}</p>
        <p className="text-sm text-muted-foreground">{t('study_time.legacy_note')}</p>
        <p className="text-xs text-muted-foreground">{t('study_time.manage_classic_note')}</p>
        <a href={classicStudyTimeManageUrl(l1,l2)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-primary underline">
          {t('study_time.manage_classic')} <ExternalLink className="size-3.5" aria-hidden="true" />
        </a>
      </section>}
    </>}
    <Dialog open={!!reset.intent} onOpenChange={open => { if(!open) reset.close(); }}>
      <DialogContent showCloseButton={!reset.pending}>
        <DialogTitle>{t('study_time.delete_title')}</DialogTitle>
        <DialogDescription>{t('study_time.delete_confirm',{language:languageName(l2,l1)})}</DialogDescription>
        {reset.error && <p role="alert" className="text-sm text-destructive">{t(reset.error==='conflict'?'study_time.delete_conflict':'study_time.delete_failed')}</p>}
        <DialogFooter>
          <Button variant="outline" disabled={reset.pending} onClick={reset.close}>{t('action.cancel')}</Button>
          <Button variant="destructive" disabled={reset.pending||state.offline||reset.error==='conflict'} onClick={() => void reset.confirm()}>
            {t(reset.pending?'msg.loading':'action.delete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </main>;
}
