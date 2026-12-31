/**
 * Typed client for SPEC-100 daily analytics and SPEC-163 retention.
 *
 * Uses `authenticatedFetch`, so the Supabase access token mirrored by
 * `SessionTokenMirror` is attached and Flask's blueprint-level admin guard
 * can verify the `app_metadata.is_admin` claim.
 */

import { PYTHON_API_URL } from '@/lib/api-url';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { log, logerr } from '@/lib/logger';
import type { AnalyticsMetric, AnalyticsSeries, SignupRange } from '@/types/analytics';

async function readError(res: Response): Promise<string> {
  try {
    const data = await res.json();
    return data?.error || data?.message || `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

export async function fetchAnalytics(
  metric: AnalyticsMetric,
  range: SignupRange,
  timezone: string,
  signal?: AbortSignal,
  bounds?: { from: string; to: string } | null,
): Promise<AnalyticsSeries> {
  const params = new URLSearchParams({ metric, range, tz: timezone });
  if (range === 'custom' && bounds) {
    params.set('from', bounds.from);
    params.set('to', bounds.to);
  }
  const url = `${PYTHON_API_URL}/admin/analytics?${params.toString()}`;
  log('analytics request', { metric, range, timezone });

  const res = await authenticatedFetch(url, { signal });
  if (!res.ok) {
    const message = await readError(res);
    logerr('analytics failed', {
      metric,
      range,
      timezone,
      status: res.status,
      message,
    });
    throw new Error(message || `HTTP ${res.status}`);
  }

  const data = (await res.json()) as AnalyticsSeries;
  log('analytics response', {
    metric: data.metric,
    range: data.range,
    timezone: data.timezone,
    days: data.days?.length ?? 0,
    total: data.total,
  });
  return data;
}

export interface RetentionCohort {
  start: string;
  finish: string;
  signups: number;
  activated: number | null;
  week: number | null;
  month: number | null;
  week_active: number | null;
  month_active: number | null;
}

export interface RetentionReport {
  asOf: string;
  rows: RetentionCohort[];
  languages: string[];
  channels: string[];
}

export async function fetchRetention(
  filters: { platform: string; language: string; acquisition: string },
  signal: AbortSignal,
): Promise<RetentionReport> {
  const query = new URLSearchParams(filters);
  const res = await authenticatedFetch(`${PYTHON_API_URL}/admin/analytics/retention?${query}`, {
    signal, cache: 'no-store',
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}
