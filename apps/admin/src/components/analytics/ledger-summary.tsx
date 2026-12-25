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

export function LedgerSummary({ summary }: { summary: TransactionSummary }) {
  const t = useT();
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
