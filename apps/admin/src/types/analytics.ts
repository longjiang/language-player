/**
 * Shapes returned by the SPEC-100 admin analytics endpoint
 * (`GET /admin/analytics?metric=signups|revenue`).
 */

/** Metrics the analytics screen can plot. */
export type AnalyticsMetric = 'signups' | 'revenue';

/** Range keys accepted by the backend (mirrored in `SIGNUP_RANGES`). */
export type SignupRange = 'last_7_days' | 'this_month' | 'this_year' | 'last_30_days' | 'all_time' | `year_${number}` | 'custom';

/** One day bucket. Dates are ISO `YYYY-MM-DD` in the requested timezone. */
export interface AnalyticsPoint {
  date: string;
  /** Signups for the day, or net USD revenue for the day. */
  value: number;
  /** Transaction count (equal to `value` for signups). */
  count: number;
}

export interface AnalyticsSeries {
  summary?: import('./transactions').TransactionSummary;
  metric: AnalyticsMetric;
  range: SignupRange;
  /** The IANA timezone the days were bucketed in. */
  timezone: string;
  start: string;
  end: string;
  days: AnalyticsPoint[];
  /** Total signups, or total net USD revenue. */
  total: number;
  averagePerDay: number;
  bestDay: AnalyticsPoint | null;
  /** True for signups: Directus-imported accounts are excluded. */
  excludesImportedUsers?: boolean;
}

/** Display order for the metric picker. */
export const ANALYTICS_METRICS: { value: AnalyticsMetric; labelKey: string }[] = [
  { value: 'signups', labelKey: 'label.new_signups' },
  { value: 'revenue', labelKey: 'label.revenue' },
];

/** Display order for the range picker (matches the Teachable-style menu). */
const PRESET_RANGES: { value: SignupRange; labelKey: string }[] = [
  { value: 'last_7_days', labelKey: 'range.last_7_days' },
  { value: 'this_month', labelKey: 'range.this_month' },
  { value: 'last_30_days', labelKey: 'range.last_30_days' },
  { value: 'this_year', labelKey: 'range.this_year' },
  { value: 'all_time', labelKey: 'range.all_time' },
];

/** Complete previous calendar years, starting with the first payment year. */
export function reportRanges(currentYear = new Date().getFullYear()): { value: SignupRange; label: string; literal?: boolean }[] {
  const presets = PRESET_RANGES.map(option => ({ value: option.value, label: option.labelKey }));
  const years = Array.from({ length: Math.max(0, currentYear - 2022) }, (_, i) => {
    const year = currentYear - i - 1;
    return { value: `year_${year}` as SignupRange, label: String(year), literal: true };
  });
  return [...presets.slice(0, -1), ...years, ...presets.slice(-1)];
}
