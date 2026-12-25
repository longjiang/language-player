import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { redirect } from 'next/navigation';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { fetchTransactionsCsv } from '@/lib/transactions-api';
import HomePage from './page';
import AnalyticsPage from './analytics/page';
import TransactionsPage from './transactions/page';

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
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
  { ...payment, eventId: '1', price: 42 },
  { ...payment, eventId: '2', price: 53 },
  { ...payment, eventId: '3', price: -3, kind: 'refund', originalEventId: '2' },
  { ...payment, id: 2, product: 'monthly', eventId: '4', currency: 'EUR', price: 8, renewal: true, autoRenews: true },
];
afterEach(() => { cleanup(); vi.clearAllMocks(); });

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
  expect(screen.getAllByLabelText('label.auto_renews')).toHaveLength(1);
  expect(screen.getByText('→ #2')).toBeTruthy();
  expect(screen.getAllByText('-$3.00')).toHaveLength(2);
  expect(screen.getAllByText('-$3.00').every(el => el.className.includes('text-destructive'))).toBe(true);
  const refund = screen.getAllByText('label.ledger_refund').find(el => el.closest('tbody'));
  expect(refund?.className).toContain('text-destructive');
  expect(screen.getByText('$42.00')).toBeTruthy();
  expect(screen.getAllByText('EUR 8.00')).toHaveLength(3);
  expect(screen.getByText('pricing.price (USD)')).toBeTruthy();
  const currency = screen.getByLabelText('label.ledger_currency');
  fireEvent.change(currency, { target: { value: 'eur' } });
  fireEvent.submit(currency.closest('form')!);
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
