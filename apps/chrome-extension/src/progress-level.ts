/**
 * Learner proficiency level from the account (SPEC-135 EXT-20).
 *
 * The transcript/page "Hard words only" gate used a level written only by the
 * extension's Account modal, so a learner whose level was set on web still saw
 * every word as "hard". This reads the same SPEC-039 progress row the web app
 * hydrates from (`GET /progress` → `{ progress: { [l2]: { level } } }`).
 *
 * Best-effort: no session, offline, or an older payload simply returns
 * `undefined` and the caller keeps its local value.
 */

import { authorizedFetch } from './auth';
import { API_BASE } from './api-config';
import { log } from './i18n';

function parseLevel(raw: unknown): number | undefined {
  if (typeof raw === 'number' && raw >= 1 && raw <= 7) return raw;
  if (typeof raw === 'string') {
    const value = Number(raw);
    if (value >= 1 && value <= 7) return value;
  }
  return undefined;
}

export async function fetchProgressLevel(l2Code: string): Promise<number | undefined> {
  try {
    const res = await authorizedFetch(`${API_BASE}/progress`);
    if (!res || !res.ok) return undefined;
    const data = await res.json();
    const progress = (data?.progress ?? {}) as Record<string, { level?: unknown } | undefined>;
    const base = (l2Code.split('-')[0] ?? l2Code).toLowerCase();
    const level = parseLevel(progress[l2Code]?.level) ?? parseLevel(progress[base]?.level);
    if (level) log('[LP Extension] progress level from account', { l2: l2Code, level });
    return level;
  } catch {
    return undefined;
  }
}
