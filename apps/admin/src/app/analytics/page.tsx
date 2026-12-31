'use client';

import { LedgerSummary } from '@/components/analytics/ledger-summary';
import { MetricChart } from '@/components/analytics/metric-chart';
import { Retention } from '@/components/analytics/retention';
import { AdminShell } from '@/components/layout/admin-shell';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useReportRange, validReportBounds } from '@/hooks/use-report-range';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { transactionRangeBounds } from '@/lib/transaction-range';
import { useAuthReady } from '@/hooks/use-auth-ready';
import { useT } from '@/hooks/use-t';
import { fetchAnalytics } from '@/lib/analytics-api';
import { formatChartDay } from '@/lib/chart';
import { log, logerr } from '@/lib/logger';
import { browserTimeZone } from '@/lib/timezone';
import { cn } from '@/lib/utils';
import {
  ANALYTICS_METRICS,
  reportRanges,
  type AnalyticsMetric,
  type AnalyticsSeries,
  type SignupRange,
} from '@/types/analytics';
import { AlertCircle, DollarSign, Loader2, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';

function formatUsd(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatCount(value: number): string {
  return new Intl.NumberFormat('en').format(value);
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-3xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export default function AnalyticsPage() {
  const t = useT();
  const authReady = useAuthReady();
  const [metric, setMetric] = useState<AnalyticsMetric>('signups');
  const [range, setRange, bounds, setCustomRange] = useReportRange();
  const [customOpen, setCustomOpen] = useState(false);
  const [draft, setDraft] = useState({ from: '', to: '' });
  const from = bounds?.from;
  const to = bounds?.to;
  function selectRange(value: SignupRange) {
    if (value !== 'custom') { setRange(value); return; }
    const initial = bounds ?? transactionRangeBounds(range === 'all_time' ? 'last_7_days' : range, browserTimeZone());
    setDraft(initial);
    setCustomOpen(true);
  }
  const [data, setData] = useState<AnalyticsSeries | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!authReady) return undefined;

    const controller = new AbortController();
    let cancelled = false;
    setLoading(true);
    setError('');
    setData(null);

    async function load() {
      const timezone = browserTimeZone();
      log('analytics load', { metric, range, timezone });
      try {
        const result = await fetchAnalytics(metric, range, timezone, controller.signal, from && to ? { from, to } : null);
        if (cancelled) return;
        if (metric === 'revenue' && !result.summary?.byCurrency) throw new Error(t('error.general'));
        setData(result);
        log('analytics loaded', {
          metric: result.metric,
          range: result.range,
          days: result.days.length,
          total: result.total,
          bestDay: result.bestDay,
        });
      } catch (err) {
        if (cancelled || (err as { name?: string })?.name === 'AbortError') return;
        logerr('analytics load failed', err);
        setError(err instanceof Error ? err.message : t('error.general'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [authReady, metric, range, from, to, reloadKey, t]);

  const isRevenue = metric === 'revenue';
  const metricLabel = isRevenue ? t('label.ledger_net') + ' (USD)' : t('label.new_signups');
  const MetricIcon = isRevenue ? DollarSign : TrendingUp;
  const totalLabel = isRevenue ? metricLabel : t('label.total_signups');
  const formatValue = isRevenue ? formatUsd : formatCount;

  return (
    <AdminShell>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t('title.analytics')}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            {isRevenue ? t('msg.ledger_scope') : t('msg.signup_analytics_hint')}
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="w-44">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">
              {t('label.metric')}
            </span>
            <Select value={metric} onValueChange={(value) => setMetric(value as AnalyticsMetric)}>
              <SelectTrigger aria-label={t('label.metric')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ANALYTICS_METRICS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {t(option.labelKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="w-44">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">
              {t('label.range')}
            </span>
            <Select value={range} onValueChange={(value) => selectRange(value as SignupRange)}>
              <SelectTrigger aria-label={t('label.range')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {reportRanges().map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.literal ? option.label : t(option.label)}
                  </SelectItem>
                ))}
                <SelectItem value="custom">{t('label.from')} / {t('label.to')}</SelectItem>
              </SelectContent>
            </Select>
            {range === 'custom' && bounds && <button type="button" onClick={() => selectRange('custom')} className="mt-1 text-xs text-primary hover:underline">{bounds.from} – {bounds.to}</button>}
          </div>
        </div>
      </div>

      <Dialog open={customOpen} onOpenChange={setCustomOpen}>
        <DialogContent aria-describedby={undefined} className="w-[calc(100%-2rem)]">
          <DialogHeader><DialogTitle>{t('label.range')}</DialogTitle></DialogHeader>
          <form className="space-y-4" onSubmit={event => {
            event.preventDefault();
            if (!validReportBounds(draft)) return;
            setCustomRange(draft);
            setCustomOpen(false);
          }}>
            <div className="grid grid-cols-2 gap-3">
              <label className="min-w-0 space-y-1 text-xs text-muted-foreground">
                {t('label.from')}
                <Input type="date" aria-label={t('label.from')} value={draft.from} max={draft.to || undefined}
                  className="block min-w-0 max-w-full appearance-none text-left [&::-webkit-date-and-time-value]:text-left"
                  onChange={event => setDraft(d => ({ ...d, from: event.target.value }))} />
              </label>
              <label className="min-w-0 space-y-1 text-xs text-muted-foreground">
                {t('label.to')}
                <Input type="date" aria-label={t('label.to')} value={draft.to} min={draft.from || undefined}
                  className="block min-w-0 max-w-full appearance-none text-left [&::-webkit-date-and-time-value]:text-left"
                  onChange={event => setDraft(d => ({ ...d, to: event.target.value }))} />
              </label>
            </div>
            <DialogFooter><Button type="submit" disabled={!validReportBounds(draft)}>{t('action.apply')}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {isRevenue && data?.metric === 'revenue' && data.summary?.byCurrency && (
        <Card className="mt-6"><CardContent className="pt-6">
          <LedgerSummary summary={data.summary} compact />
        </CardContent></Card>
      )}
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <Metric
          label={totalLabel}
          value={data ? formatValue(data.total) : '—'}
          hint={data ? `${formatChartDay(data.start)} – ${formatChartDay(data.end)}` : undefined}
        />
        <Metric
          label={t('label.daily_average')}
          value={
            data
              ? isRevenue
                ? formatUsd(data.averagePerDay)
                : data.averagePerDay.toLocaleString('en', { maximumFractionDigits: 1 })
              : '—'
          }
        />
        <Metric
          label={t('label.best_day')}
          value={data?.bestDay ? formatValue(data.bestDay.value) : '—'}
          hint={data?.bestDay ? formatChartDay(data.bestDay.date) : undefined}
        />
      </div>

      {error && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            {error}
          </div>
          <Button variant="outline" size="sm" onClick={() => setReloadKey((key) => key + 1)}>
            {t('action.retry')}
          </Button>
        </div>
      )}

      <Card className="mt-4">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <MetricIcon className="h-4 w-4 text-muted-foreground" />
            {metricLabel}
          </CardTitle>
          {data && (
            <span className="text-xs text-muted-foreground">
              {formatChartDay(data.start)} – {formatChartDay(data.end)}
            </span>
          )}
        </CardHeader>
        <CardContent>
          {loading && !data ? (
            <div className="flex h-72 items-center justify-center gap-2 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
              {t('msg.loading')}
            </div>
          ) : data ? (
            <div className={cn('transition-opacity', loading && 'opacity-60')}>
              <MetricChart
                key={`${data.metric}-${data.range}`}
                days={data.days}
                metric={data.metric}
                onViewPromotion={setCustomRange}
              />
              {data.total === 0 && !data.days.some(day => day.count) && !Object.keys(data.summary?.byCurrency ?? {}).length && (
                <p className="mt-2 text-center text-sm text-muted-foreground">
                  {isRevenue ? t('msg.no_revenue_range') : t('msg.no_signups_range')}
                </p>
              )}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {data && (
        <p className="mt-3 max-w-4xl text-xs text-muted-foreground">
          {isRevenue ? metricLabel : t('msg.signups_exclude_imported')}{' '}
          {t('msg.signups_timezone', { timezone: data.timezone })}
        </p>
      )}
      {authReady && <Retention />}
    </AdminShell>
  );
}
