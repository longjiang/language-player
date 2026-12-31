import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { redirect } from 'next/navigation';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { fetchTransactionsCsv } from '@/lib/transactions-api';
import { transactionRangeBounds } from '@/lib/transaction-range';
import { browserTimeZone } from '@/lib/timezone';
import { reportRanges } from '@/types/analytics';
import { MetricChart } from '@/components/analytics/metric-chart';
import { HISTORICAL_PROMOTIONS, visiblePromotions } from '@/lib/historical-promotions';
import HomePage from './page';
import AnalyticsPage from './analytics/page';
import TransactionsPage from './transactions/page';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
// The cohort table loads independently of the daily chart's request sequence.
vi.mock('@/lib/analytics-api', async importOriginal => ({
  ...await importOriginal<object>(),
  fetchRetention: async () => ({ rows: [], languages: [], channels: [], asOf: '2027-01-01' }),
}));
vi.mock('@/lib/authenticated-fetch', () => ({ authenticatedFetch: vi.fn() }));
vi.mock('@/hooks/use-auth-ready', () => ({ useAuthReady: () => true }));
vi.mock('@/hooks/use-t', () => {
  const translate = (key: string) => key;
  return { useT: () => translate };
});
vi.mock('@/lib/logger', () => ({ log: vi.fn(), logerr: vi.fn() }));
vi.mock('@/components/layout/admin-shell', () => ({ AdminShell: ({ children }: React.PropsWithChildren) => children }));
vi.mock('@/components/ui/select', () => ({
  Select: ({ children, value, onValueChange }: React.PropsWithChildren<{
    value: string; onValueChange: (value: string) => void;
  }>) => <select value={value} onChange={e => onValueChange(e.target.value)}>{children}</select>,
  SelectContent: ({ children }: React.PropsWithChildren) => children,
  SelectItem: 'option', SelectTrigger: () => null, SelectValue: () => null,
}));

const api = vi.mocked(authenticatedFetch);
const totals = { gross: 95, payments: 2, refunds: 3, chargebacks: 0, adjustments: 0, net: 92 };
const summary = { count: 4, unverified: 0, byCurrency: {
  USD: totals, EUR: { ...totals, payments: 1, gross: 8, refunds: 0, net: 8 },
} };
const payment = { id: 1, status: 'active', product: 'lifetime', currency: 'USD',
  kind: 'payment', priceSource: 'ledger', date: '2025-05-01T12:00:00Z' };
const transactions = [
  { ...payment, eventId: '1', price: 42, status: 'draft' },
  { ...payment, eventId: '2', price: 53 },
  { ...payment, eventId: '3', price: -3, kind: 'refund', originalEventId: '2' },
  { ...payment, id: 2, product: 'monthly', eventId: '4', currency: 'EUR', price: 8, renewal: true, autoRenews: true },
];
afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); });

it('routes home to Analytics and shows signed USD net with separate currency totals', async () => {
  HomePage();
  expect(redirect).toHaveBeenCalledWith('/analytics');
  const base = { start: '2025-05-01', end: '2025-05-02', timezone: 'UTC', range: 'last_7_days' };
  api.mockResolvedValueOnce(Response.json({ ...base, metric: 'signups', total: 12, averagePerDay: 6,
    days: [{ date: base.start, value: 12, count: 12 }] }))
    .mockResolvedValueOnce(Response.json({ ...base, metric: 'revenue', summary, total: 92,
      averagePerDay: 46, days: [{ date: base.start, value: 95, count: 2 }, { date: base.end, value: -3, count: 1 }] }));
  const { container } = render(<AnalyticsPage />);
  await screen.findByText('12');
  fireEvent.change(screen.getAllByRole('combobox')[0]!, { target: { value: 'revenue' } });
  await screen.findAllByText('$92.00');
  expect(screen.getAllByText('EUR 8.00')).toHaveLength(2);
  expect(screen.getAllByText('$92.00').length).toBeGreaterThan(0);
  expect(container.querySelector('svg[role="img"]')?.outerHTML).not.toContain('NaN');
});

it('keeps both payments and the linked reversal visible and passes currency to list and CSV', async () => {
  api.mockImplementation(async () => Response.json({ summary, transactions, total: 4, offset: 0 }));
  const { container } = render(<TransactionsPage />);
  const renewal = await screen.findByText('label.ledger_renewal');
  expect(renewal.className).toContain('text-muted-foreground');
  expect(renewal.previousElementSibling?.textContent).toMatch(/^EUR\s8\.00$/);
  expect(container.querySelectorAll('tbody tr')).toHaveLength(4);
  expect(screen.queryByText('label.charged')).toBeNull();
  expect(screen.queryByText('label.status_active')).toBeNull();
  expect(screen.queryByText('label.status_draft')).toBeNull();
  expect(screen.getAllByLabelText('label.auto_renews')).toHaveLength(1);
  expect(screen.getByText('→ #2')).toBeTruthy();
  expect(screen.getAllByText('-$3.00')).toHaveLength(2);
  expect(screen.getAllByText('-$3.00').every(el => el.className.includes('text-destructive'))).toBe(true);
  const refund = screen.getAllByText('label.ledger_refund').find(el => el.closest('tbody'));
  expect(refund?.className).toContain('text-destructive');
  expect(screen.getByText('$42.00')).toBeTruthy();
  expect(screen.getAllByText('EUR 8.00')).toHaveLength(3);
  expect(screen.getByText('pricing.price (USD)')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'label.filters' }));
  const currency = screen.getByLabelText('label.ledger_currency');
  fireEvent.change(currency, { target: { value: 'eur' } });
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'action.apply' }));
  await waitFor(() => expect(api.mock.calls[1]?.[0]).toContain('currency=EUR'));
  await fetchTransactionsCsv({ currency: 'EUR', from: '', to: '', q: '', plan: 'all',
    limit: 10, offset: 20, sort: 'date_desc' }, 'UTC');
  expect(api.mock.calls[2]?.[0]).toContain('/export?');
  expect(api.mock.calls[2]?.[0]).toContain('currency=EUR');
  expect(api.mock.calls[2]?.[0]).not.toMatch(/limit=|offset=/);
});


it('shows combined estimated USD and the original foreign transaction amount', async () => {
  const converted = {...summary, usdTotals: {...totals, gross: 104, net: 101}, missingFx: 0};
  const convertedRows = transactions.map(r => r.currency === 'EUR' ? {...r, usdAmount: 9, fxRateDate: '2025-05-01'} : r);
  api.mockResolvedValue(Response.json({summary: converted, transactions: convertedRows, total: 4, offset: 0}));
  render(<TransactionsPage />);
  expect(await screen.findByText('≈ $101.00')).toBeTruthy();
  expect(screen.getByText('≈ $9.00')).toBeTruthy();
  expect(screen.getAllByText('EUR 8.00').length).toBeGreaterThan(0);
});


it('omits redundant other-currency details when all records are USD', async () => {
  const single = {count: 3, unverified: 0, byCurrency: {USD: totals}, usdTotals: totals, missingFx: 0};
  api.mockResolvedValue(Response.json({summary: single, transactions: transactions.slice(0,3), total: 3, offset: 0}));
  render(<TransactionsPage />);
  await screen.findByText('$92.00');
  expect(screen.queryByText(/label.other · label.ledger_currency/)).toBeNull();
});

it('uses the analytics calendar windows at local midnight and across DST', () => {
  const now = new Date('2026-03-09T01:00:00Z'); // March 8 in Vancouver.
  expect(transactionRangeBounds('last_7_days', 'America/Vancouver', now)).toEqual({ from: '2026-03-02', to: '2026-03-08' });
  expect(transactionRangeBounds('last_30_days', 'America/Vancouver', now)).toEqual({ from: '2026-02-07', to: '2026-03-08' });
  expect(transactionRangeBounds('this_month', 'America/Vancouver', now)).toEqual({ from: '2026-03-01', to: '2026-03-08' });
  expect(transactionRangeBounds('this_year', 'America/Vancouver', now)).toEqual({ from: '2026-01-01', to: '2026-03-08' });
  expect(transactionRangeBounds('all_time', 'America/Vancouver', now)).toEqual({ from: '', to: '' });
  expect(transactionRangeBounds('year_2024', 'America/Vancouver', now)).toEqual({ from: '2024-01-01', to: '2024-12-31' });
  expect(reportRanges(2026).map(option => option.value)).toEqual(['last_7_days','this_month','last_30_days','this_year','year_2025','year_2024','year_2023','year_2022','all_time']);
});

it('applies preset and custom date filters to the whole ledger summary and CSV', async () => {
  localStorage.setItem('admin.reporting.range', 'all_time');
  api.mockImplementation(async (url) => {
    if (String(url).includes('/export?')) return new Response('csv');
    const filtered = new URL(String(url)).searchParams.has('from');
    const current = filtered ? { count: 1, unverified: 0, byCurrency: { USD: { ...totals, gross: 42, net: 42, payments: 1, refunds: 0 } } } : summary;
    return Response.json({ summary: current, transactions: filtered ? transactions.slice(0, 1) : transactions, total: filtered ? 1 : 4, offset: 0 });
  });
  render(<TransactionsPage />);
  await screen.findByText('$92.00');
  expect(screen.queryByLabelText('label.from')).toBeNull();
  const range = screen.getByRole('combobox');
  fireEvent.change(range, { target: { value: 'last_7_days' } });
  const bounds = transactionRangeBounds('last_7_days', browserTimeZone());
  await waitFor(() => expect(String(api.mock.calls.at(-1)?.[0])).toContain('from=' + bounds.from));
  expect(String(api.mock.calls.at(-1)?.[0])).toContain('to=' + bounds.to);
  await screen.findAllByText('$42.00');
  fireEvent.click(screen.getByRole('button', { name: 'label.filters' }));
  expect(screen.getByLabelText('label.from')).toHaveProperty('value', bounds.from);
  fireEvent.change(screen.getByLabelText('label.from'), { target: { value: '2025-05-01' } });
  fireEvent.change(screen.getByLabelText('label.to'), { target: { value: '2025-05-02' } });
  expect(String(api.mock.calls.at(-1)?.[0])).toContain('from=' + bounds.from);
  fireEvent.click(screen.getByRole('button', { name: 'action.apply' }));
  await waitFor(() => expect(String(api.mock.calls.at(-1)?.[0])).toContain('from=2025-05-01'));
  expect(String(api.mock.calls.at(-1)?.[0])).toContain('to=2025-05-02');
  expect(range).toHaveProperty('value', 'custom');
  await waitFor(() => expect((screen.getByRole('button', { name: 'action.export_csv' }) as HTMLButtonElement).disabled).toBe(false));
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  URL.createObjectURL = vi.fn(() => 'blob:test');
  URL.revokeObjectURL = vi.fn();
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  try {
    fireEvent.click(screen.getByRole('button', { name: 'action.export_csv' }));
    await waitFor(() => expect(String(api.mock.calls.at(-1)?.[0])).toContain('/export?'));
    expect(String(api.mock.calls.at(-1)?.[0])).toContain('from=2025-05-01');
    expect(String(api.mock.calls.at(-1)?.[0])).toContain('to=2025-05-02');
  } finally { click.mockRestore(); URL.createObjectURL = originalCreate; URL.revokeObjectURL = originalRevoke; }
});

it('links Analytics and Transactions ranges in both navigation directions', async () => {
  api.mockImplementation(async url => String(url).includes('/admin/analytics?')
    ? Response.json({ metric: 'signups', range: new URL(String(url)).searchParams.get('range'), start: '2025-01-01', end: '2025-12-31', timezone: 'UTC', total: 12, averagePerDay: 1, days: [{date:'2025-01-01',value:12,count:12}] })
    : Response.json({ summary, transactions, total: 4, offset: 0 }));
  const first = render(<AnalyticsPage />);
  const range = screen.getAllByRole('combobox')[1]!;
  expect(range).toHaveProperty('value', 'last_7_days');
  fireEvent.change(range, { target: { value: 'year_2025' } });
  await waitFor(() => expect(String(api.mock.calls.at(-1)?.[0])).toContain('range=year_2025'));
  first.unmount();
  const second = render(<TransactionsPage />);
  expect(screen.getByRole('combobox')).toHaveProperty('value', 'year_2025');
  await waitFor(() => expect(String(api.mock.calls.at(-1)?.[0])).toContain('from=2025-01-01'));
  expect(String(api.mock.calls.at(-1)?.[0])).toContain('to=2025-12-31');
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'year_2024' } });
  await waitFor(() => expect(String(api.mock.calls.at(-1)?.[0])).toContain('from=2024-01-01'));
  second.unmount();
  render(<AnalyticsPage />);
  expect(screen.getAllByRole('combobox')[1]).toHaveProperty('value', 'year_2024');
  await waitFor(() => expect(String(api.mock.calls.at(-1)?.[0])).toContain('range=year_2024'));
});

it('applies a single-day Analytics custom range and shares it with Transactions', async () => {
  api.mockImplementation(async url => String(url).includes('/admin/analytics?')
    ? Response.json({ metric: 'signups', start: '2026-09-14', end: '2026-09-14', timezone: 'UTC', total: 12, averagePerDay: 12, days: [{ date: '2026-09-14', value: 12, count: 12 }] })
    : Response.json({ summary, transactions, total: 4, offset: 0 }));
  const first = render(<AnalyticsPage />);
  fireEvent.change(screen.getAllByRole('combobox')[1]!, { target: { value: 'custom' } });
  fireEvent.change(screen.getByLabelText('label.from'), { target: { value: '2026-09-14' } });
  fireEvent.change(screen.getByLabelText('label.to'), { target: { value: '2026-09-14' } });
  fireEvent.click(screen.getByRole('button', { name: 'action.apply' }));
  await waitFor(() => expect(String(api.mock.calls.at(-1)?.[0])).toContain('range=custom'));
  expect(String(api.mock.calls.at(-1)?.[0])).toContain('from=2026-09-14&to=2026-09-14');
  first.unmount();
  render(<TransactionsPage />);
  expect(screen.getByRole('combobox')).toHaveProperty('value', 'custom');
  await waitFor(() => expect(String(api.mock.calls.at(-1)?.[0])).toContain('from=2026-09-14&to=2026-09-14'));
});

it('shows the same historical campaign on both metrics and opens the exact period', async () => {
  expect(HISTORICAL_PROMOTIONS).toHaveLength(24);
  expect(visiblePromotions('2024-11-25', '2024-11-25').map(p => p.name)).toEqual(['Black Friday 2024']);
  const days = [{ date: '2024-11-25', value: 42, count: 2 }];
  const period = vi.fn();
  const { rerender } = render(<MetricChart days={days} metric="revenue" onViewPromotion={period} />);
  const saleLabel = screen.getByRole('button', {name: 'Black Friday 2024 · 50% off'});
  expect(saleLabel.textContent).toBe('label.sale');
  fireEvent.click(saleLabel);
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(screen.getByText('$84.50 / ¥608')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', {name: 'View period'}));
  expect(period).toHaveBeenCalledWith({ from: '2024-11-24', to: '2024-12-03' });
  rerender(<MetricChart days={days} metric="signups" onViewPromotion={period} />);
  expect(screen.getByRole('button', {name: 'Black Friday 2024 · 50% off'})).toBeTruthy();
});
