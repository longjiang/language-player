import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useIsFocused } from 'expo-router';
import { AppState } from 'react-native';
import { useAuth, readTranslationSession, refreshAccessToken } from '@/contexts/AuthContext';
import { useDashboardPreview } from '@/components/dashboard/use-dashboard-preview';
import { PYTHON_API_URL } from '@/lib/api-url';
import { getStudyTimeSyncState, subscribeStudyTimeSync, acceptStudyResetMetadata } from '@/lib/study-time';
import {
  parseStudySummary, studyTimeMetrics, studySummaryQuery, studyWeekRange,
  type StudySummary, type StudySyncState,
} from '@langplayer/shared';

const initialSyncState: StudySyncState = { ready: false, pending: 0, error: false, changedAt: 0 };
const serverSync = () => initialSyncState;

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
    const sub = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { clearTimeout(timeout); sub.remove(); };
  }, []);
  return now;
}

/** Match the authenticated support/report fetch's existing owner-serialized
 * session pattern; a delayed GET never renders another account's summary. */
async function fetchStudySummary(owner: string, path: string, l2: string, signal: AbortSignal): Promise<StudySummary> {
  const session = signal.aborted ? null : await readTranslationSession(owner);
  if (!session || signal.aborted) throw new Error('study_summary_owner_missing');
  const send = (token: string) => fetch(`${PYTHON_API_URL}${path}`, { signal, headers: { Authorization: `Bearer ${token}` } });
  let res = await send(session.token);
  if (res.status === 401 && !signal.aborted) {
    await refreshAccessToken(session.token, await res.clone().json().catch(() => null));
    const next = await readTranslationSession(owner, session.revision);
    if (next && next.token !== session.token && !signal.aborted) res = await send(next.token);
  }
  if (signal.aborted || !await readTranslationSession(owner, session.revision) || !res.ok) throw new Error('study_summary_unavailable');
  const summary = parseStudySummary(await res.json(), l2);
  if (!summary || signal.aborted || !await readTranslationSession(owner, session.revision)) throw new Error('study_summary_invalid');
  await acceptStudyResetMetadata(owner,summary);
  return summary;
}
const prepare = (items: StudySummary[]) => ({ items, previews: [] });

export function useStudySummary(l2: string, refreshToken = 0) {
  const { user, loading: authLoading } = useAuth();
  const focused = useIsFocused();
  const owner = !authLoading ? user?.id ?? null : null;
  const sync = useSyncExternalStore(subscribeStudyTimeSync, getStudyTimeSyncState, serverSync);
  const now = useReportingClock();
  const calendar = studyWeekRange(now);
  const path = studySummaryQuery(l2, now);
  const load = useCallback(async (signal: AbortSignal): Promise<StudySummary[]> => {
    if (!owner) throw new Error('study_summary_owner_missing');
    return [await fetchStudySummary(owner, path, l2, signal)];
  }, [owner, path, l2]);
  const feed = useDashboardPreview<StudySummary>({
    feed: sync.lastResetMs ? 'study-summary-v2:'+sync.lastResetMs : 'study-summary-v2', load, prepare, enabled: !!owner && focused, refreshToken: refreshToken + sync.changedAt,
  });
  const candidate = owner ? parseStudySummary(feed.items[0], l2) : null;
  // A reset anywhere in the account can reattribute overlapping time for any L2.
  const summary = candidate && (candidate.lastResetMs??0)>=(sync.lastResetMs??0) ? candidate : null;
  const metrics = studyTimeMetrics(summary, calendar);
  return {
    signedIn: !!owner,
    owner,
    loading: authLoading || (!!owner && feed.loading && !summary),
    summary, metrics, calendar, sync,
    cached: !!summary && (feed.saved || !metrics.comparable || summary.range.to !== calendar.to),
    unavailable: !!owner && !summary && !feed.loading,
    offline: feed.offline,
    retry: feed.retry,
  };
}
