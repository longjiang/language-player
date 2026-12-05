/**
 * Web side of the Vocabulary Level Test (SPEC-127 Phase 3).
 *
 * Storage (all device-local, D8), the retake cooldown (D9), the item-block
 * fetch, and the choice-generator singleton wired to `/chatgpt`.
 *
 * Nothing here computes the outcome: the estimator is
 * `@langplayer/utils/level-test` and the hook is the only caller.
 */

import { LevelTestChoiceManager, type LevelTestState } from '@langplayer/utils';
import type {
  LevelTestBandCount,
  LevelTestChoice,
  LevelTestItem,
  LevelTestItemsResponse,
  LevelTestResult,
} from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log, logwarn } from '@/lib/logger';

// ── Constants ─────────────────────────────────────────────────────────────

export const LEVEL_TEST_RETAKE_DAYS = 7;
export const LEVEL_TEST_EXPOSURE_DAYS = 180;
const EXPOSURE_LIMIT = 2000;
const HISTORY_LIMIT = 20;
const EXCLUDE_LIMIT = 400;

const RUN_KEY = (l2: string) => `zthLevelTest:${l2}:run`;
const HISTORY_KEY = (l2: string) => `zthLevelTest:${l2}:history`;
const EXPOSURE_KEY = (l2: string) => `zthLevelTestExposure:${l2}`;
const CHOICES_KEY = 'zthLevelTestChoices';

// ── Types ─────────────────────────────────────────────────────────────────

/** A run in progress. Answers live in `state` so the estimator can replay them. */
export interface PersistedLevelTestRun {
  id: string;
  l2: string;
  scale: string;
  scaleVersion?: string;
  ladder: LevelTestBandCount[];
  state: LevelTestState;
  /** Items already fetched and not yet answered. */
  queue: LevelTestItem[];
  startedAt: string;
}

/** A stored result plus the little the history screen needs. */
export interface StoredLevelTestResult extends LevelTestResult {
  /** Band labels as served, so history renders without the endpoint. */
  ladder: Pick<LevelTestBandCount, 'value' | 'numeric'>[];
}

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

export function loadLevelTestRun(l2: string): PersistedLevelTestRun | null {
  const run = readJson<PersistedLevelTestRun | null>(RUN_KEY(l2), null);
  return run && run.l2 === l2 && Array.isArray(run.queue) ? run : null;
}

export function saveLevelTestRun(run: PersistedLevelTestRun): void {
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

// ── Retake cooldown (D9) ──────────────────────────────────────────────────

export function levelTestRetakeAvailableAt(l2: string): Date | null {
  const latest = latestLevelTestResult(l2);
  if (!latest) return null;
  const completed = Date.parse(latest.completedAt);
  if (!Number.isFinite(completed)) return null;
  return new Date(completed + LEVEL_TEST_RETAKE_DAYS * 24 * 60 * 60 * 1000);
}

/** Whole days until a retake is allowed; 0 when it is allowed now. */
export function levelTestDaysUntilRetake(l2: string): number {
  const at = levelTestRetakeAvailableAt(l2);
  if (!at) return 0;
  const ms = at.getTime() - Date.now();
  return ms <= 0 ? 0 : Math.ceil(ms / (24 * 60 * 60 * 1000));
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
        const response = await fetch(`${PYTHON_API_URL}/chatgpt`, {
          method: 'POST',
          cache: options.cache ? 'default' : 'no-store',
          headers: {
            'Content-Type': 'application/json',
            ...(options.cache ? {} : { 'Cache-Control': 'no-cache', Pragma: 'no-cache' }),
          },
          body: JSON.stringify({ prompt, cache: options.cache, max_tokens: options.maxTokens }),
        });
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

// ── Definition trimming ───────────────────────────────────────────────────

/**
 * The entry's first definition, cut to one clause.
 *
 * A dictionary definition is often a list of senses ("to be; to have"), which
 * would make the key the longest option and trip the length guard for a reason
 * that is not the model's fault.
 */
export function trimLevelTestDefinition(raw: string | undefined): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const firstClause = text.split(/[;|]/)[0] ?? text;
  const withoutGloss = firstClause.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (withoutGloss.length <= 110) return withoutGloss;
  const cut = withoutGloss.slice(0, 110);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 60 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

/** The definition the item is built from, or '' when the entry has none. */
export function levelTestSourceDefinition(item: LevelTestItem): string {
  const definitions = (item as LevelTestItem & { entry?: { definitions?: string[] } }).entry
    ?.definitions;
  const first = Array.isArray(definitions) ? definitions[0] : '';
  return trimLevelTestDefinition(first);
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
