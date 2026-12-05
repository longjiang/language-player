/**
 * Web side of the Vocabulary Level Test (SPEC-127 Phase 3).
 *
 * Storage (all device-local, D8), the item-block
 * fetch, and the choice-generator singleton wired to `/chatgpt`.
 *
 * Nothing here computes the outcome: the estimator is
 * `@langplayer/utils/level-test` and the hook is the only caller.
 */

import {
  LevelTestChoiceManager,
  levelTestSourceDefinition,
  type LevelTestState,
} from '@langplayer/utils';
import type {
  LevelTestChoice,
  LevelTestItemsResponse,
  LevelTestRunSnapshot,
  StoredLevelTestResult,
} from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log, logwarn } from '@/lib/logger';

// ── Constants ─────────────────────────────────────────────────────────────

export const LEVEL_TEST_EXPOSURE_DAYS = 180;
const EXPOSURE_LIMIT = 2000;
const HISTORY_LIMIT = 20;
const EXCLUDE_LIMIT = 400;

const RUN_KEY = (l2: string) => `zthLevelTest:${l2}:run`;
const HISTORY_KEY = (l2: string) => `zthLevelTest:${l2}:history`;
const EXPOSURE_KEY = (l2: string) => `zthLevelTestExposure:${l2}`;
const CHOICES_KEY = 'zthLevelTestChoices';

// ── Types ─────────────────────────────────────────────────────────────────

// ── Storage ───────────────────────────────────────────────────────────────

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    logwarn('[LP Web] level-test storage write failed', { key });
  }
}

export function createLevelTestRunId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export type { StoredLevelTestResult };

export function loadLevelTestRun(l2: string): LevelTestRunSnapshot | null {
  const run = readJson<LevelTestRunSnapshot | null>(RUN_KEY(l2), null);
  return run && run.l2 === l2 && Array.isArray(run.queue) ? run : null;
}

export function saveLevelTestRun(run: LevelTestRunSnapshot): void {
  writeJson(RUN_KEY(run.l2), run);
}

export function clearLevelTestRun(l2: string): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(RUN_KEY(l2));
}

export function loadLevelTestHistory(l2: string): StoredLevelTestResult[] {
  return readJson<StoredLevelTestResult[]>(HISTORY_KEY(l2), []);
}

export function latestLevelTestResult(l2: string): StoredLevelTestResult | null {
  return loadLevelTestHistory(l2)[0] ?? null;
}

export function saveLevelTestResult(l2: string, result: StoredLevelTestResult): void {
  const history = [result, ...loadLevelTestHistory(l2)].slice(0, HISTORY_LIMIT);
  writeJson(HISTORY_KEY(l2), history);
}

// ── Exposure (item hygiene) ───────────────────────────────────────────────

interface ExposureEntry {
  head: string;
  testedAt: number;
}

export function loadLevelTestExposure(l2: string): ExposureEntry[] {
  const entries = readJson<ExposureEntry[]>(EXPOSURE_KEY(l2), []);
  const cutoff = Date.now() - LEVEL_TEST_EXPOSURE_DAYS * 24 * 60 * 60 * 1000;
  return entries.filter((entry) => entry.testedAt >= cutoff).slice(0, EXPOSURE_LIMIT);
}

export function recordLevelTestExposure(l2: string, heads: string[]): void {
  const now = Date.now();
  const byHead = new Map(loadLevelTestExposure(l2).map((entry) => [entry.head, entry]));
  for (const head of heads) byHead.set(head, { head, testedAt: now });
  writeJson(EXPOSURE_KEY(l2), [...byHead.values()].slice(0, EXPOSURE_LIMIT));
}

// ── Return after applying (onboarding / switch prompt) ───────────────────

const RETURN_KEY = 'zthLevelTest:returnTo';
const RETURN_TTL_MS = 30 * 60 * 1000;

/**
 * Remember where a learner was before they took the test.
 *
 * The level step is the only surface that offers the test *as a step in
 * something else* (onboarding, or the prompt after switching), so finishing it
 * has to come back. A session key rather than a query param: the route is
 * static and a `?next=` would make it dynamic (SPEC-128 D7).
 */
export function setLevelTestReturnTo(path: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(RETURN_KEY, JSON.stringify({ path, at: Date.now() }));
  } catch {
    // Session storage unavailable (private mode): the learner simply stays on
    // the result screen, which is the pre-existing behaviour.
  }
}

/** Read and clear the target; undefined when absent or stale. */
export function takeLevelTestReturnTo(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = window.sessionStorage.getItem(RETURN_KEY);
    window.sessionStorage.removeItem(RETURN_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { path?: string; at?: number };
    if (!parsed?.path) return undefined;
    if (typeof parsed.at === 'number' && Date.now() - parsed.at > RETURN_TTL_MS) return undefined;
    return parsed.path;
  } catch {
    return undefined;
  }
}

// ── Choice generation ─────────────────────────────────────────────────────

const choiceStorage = {
  load() {
    return readJson<Record<string, { choices: LevelTestChoice[]; correctChoiceId: string }>>(
      CHOICES_KEY,
      {},
    );
  },
  save(entries: Record<string, { choices: LevelTestChoice[]; correctChoiceId: string }>) {
    writeJson(CHOICES_KEY, entries);
  },
};

let manager: LevelTestChoiceManager | null = null;

/** Lazy singleton — call from effects/handlers, never during render. */
export function getLevelTestChoiceManager(): LevelTestChoiceManager {
  if (!manager) {
    manager = new LevelTestChoiceManager(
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
      choiceStorage,
      { onLog: (event, data) => log(`[LP Web] level-test ${event}`, data) },
    );
  }
  return manager;
}

// ── Item fetch ────────────────────────────────────────────────────────────

export async function fetchLevelTestItems(args: {
  l2: string;
  scale: string;
  l1: string;
  bands: number[];
  perBand: number;
  exclude: string[];
  seed: string;
  fetchItems: (params: {
    l2: string;
    scale: string;
    l1: string;
    bands: number[];
    perBand: number;
    exclude?: string[];
    seed: string;
  }) => Promise<LevelTestItemsResponse>;
}): Promise<LevelTestItemsResponse> {
  return args.fetchItems({
    l2: args.l2,
    scale: args.scale,
    l1: args.l1,
    bands: args.bands,
    perBand: args.perBand,
    exclude: args.exclude.slice(0, EXCLUDE_LIMIT),
    seed: args.seed,
  });
}
