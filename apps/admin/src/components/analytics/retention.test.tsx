import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../../../packages/shared/locales/en.json';
import { fetchRetention, type RetentionReport } from '@/lib/analytics-api';
import { Retention } from './retention';

vi.mock('@/lib/analytics-api', () => ({ fetchRetention: vi.fn() }));
const load = vi.mocked(fetchRetention);
const report: RetentionReport = {
  asOf: '2027-02-11',
  languages: ['zh'],
  channels: ['unknown', 'youtube'],
  rows: [
    {
      start: '2027-02-08',
      finish: '2027-02-14',
      signups: 6,
      activated: null,
      week: null,
      month: null,
      week_active: null,
      month_active: null,
    },
    {
      start: '2026-12-29',
      finish: '2027-01-03',
      signups: 10,
      activated: 4,
      week: 3,
      month: 0,
      week_active: 2,
      month_active: 0,
    },
  ],
};
function mount() {
  render(
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={messages}>
      <Retention />
    </NextIntlClientProvider>,
  );
}
afterEach(() => {
  cleanup();
  load.mockReset();
});

it('shows all-signup and activated denominators, true zero and pending', async () => {
  load.mockResolvedValue(report);
  mount();
  const row = within(await screen.findByRole('row', { name: /2026-12-29/ }));
  expect(row.getByText('30.0%')).toBeTruthy();
  expect(row.getByText('50.0%')).toBeTruthy();
  expect(row.getByText('2 / 4')).toBeTruthy();
  expect(row.getAllByText('0.0%')).toHaveLength(2);
  expect(screen.getAllByText('—')).toHaveLength(5);
});

it('retries failed requests and filters without showing stale cohorts', async () => {
  load
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(report)
    .mockResolvedValue({ ...report, rows: [] });
  mount();
  fireEvent.click(await screen.findByText('Retry'));
  await screen.findByText('40.0%');
  const controls = screen.getAllByRole('combobox');
  ['ios', 'zh', 'youtube'].forEach((value, i) =>
    fireEvent.change(controls[i]!, { target: { value } }),
  );
  expect(load).toHaveBeenLastCalledWith(
    { platform: 'ios', language: 'zh', acquisition: 'youtube' },
    expect.any(AbortSignal),
  );
  expect(await screen.findByText('No results')).toBeTruthy();
  expect(screen.queryByText('40.0%')).toBeNull();
});
