/**
 * Mobile side of the Vocabulary Level Test (SPEC-127 Phase 4).
 *
 * Same rules as web, different storage: AsyncStorage instead of localStorage,
 * and an async storage adapter hydrated before the choice manager is created.
 * The estimator, the prompt and the validator are shared; nothing about the
 * test itself is duplicated here.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { getConnectivity } from './connectivity';
import { isOfflineModeEnabled } from './offline-mode';
import { LevelTestChoiceManager, LevelTestCognateScreenManager, type LevelTestCognatePair, type LevelTestChoiceTransport, mergeLevelTestHistory, levelTestHistoryKey } from '@langplayer/utils';
import type {
  LevelTestChoice,
  LevelTestItem,
  LevelTestRunSnapshot,
  StoredLevelTestResult,
} from '@langplayer/shared';
import { syncLevelTestHistory } from '@langplayer/api-client';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log, logwarn } from '@/lib/logger';

export const LEVEL_TEST_EXPOSURE_DAYS = 180;
const EXPOSURE_LIMIT = 2000;
const EXCLUDE_LIMIT = 400;

const RUN_KEY = (l2: string, userId?: string) => userId ? `zthLevelTest:${l2}:account:${encodeURIComponent(userId)}:run` : `zthLevelTest:${l2}:run`;
const CLAIM_KEY = (l2: string) => `zthLevelTest:${l2}:legacyClaim`;
const GUEST_KEY = (l2: string) => `zthLevelTest:${l2}:guestHistory`;
const EXPOSURE_KEY = (l2: string) => `zthLevelTestExposure:${l2}`;
const CHOICES_KEY = 'zthLevelTestChoices';
const COGNATE_KEY = 'zthLevelTestCognates';
const RETURN_KEY = 'zthLevelTest:returnTo';
const RETURN_TTL_MS = 30 * 60 * 1000;

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

async function writeJson(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    logwarn('[LP Mobile] level-test storage write failed', { key });
  }
}

export function createLevelTestRunId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function loadLevelTestRun(l2: string, userId?: string): Promise<LevelTestRunSnapshot | null> {
  const run = await readJson<LevelTestRunSnapshot | null>(RUN_KEY(l2, userId), null);
  return run && run.l2 === l2 && Array.isArray(run.queue) ? run : null;
}

export async function saveLevelTestRun(run: LevelTestRunSnapshot, userId?: string): Promise<void> {
  await writeJson(RUN_KEY(run.l2, userId), run);
}

export async function clearLevelTestRun(l2: string, userId?: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(RUN_KEY(l2, userId));
  } catch {
    // Nothing to do: the run is already gone or storage is unavailable.
  }
}

/** Explicitly adopt a legacy unowned in-progress test, never another account's. */
export async function claimDeviceLevelTestRun(l2: string, userId: string): Promise<LevelTestRunSnapshot | null> {
  if (await loadLevelTestRun(l2, userId)) return null;
  const legacy = await loadLevelTestRun(l2);
  if (!legacy) return null;
  await saveLevelTestRun(legacy, userId);
  const saved = await loadLevelTestRun(l2, userId);
  if (!saved || saved.id !== legacy.id) return null;
  await clearLevelTestRun(l2);
  return saved;
}

async function historyKey(l2: string, userId?: string): Promise<string> {
  return !userId && await readJson<string | null>(CLAIM_KEY(l2), null) ? GUEST_KEY(l2) : levelTestHistoryKey(l2, userId);
}
export async function loadLevelTestHistory(l2: string, userId?: string): Promise<StoredLevelTestResult[]> {
  return mergeLevelTestHistory(l2, await readJson<StoredLevelTestResult[]>(await historyKey(l2, userId), []));
}
export async function latestLevelTestResult(l2: string, userId?: string): Promise<StoredLevelTestResult | null> {
  return (await loadLevelTestHistory(l2, userId))[0] ?? null;
}
let historyWrites = Promise.resolve();
function writeHistory<T>(fn: () => Promise<T>): Promise<T> {
  const result = historyWrites.then(fn);
  historyWrites = result.then(() => {}, () => {});
  return result;
}
export async function saveLevelTestResult(l2: string, result: StoredLevelTestResult, userId?: string): Promise<void> {
  await writeHistory(async () => {
    const history = mergeLevelTestHistory(l2, [result], await loadLevelTestHistory(l2, userId));
    await writeJson(await historyKey(l2, userId), history);
  });
  if (userId) void refreshLevelTestHistory(l2, userId);
}
export async function canImportLevelTestHistory(l2: string): Promise<boolean> {
  return !await readJson<string | null>(CLAIM_KEY(l2), null) && (await readJson<StoredLevelTestResult[]>(levelTestHistoryKey(l2), [])).length > 0;
}
export async function importLevelTestHistory(l2: string, userId: string): Promise<StoredLevelTestResult[]> {
  await writeHistory(async () => {
    if (await canImportLevelTestHistory(l2)) {
      const legacy = await loadLevelTestHistory(l2);
      const merged = mergeLevelTestHistory(l2, await loadLevelTestHistory(l2, userId), legacy);
      await writeJson(await historyKey(l2, userId), merged);
      if ((await loadLevelTestHistory(l2, userId)).length === merged.length) await writeJson(CLAIM_KEY(l2), userId);
    }
  });
  return refreshLevelTestHistory(l2, userId);
}
export async function refreshLevelTestHistory(l2: string, userId?: string): Promise<StoredLevelTestResult[]> {
  const cached = await loadLevelTestHistory(l2, userId);
  if (!userId || isOfflineModeEnabled() || getConnectivity() === "offline") return cached;
  try {
    const remote = await syncLevelTestHistory(userId, l2, cached);
    if (remote.accountId !== userId) throw new Error('history account mismatch');
    return await writeHistory(async () => {
      const merged = mergeLevelTestHistory(l2, remote.results, await loadLevelTestHistory(l2, userId));
      await writeJson(await historyKey(l2, userId), merged);
      return merged;
    });
  } catch { return loadLevelTestHistory(l2, userId); }
}

interface ExposureEntry {
  head: string;
  testedAt: number;
}

export async function loadLevelTestExposure(l2: string): Promise<ExposureEntry[]> {
  const entries = await readJson<ExposureEntry[]>(EXPOSURE_KEY(l2), []);
  const cutoff = Date.now() - LEVEL_TEST_EXPOSURE_DAYS * 24 * 60 * 60 * 1000;
  return entries.filter((entry) => entry.testedAt >= cutoff).slice(0, EXPOSURE_LIMIT);
}

export async function recordLevelTestExposure(l2: string, heads: string[]): Promise<void> {
  const now = Date.now();
  const byHead = new Map((await loadLevelTestExposure(l2)).map((entry) => [entry.head, entry]));
  for (const head of heads) byHead.set(head, { head, testedAt: now });
  await writeJson(EXPOSURE_KEY(l2), [...byHead.values()].slice(0, EXPOSURE_LIMIT));
}

/** How many heads to send as `exclude` (the endpoint caps at 400). */
export async function levelTestExcludeHeads(l2: string): Promise<string[]> {
  return (await loadLevelTestExposure(l2)).map((entry) => entry.head).slice(0, EXCLUDE_LIMIT);
}

// ── Choice generation ─────────────────────────────────────────────────────

type ChoiceCache = Record<string, { choices: LevelTestChoice[]; correctChoiceId: string }>;


const levelTestModelTransport: LevelTestChoiceTransport = async (prompt, options) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  let response: Response;
  try {
    response = await fetch(`${PYTHON_API_URL}/chatgpt`, {
      method: 'POST',
      cache: options.cache ? 'default' : 'no-store',
      headers: {
        'Content-Type': 'application/json',
        ...(options.cache ? {} : { 'Cache-Control': 'no-cache', Pragma: 'no-cache' }),
      },
      body: JSON.stringify({ prompt, cache: options.cache, max_tokens: options.maxTokens }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const payload = await response.json();
  return String(payload?.response ?? '');
};

let cognateManagerPromise: Promise<LevelTestCognateScreenManager> | null = null;
export async function screenLevelTestCandidates(pair: LevelTestCognatePair, items: LevelTestItem[]) {
  if (!cognateManagerPromise) {
    cognateManagerPromise = (async () => {
      const entries = await readJson<Record<string, boolean>>(COGNATE_KEY, {});
      return new LevelTestCognateScreenManager(levelTestModelTransport, {
        load: () => entries, save: next => writeJson(COGNATE_KEY, next),
      });
    })();
  }
  return (await cognateManagerPromise).screen(pair, items);
}

let managerPromise: Promise<LevelTestChoiceManager> | null = null;

/**
 * The manager's cache is synchronous, so hydrate it once from AsyncStorage and
 * write behind it asynchronously. A run only ever needs the in-memory copy.
 */
export function getLevelTestChoiceManager(): Promise<LevelTestChoiceManager> {
  if (!managerPromise) {
    managerPromise = (async () => {
      const entries = await readJson<ChoiceCache>(CHOICES_KEY, {});
      return new LevelTestChoiceManager(
        levelTestModelTransport,
        {
          load: () => entries,
          save: (next) => {
            void writeJson(CHOICES_KEY, next);
          },
        },
        { onLog: (event, data) => log(`[LP Mobile] level-test ${event}`, data) },
      );
    })();
  }
  return managerPromise;
}

/**
 * Remember where a learner was before taking the test (onboarding or the
 * level step after switching), so applying the level can finish that step.
 * One-shot: reading clears it, and a stale entry is ignored.
 */
export async function setLevelTestReturnTo(path: string): Promise<void> {
  try {
    await AsyncStorage.setItem(RETURN_KEY, JSON.stringify({ path, at: Date.now() }));
  } catch {
    // Storage unavailable: the learner stays on the result screen, as before.
  }
}

export async function takeLevelTestReturnTo(): Promise<string | undefined> {
  try {
    const raw = await AsyncStorage.getItem(RETURN_KEY);
    await AsyncStorage.removeItem(RETURN_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { path?: string; at?: number };
    if (!parsed?.path) return undefined;
    if (typeof parsed.at === 'number' && Date.now() - parsed.at > RETURN_TTL_MS) return undefined;
    return parsed.path;
  } catch {
    return undefined;
  }
}
