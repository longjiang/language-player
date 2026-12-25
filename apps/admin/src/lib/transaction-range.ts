import type { SignupRange } from '@/types/analytics';

/** Match the Analytics backend's inclusive local-calendar window. */
export function transactionRangeBounds(
  range: SignupRange,
  timezone: string,
  now = new Date(),
): { from: string; to: string } {
  if (range === 'all_time') return { from: '', to: '' };
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const number = (key: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find(part => part.type === key)?.value);
  const year = number('year');
  const month = number('month') - 1;
  const day = number('day');
  // UTC is used for arithmetic on the local *calendar date*, not the instant.
  const end = new Date(Date.UTC(year, month, day));
  const start = new Date(end);
  if (range.startsWith('year_')) {
    const historicalYear = Number(range.slice(5));
    return { from: `${historicalYear}-01-01`, to: `${historicalYear}-12-31` };
  }
  switch (range) {
    case 'last_7_days': start.setUTCDate(day - 6); break;
    case 'last_30_days': start.setUTCDate(day - 29); break;
    case 'this_month': start.setUTCDate(1); break;
    case 'this_year': start.setUTCMonth(0, 1); break;
  }
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}
