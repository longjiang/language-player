'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useSession } from 'next-auth/react';
import { useDashboardRemoteFeed } from '@/components/dashboard/offline-preview';
import { PYTHON_API_URL } from '@/lib/api-url';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { subscribeStudyTimeSync, getStudyTimeSyncState, acceptStudyResetMetadata } from '@/lib/study-time';
import {
  parseStudySummary, studyTimeMetrics, studySummaryQuery, studyWeekRange,
  type StudySyncState, type StudySummary,
} from '@langplayer/shared';

const initialSyncState: StudySyncState = { ready: false, pending: 0, error: false, changedAt: 0 };
const getServerSyncState = () => initialSyncState;

/** Date changes update local chart slicing; they do not poll elapsed time.
 * On long-lived views tick at the local midnight, on return from sleep/focus
 * re-evaluate the reporting timezone. */
function useReportingClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    function refresh() {
      clearTimeout(timeout);
      setNow(new Date());
      const next = new Date();
      next.setHours(24, 0, 0, 1000);
      timeout = setTimeout(refresh, Math.max(1000, next.getTime() - Date.now()));
    }
    refresh();
    window.addEventListener('focus', refresh);
    return () => { clearTimeout(timeout); window.removeEventListener('focus', refresh); };
  }, []);
  return now;
}

/** Signed-in owner/L2 scoped server summary, using the private dashboard
 * preview cache and its existing logout lease invalidation. The cache is not
 * a time source. No optimistic addition of unacknowledged durations. */
export function useStudySummary(l2: string, refreshToken = 0) {
  const { data: session, status } = useSession();
  const owner = status === 'authenticated' ? session?.user?.id ?? null : null;
  const sync = useSyncExternalStore(subscribeStudyTimeSync, getStudyTimeSyncState, getServerSyncState);
  const now = useReportingClock();
  const calendar = studyWeekRange(now);
  const path = studySummaryQuery(l2, now);
  const load = useCallback(async (signal: AbortSignal): Promise<StudySummary[]> => {
    if (!owner) throw new Error('study_summary_owner_missing');
    const response = await authenticatedFetch(`${PYTHON_API_URL}${path}`, { signal, cache: 'no-store' }, owner);
    if (!response.ok) throw new Error('study_summary_unavailable');
    const summary = parseStudySummary(await response.json(), l2);
    if (!summary) throw new Error('study_summary_invalid');
    await acceptStudyResetMetadata(owner,summary);
    return [summary];
  }, [owner, path, l2]);
  const feed = useDashboardRemoteFeed<StudySummary>({
    widget: 'study-time', feed: sync.lastResetMs ? 'study-summary-v2:'+sync.lastResetMs : 'study-summary-v2', load, limit: 1,
    enabled: !!owner, refreshToken: refreshToken + sync.changedAt,
  });
  const candidate = owner ? parseStudySummary(feed.items[0], l2) : null;
  // A reset anywhere in the account can reattribute overlapping time for any L2.
  const summary = candidate && (candidate.lastResetMs??0)>=(sync.lastResetMs??0) ? candidate : null;
  const metrics = studyTimeMetrics(summary, calendar);
  return {
    signedIn: !!owner,
    owner,
    loading: status === 'loading' || (!!owner && feed.loading && !summary),
    summary,
    metrics,
    calendar,
    sync,
    cached: !!summary && (feed.savedCue || !metrics.comparable || summary.range.to !== calendar.to),
    unavailable: !!owner && !summary && !feed.loading,
    offline: !feed.online,
    retry: feed.retry,
  };
}
