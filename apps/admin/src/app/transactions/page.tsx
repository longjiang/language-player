'use client';

import { AdminShell } from '@/components/layout/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useReportRange, validReportBounds } from '@/hooks/use-report-range';
import { useAuthReady } from '@/hooks/use-auth-ready';
import { LedgerSummary, EventLabel, money } from '@/components/analytics/ledger-summary';
import { useT } from '@/hooks/use-t';
import { log, logerr } from '@/lib/logger';
import { browserTimeZone } from '@/lib/timezone';
import { transactionRangeBounds } from '@/lib/transaction-range';
import { reportRanges, type SignupRange } from '@/types/analytics';
import { fetchTransactions, fetchTransactionsCsv } from '@/lib/transactions-api';
import { cn } from '@/lib/utils';
import type {
  TransactionFilters,
  TransactionPage,
  TransactionPlanFilter,
  TransactionRow,
  TransactionSort,
} from '@/types/transactions';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Receipt,
  Repeat,
  Search,
  Filter,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

const PAGE_SIZES = [10, 25, 50, 100] as const;

function transactionDate(value: string | null): { day: string; time: string } {
  if (!value) return { day: '—', time: '' };
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { day: value, time: '' };
  return {
    day: date.toLocaleDateString('en', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }),
    time: date.toLocaleTimeString('en', {
      hour: '2-digit',
      minute: '2-digit',
    }),
  };
}

function SortButton({
  label,
  active,
  direction,
  onClick,
}: {
  label: string;
  active: boolean;
  direction: 'asc' | 'desc';
  onClick: () => void;
}) {
  const Icon = active ? (direction === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 uppercase tracking-wide transition-colors hover:text-foreground"
      onClick={onClick}
    >
      {label}
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
}

export default function TransactionsPage() {
  const t = useT();
  const authReady = useAuthReady();

  const [currency, setCurrency] = useState('');
  const [query, setQuery] = useState('');
  const [plan, setPlan] = useState<TransactionPlanFilter>('all');
  const [sharedRange, setSharedRange, sharedBounds, setSharedCustomRange] = useReportRange();
  const [customBounds, setCustomBounds] = useState<{ from: string; to: string; preset: SignupRange } | null>(null);
  const custom = customBounds?.preset === sharedRange ? customBounds : null;
  const range = custom ? 'custom' : sharedRange;
  const { from, to } = custom ?? sharedBounds ?? transactionRangeBounds(sharedRange, browserTimeZone());
  const [sort, setSort] = useState<TransactionSort>('date_desc');
  const [limit, setLimit] = useState(25);
  const [offset, setOffset] = useState(0);
  const sharedKey = sharedRange + (sharedBounds ? '|' + sharedBounds.from + '|' + sharedBounds.to : '');
  const [priorSharedRange, setPriorSharedRange] = useState(sharedKey);
  if (priorSharedRange !== sharedKey) {
    setPriorSharedRange(sharedKey);
    setOffset(0);
    setCustomBounds(null);
  }
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState({
    query: '', currency: '', plan: 'all' as TransactionPlanFilter, from: '', to: '', limit: 25,
  });

  const [data, setData] = useState<TransactionPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState(false);

  const filters: TransactionFilters = { q: query, currency, plan, from, to, sort, limit, offset };

  useEffect(() => {
    if (!authReady) return undefined;

    const controller = new AbortController();
    let cancelled = false;
    setLoading(true);
    setError('');

    async function load() {
      log('transactions load', { plan, currency, offset });
      try {
        const result = await fetchTransactions(filters, browserTimeZone(), controller.signal);
        if (cancelled) return;
        if (!result.summary?.byCurrency) throw new Error(t('error.general'));
        setData(result);
        log('transactions loaded', {
          total: result.total,
          rows: result.transactions.length,
          totalSales: result.summary.totalSales,
        });
      } catch (err) {
        if (cancelled || (err as { name?: string })?.name === 'AbortError') return;
        logerr('transactions load failed', err);
        setData(null);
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
    // `filters` is rebuilt each render; the primitive fields below are the
    // actual dependencies, so a new object does not re-fire the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, query, currency, plan, from, to, sort, limit, offset, reloadKey, t]);

  function openFilters() {
    setDraft({ query, currency, plan, from, to, limit });
    setFiltersOpen(true);
  }

  function applyFilters() {
    const next = { ...draft, query: draft.query.trim() };
    const changedDates = next.from !== from || next.to !== to;
    const changed = next.query !== query || next.currency !== currency ||
      next.plan !== plan || changedDates || next.limit !== limit;
    setFiltersOpen(false);
    if (!changed) return;
    setQuery(next.query);
    setCurrency(next.currency);
    setPlan(next.plan);
    setLimit(next.limit);
    if (changedDates) {
      if (validReportBounds(next)) {
        setCustomBounds(null);
        setSharedCustomRange({ from: next.from, to: next.to });
      } else {
        setCustomBounds(next.from || next.to ? { from: next.from, to: next.to, preset: sharedRange } : null);
        if (!next.from && !next.to) setSharedRange('all_time');
      }
    }
    setOffset(0);
    setData(null);
  }

  function selectRange(next: SignupRange | 'custom') {
    if (next === 'custom') {
      openFilters();
      return;
    }
    const bounds = transactionRangeBounds(next, browserTimeZone());
    setCustomBounds(null);
    setSharedRange(next);
    if (bounds.from === from && bounds.to === to) return;
    setOffset(0);
    setData(null);
  }

  function toggleDateSort() {
    setSort((current) => (current === 'date_desc' ? 'date_asc' : 'date_desc'));
    setOffset(0);
  }

  function togglePriceSort() {
    setSort((current) => (current === 'price_desc' ? 'price_asc' : 'price_desc'));
    setOffset(0);
  }

  async function handleExport() {
    if (exporting) return;
    setExporting(true);
    try {
      const { blob, filename } = await fetchTransactionsCsv(filters, browserTimeZone());
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      logerr('transactions CSV export failed', err);
      toast.error(err instanceof Error ? err.message : t('error.general'));
    } finally {
      setExporting(false);
    }
  }

  function productLabel(product: TransactionRow['product']): string {
    switch (product) {
      case 'monthly':
        return t('plan.monthly');
      case 'annual':
        return t('plan.annual');
      case 'lifetime':
        return t('plan.lifetime');
      default:
        return product || '—';
    }
  }

  function processorLabel(processor: string | null): string {
    switch (processor) {
      case 'stripe':
        return t('payment.stripe');
      case 'paypal':
        return t('payment.paypal');
      case 'app-store':
        return t('payment.apple_app_store');
      case 'other':
        return t('payment.other');
      default:
        return processor ?? '—';
    }
  }

  const activeFilterCount = Number(Boolean(query)) + Number(Boolean(currency)) +
    Number(plan !== 'all') + Number(range === 'custom');
  const validDraft = (!draft.currency || /^[A-Z]{3}$/.test(draft.currency)) &&
    (!draft.from || !draft.to || draft.from <= draft.to);
  const rows = data?.transactions ?? [];
  const showInitialLoading = loading && !data;
  const dateSortActive = sort === 'date_desc' || sort === 'date_asc';
  const priceSortActive = sort === 'price_desc' || sort === 'price_asc';

  return (
    <AdminShell>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t('title.transactions')}</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            {t('msg.ledger_scope')}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-44">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">
              {t('label.range')}
            </span>
            <Select value={range} onValueChange={value => selectRange(value as SignupRange | 'custom')}>
              <SelectTrigger aria-label={t('label.range')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {reportRanges().map(option => (
                  <SelectItem key={option.value} value={option.value}>{option.literal ? option.label : t(option.label)}</SelectItem>
                ))}
                <SelectItem value="custom">{t('label.from')} / {t('label.to')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button
            variant={activeFilterCount ? 'secondary' : 'outline'}
            size="icon"
            aria-label={t('label.filters')}
            title={t('label.filters')}
            onClick={openFilters}
            className="relative"
          >
            <Filter className="h-4 w-4" />
            {activeFilterCount > 0 && <span className="absolute -right-1 -top-1 rounded-full bg-primary px-1.5 text-[10px] leading-4 text-primary-foreground">{activeFilterCount}</span>}
          </Button>
          <Button
            variant="outline"
            onClick={() => void handleExport()}
            disabled={exporting || loading || !authReady || !data?.total}
          >
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {t('action.export_csv')}
          </Button>
        </div>
      </div>

      <Dialog open={filtersOpen} onOpenChange={setFiltersOpen}>
        <DialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{t('label.filters')}</DialogTitle>
          </DialogHeader>
          <form className="space-y-4" onSubmit={event => {
            event.preventDefault();
            if (validDraft) applyFilters();
          }}>
            <div className="grid grid-cols-[minmax(0,1fr)_6rem] items-end gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
            <label className="block min-w-0 space-y-1 text-xs text-muted-foreground">
              {t('label.keyword')}
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={draft.query} onChange={event => setDraft(d => ({ ...d, query: event.target.value }))}
                  placeholder={t('placeholder.search_transactions')} className="pl-9" />
              </div>
            </label>
              <label className="min-w-0 space-y-1 text-xs text-muted-foreground">
                {t('label.ledger_currency')}
                <Input aria-label={t('label.ledger_currency')} placeholder={t('label.all')} maxLength={3}
                  value={draft.currency} onChange={event => setDraft(d => ({ ...d, currency: event.target.value.toUpperCase() }))} />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="min-w-0">
                <span className="mb-1 block text-xs text-muted-foreground">{t('label.plan')}</span>
                <Select value={draft.plan} onValueChange={value => setDraft(d => ({ ...d, plan: value as TransactionPlanFilter }))}>
                  <SelectTrigger aria-label={t('label.plan')}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('label.all')}</SelectItem>
                    <SelectItem value="monthly">{t('plan.monthly')}</SelectItem>
                    <SelectItem value="annual">{t('plan.annual')}</SelectItem>
                    <SelectItem value="lifetime">{t('plan.lifetime')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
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
              <div className="min-w-0">
                <span className="mb-1 block text-xs text-muted-foreground">{t('label.page_size')}</span>
                <Select value={String(draft.limit)} onValueChange={value => setDraft(d => ({ ...d, limit: Number(value) }))}>
                  <SelectTrigger aria-label={t('label.page_size')}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PAGE_SIZES.map(size => <SelectItem key={size} value={String(size)}>{size}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setDraft({ query: '', currency: '', plan: 'all', from: '', to: '', limit: 25 })}>
                {t('action.clear')}
              </Button>
              <Button type="submit" disabled={!validDraft}>{t('action.apply')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Card className="mt-5">
        <CardContent className="pt-6">
          {data?.summary.byCurrency && <LedgerSummary summary={data.summary} compact />}

          {data && <div className="my-4 border-t border-border" />}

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

          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="px-3 py-2 font-medium">
                    <SortButton
                      label={t('title.date')}
                      active={dateSortActive}
                      direction={sort === 'date_asc' ? 'asc' : 'desc'}
                      onClick={toggleDateSort}
                    />
                  </th>
                  <th className="px-3 py-2 font-medium">{t('label.purchaser')}</th>
                  <th className="px-3 py-2 font-medium">{t('label.product')}</th>
                  <th className="px-3 py-2 text-right font-medium">
                    <SortButton
                      label={t('pricing.price') + ' (USD)'}
                      active={priceSortActive}
                      direction={sort === 'price_asc' ? 'asc' : 'desc'}
                      onClick={togglePriceSort}
                    />
                  </th>
                </tr>
              </thead>
              <tbody>
                {showInitialLoading && (
                  <tr>
                    <td colSpan={4} className="px-3 py-12 text-center text-muted-foreground">
                      <span className="inline-flex items-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {t('msg.loading')}
                      </span>
                    </td>
                  </tr>
                )}

                {!showInitialLoading && rows.length === 0 && !error && (
                  <tr>
                    <td colSpan={4} className="px-3 py-12 text-center text-muted-foreground">
                      <Receipt className="mx-auto mb-2 h-7 w-7" />
                      {t('msg.no_transactions')}
                    </td>
                  </tr>
                )}

                {rows.map((row) => {
                  const when = transactionDate(row.date);
                  return (
                    <tr key={row.eventId ?? `legacy-${row.id}`} className="border-b border-border/70 align-top last:border-0">
                      <td className="whitespace-nowrap px-3 py-3">
                        <div>{when.day}</div>
                        {when.time && (
                          <div className="text-xs text-muted-foreground">{when.time}</div>
                        )}
                      </td>
                      <td className="max-w-[20rem] px-3 py-3">
                        <div className="truncate font-medium">
                          {row.purchaserName || row.purchaserEmail || row.reportingCandidateName || row.reportingCandidateEmail || '—'}
                        </div>
                        {row.purchaserMatchMethod === 'email_heuristic' && (
                          <div className="text-xs text-muted-foreground">{t('label.email_match_heuristic')}</div>
                        )}
                        {row.purchaserMatchMethod === 'unmatched' && <div className="text-xs text-muted-foreground">{t('label.unmatched_purchaser')}</div>}
                        {row.purchaserMatchMethod === 'conflicting' && <div className="text-xs text-muted-foreground">{t('label.conflicting_purchaser')}</div>}
                        {row.purchaserName && row.purchaserEmail && (
                          <div className="truncate text-xs text-muted-foreground">
                            {row.purchaserEmail}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {productLabel(row.product)}
                          {row.autoRenews && ['monthly', 'annual'].includes(row.product ?? '') && (
                            <span title={t('label.auto_renews')} aria-label={t('label.auto_renews')} role="img">
                              <Repeat className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                            </span>
                          )}
                          {row.status && row.status !== 'active' && row.status !== 'draft' && (
                            <Badge variant="secondary">
                              {['active', 'cancelled', 'draft', 'expired'].includes(row.status)
                                ? t('label.status_' + row.status) : row.status}
                            </Badge>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {processorLabel(row.paymentProcessor)}
                          {row.eventId && <span> · #{row.eventId}</span>}
                          {row.originalEventId && <span> → #{row.originalEventId}</span>}
                          {row.ingestionOrigin === 'historical_backfill' && <span> · {t('label.backfilled')}</span>}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                        <div className={cn(row.kind === 'refund' && 'text-destructive')}>
                          {row.currency !== 'USD' && row.usdAmount !== undefined
                            ? row.usdAmount == null ? '—' : '≈ ' + money(row.usdAmount, 'USD', true)
                            : row.price == null ? '—' : (row.priceSource === 'regular' ? '≈ ' : '') + money(row.price, row.currency, true)}
                        </div>
                        {row.currency !== 'USD' && row.usdAmount !== undefined && row.price != null && (
                          <div className="text-xs text-muted-foreground" title={row.fxRateDate ?? undefined}>{money(row.price, row.currency)}</div>
                        )}
                        {(row.kind !== 'payment' || row.renewal) && (
                          <div className={cn('text-xs', row.kind === 'refund' ? 'text-destructive' : 'text-muted-foreground')}><EventLabel row={row} /></div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {data && data.total > 0 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
              <span>
                {t('label.showing_range', {
                  from: data.offset + 1,
                  to: Math.min(data.offset + data.transactions.length, data.total),
                })}
                {' · '}
                {data.total.toLocaleString('en')}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - limit))}
                >
                  <ChevronLeft className="h-4 w-4" />
                  {t('action.previous')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={offset + limit >= data.total}
                  onClick={() => setOffset(offset + limit)}
                >
                  {t('action.next')}
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}

          <p className={cn('mt-4 text-xs text-muted-foreground', !data && 'hidden')}>
            {t('msg.transactions_pricing_source')}
          </p>
        </CardContent>
      </Card>
    </AdminShell>
  );
}
