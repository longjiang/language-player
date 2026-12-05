/**
 * Mobile side of the Vocabulary Level Test (SPEC-127 Phase 4).
 *
 * Same rules as web, different storage: AsyncStorage instead of localStorage,
 * and an async storage adapter hydrated before the choice manager is created.
 * The estimator, the prompt and the validator are shared; nothing about the
 * test itself is duplicated here.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { LevelTestChoiceManager } from '@langplayer/utils';
import type {
  LevelTestChoice,
  LevelTestRunSnapshot,
  StoredLevelTestResult,
} from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log, logwarn } from '@/lib/logger';

export const LEVEL_TEST_RETAKE_DAYS = 7;
export const LEVEL_TEST_EXPOSURE_DAYS = 180;
const EXPOSURE_LIMIT = 2000;
const HISTORY_LIMIT = 20;
const EXCLUDE_LIMIT = 400;

const RUN_KEY = (l2: string) => `zthLevelTest:${l2}:run`;
const HISTORY_KEY = (l2: string) => `zthLevelTest:${l2}:history`;
const EXPOSURE_KEY = (l2: string) => `zthLevelTestExposure:${l2}`;
const CHOICES_KEY = 'zthLevelTestChoices';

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

export async function loadLevelTestRun(l2: string): Promise<LevelTestRunSnapshot | null> {
  const run = await readJson<LevelTestRunSnapshot | null>(RUN_KEY(l2), null);
  return run && run.l2 === l2 && Array.isArray(run.queue) ? run : null;
}

export async function saveLevelTestRun(run: LevelTestRunSnapshot): Promise<void> {
  await writeJson(RUN_KEY(run.l2), run);
}

export async function clearLevelTestRun(l2: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(RUN_KEY(l2));
  } catch {
    // Nothing to do: the run is already gone or storage is unavailable.
  }
}

export async function loadLevelTestHistory(l2: string): Promise<StoredLevelTestResult[]> {
  return readJson<StoredLevelTestResult[]>(HISTORY_KEY(l2), []);
}

export async function latestLevelTestResult(l2: string): Promise<StoredLevelTestResult | null> {
  const history = await loadLevelTestHistory(l2);
  return history[0] ?? null;
}

export async function saveLevelTestResult(
  l2: string,
  result: StoredLevelTestResult,
): Promise<void> {
  const history = [result, ...(await loadLevelTestHistory(l2))].slice(0, HISTORY_LIMIT);
  await writeJson(HISTORY_KEY(l2), history);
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

/** Whole days until a retake is allowed; 0 when it is allowed now. */
export async function levelTestDaysUntilRetake(l2: string): Promise<number> {
  const latest = await latestLevelTestResult(l2);
  if (!latest) return 0;
  const completed = Date.parse(latest.completedAt);
  if (!Number.isFinite(completed)) return 0;
  const at = completed + LEVEL_TEST_RETAKE_DAYS * 24 * 60 * 60 * 1000;
  const remaining = at - Date.now();
  return remaining <= 0 ? 0 : Math.ceil(remaining / (24 * 60 * 60 * 1000));
}

/** How many heads to send as `exclude` (the endpoint caps at 400). */
export async function levelTestExcludeHeads(l2: string): Promise<string[]> {
  return (await loadLevelTestExposure(l2)).map((entry) => entry.head).slice(0, EXCLUDE_LIMIT);
}

// ── Choice generation ─────────────────────────────────────────────────────

type ChoiceCache = Record<string, { choices: LevelTestChoice[]; correctChoiceId: string }>;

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
        async (prompt, options) => {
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
        },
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
