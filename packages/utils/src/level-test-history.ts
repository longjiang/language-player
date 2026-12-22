import type { StoredLevelTestResult } from '@langplayer/shared';
import { md5 } from './md5';

/** Legacy records have no run ID; their canonical fixed-order fields provide
 * the same identity on web and mobile, regardless of object key order. */
export function withLevelTestAttemptId(result: StoredLevelTestResult): StoredLevelTestResult {
  if (result.attemptId) return result;
  const review = (result.responses ?? []).map(r => [r.head, r.band, r.correct, r.chosen ?? null, r.answer]);
  const identity = JSON.stringify([result.l2, result.startedAt, result.completedAt, result.level, result.answered, review]);
  return { ...result, attemptId: 'legacy-' + md5(identity) };
}

/** First copy wins on a duplicate; list remote first to keep server immutable. */
export function mergeLevelTestHistory(l2: string, ...sources: StoredLevelTestResult[][]): StoredLevelTestResult[] {
  const attempts = new Map<string, StoredLevelTestResult>();
  for (const source of sources) {
    if (!Array.isArray(source)) continue;
    for (const result of source) {
      if (!result || result.l2 !== l2 || !Number.isFinite(Date.parse(result.completedAt))) continue;
      const identified = withLevelTestAttemptId(result);
      if (!attempts.has(identified.attemptId!)) attempts.set(identified.attemptId!, identified);
    }
  }
  return [...attempts.values()].sort((a, b) =>
    Date.parse(b.completedAt) - Date.parse(a.completedAt) || b.attemptId!.localeCompare(a.attemptId!)).slice(0, 20);
}
export function levelTestHistoryKey(l2: string, userId?: string): string {
  return userId ? `zthLevelTest:${l2}:account:${encodeURIComponent(userId)}:history` : `zthLevelTest:${l2}:history`;
}
