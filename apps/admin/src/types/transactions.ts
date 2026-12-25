/**
 * Shapes returned by the SPEC-101 admin transactions endpoint
 * (`GET /admin/transactions` and `/admin/transactions/export`).
 */

export type TransactionProduct = 'monthly' | 'annual' | 'lifetime';
export type TransactionPriceSource = 'ledger' | 'regular' | 'unknown';
export type TransactionSort = 'date_desc' | 'date_asc' | 'price_desc' | 'price_asc';
export type TransactionPlanFilter = 'all' | TransactionProduct;

export interface TransactionRow {
  id: number | null;
  eventId: string | null;
  originalEventId: string | null;
  kind: 'payment' | 'refund' | 'chargeback' | 'adjustment' | 'unverified';
  renewal: boolean;
  /** Current subscription auto-renewal state, distinct from invoice history. */
  autoRenews?: boolean;
  date: string | null;
  purchaserName: string;
  purchaserEmail: string;
  ingestionOrigin?: string | null;
  purchaserMatchMethod?: string | null;
  reportingCandidateName?: string;
  reportingCandidateEmail?: string;
  product: string | null;
  /** Signed in the row currency. Regular estimates never enter the totals. */
  price: number | null;
  usdAmount?: number | null;
  usdAmountCents?: number | null;
  fxRate?: string | null;
  fxRateDate?: string | null;
  fxSource?: string | null;
  priceSource: TransactionPriceSource;
  currency: string;
  paymentProcessor: string | null;
  paymentMethod: string | null;
  paymentId: string | null;
  status: string | null;
}

export interface TransactionSummary {
  byCurrency: Record<string, {
    gross: number; refunds: number; chargebacks: number; adjustments: number;
    net: number; payments: number;
  }>;
  usdTotals?: TransactionSummary['byCurrency'][string];
  missingFx?: number;
  unverified: number;
  count: number;
  totalSales: number;
  averageSale: number;
  currency: string;
}

export interface TransactionPricing {
  currency: string;
  /** True while at least one filtered row is still a price-list estimate. */
  estimated: boolean;
  /** How many filtered rows were priced from the payment ledger. */
  ledgerCount: number;
  regular: Record<string, number>;
}

export interface TransactionPage {
  transactions: TransactionRow[];
  total: number;
  limit: number;
  offset: number;
  summary: TransactionSummary;
  pricing: TransactionPricing;
}

export interface TransactionFilters {
  q: string;
  currency?: string;
  plan: TransactionPlanFilter;
  /** ISO `YYYY-MM-DD`, or empty for no bound. */
  from: string;
  to: string;
  sort: TransactionSort;
  limit: number;
  offset: number;
}
