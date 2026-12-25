'use client';

import { useT } from '@/hooks/use-t';
import type { TransactionSummary, TransactionRow } from '@/types/transactions';

export function money(value: number, currency: string, compactUsd = false) {
  return new Intl.NumberFormat('en', {
    style: 'currency', currency, currencyDisplay: compactUsd && currency.toUpperCase() === 'USD' ? 'symbol' : 'code',
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(value);
}

export function EventLabel({ row }: { row: TransactionRow }) {
  const t = useT();
  switch (row.kind) {
    case 'payment': return row.renewal ? t('label.ledger_renewal') : t('label.charged');
    case 'refund': return t('label.ledger_refund');
    case 'chargeback': return t('label.ledger_chargeback');
    case 'adjustment': return t('label.ledger_adjustment');
    default: return t('label.email_unverified');
  }
}

export function LedgerSummary({ summary, compact = false }: { summary: TransactionSummary; compact?: boolean }) {
  const t = useT();
  if (compact) {
    const entries = Object.entries(summary.byCurrency);
    const primary: [string, TransactionSummary['byCurrency'][string]] | undefined = summary.usdTotals ? ['USD', summary.usdTotals] : entries.find(([currency]) => currency === 'USD') ?? entries[0];
    const other = entries.filter(entry => entry[0] !== primary?.[0]);
    const renderCurrency = ([currency, totals]: [string, TransactionSummary['byCurrency'][string]], estimated = false) => (
        <div key={currency} className="rounded-lg border border-border bg-muted/20 p-3 sm:p-4">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="col-span-2 min-w-0 sm:col-span-1">
              <dt className="text-xs font-medium text-muted-foreground">{t('label.ledger_net')} · {currency}</dt>
              <dd className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{estimated ? '≈ ' : ''}{money(totals.net, currency, true)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs font-medium text-muted-foreground">{t('label.ledger_gross')} ({totals.payments})</dt>
              <dd className="mt-1 font-semibold tabular-nums">{estimated ? '≈ ' : ''}{money(totals.gross, currency, true)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs font-medium text-muted-foreground">{t('label.ledger_refund')}</dt>
              <dd className={totals.refunds ? 'mt-1 font-semibold tabular-nums text-destructive' : 'mt-1 font-semibold tabular-nums'}>{estimated && totals.refunds ? '≈ ' : ''}{money(-totals.refunds || 0, currency, true)}</dd>
            </div>
          </dl>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
            <span>{t('label.ledger_chargeback')}: {money(-totals.chargebacks || 0, currency, true)}</span>
            <span>{t('label.ledger_adjustment')}: {money(totals.adjustments, currency, true)}</span>
          </div>
        </div>
    );
    return (
      <div className="space-y-3">
        {primary && renderCurrency(primary, Boolean(summary.usdTotals && entries.some(([currency]) => currency !== 'USD')))}
        {other.length > 0 && (
          <details className="rounded-lg border border-border px-3 py-2 text-sm">
            <summary className="cursor-pointer select-none text-muted-foreground">
              {t('label.other')} · {t('label.ledger_currency')} ({other.length})
            </summary>
            <div className="mt-3 space-y-2">{other.map(entry => renderCurrency(entry))}</div>
          </details>
        )}
        <p className="text-xs text-muted-foreground">
          {t('label.transactions')} {summary.count - summary.unverified} · {t('label.email_unverified')} {summary.unverified}
          {!!summary.missingFx && <span> · FX {t('label.email_unverified')} {summary.missingFx}</span>}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {Object.entries(summary.byCurrency).map(([currency, totals]) => (
        <dl key={currency} className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          {([
            ['label.ledger_gross', totals.gross],
            ['label.ledger_refund', -totals.refunds],
            ['label.ledger_chargeback', -totals.chargebacks],
            ['label.ledger_adjustment', totals.adjustments],
            ['label.ledger_net', totals.net],
          ] as const).map(([key, value]) => (
            <div key={key}>
              <dt className="text-xs font-medium uppercase text-muted-foreground">{t(key)}{key === 'label.ledger_gross' && ` (${totals.payments})`}</dt>
              <dd className="text-lg font-semibold tabular-nums">{money(value || 0, currency)}</dd>
            </div>
          ))}
        </dl>
      ))}
      <p className="text-xs text-muted-foreground">
        {t('label.transactions')} {summary.count - summary.unverified} · {t('label.email_unverified')} {summary.unverified}
      </p>
    </div>
  );
}
