/**
 * Vocabulary Level Test — shared data shapes (SPEC-127).
 *
 * A 24-item adaptive vocabulary test: one headword per item, four definitions
 * in the learner's L1, three of them LLM-generated confounds. Only "choose"
 * items exist (SPEC-127 D3); every answer is measured.
 *
 * The network shapes and the client-side result shapes live here, in one
 * platform-agnostic module, so web and mobile cannot drift. The estimator
 * itself is in `@langplayer/utils` (`level-test.ts`) and is pure.
 */

import { supportsWordList } from './word-list';

/** One rung of the count ladder: a band, its headwords, and the cumulative count. */
export interface LevelTestBandCount {
  /** Scale-specific band value: "1"–"6"/"7-9" for HSK, "Pre-A1"–"C2" for CEFR. */
  value: string;
  /** Universal 1–7 level. */
  numeric: number;
  /** Headwords in this band. */
  count: number;
  /** Headwords in this band and every easier one — the count's denominator (D5). */
  cumulative: number;
}

/** The parts of a dictionary entry an item needs. */
export interface LevelTestEntrySummary {
  definitions?: string[];
  pronunciation?: string;
  dictionary?: { id?: string; name?: string };
}

/** One served row: what the endpoint returns before the client builds options. */
export interface LevelTestServedItem {
  head: string;
  /** Universal 1–7 level (the endpoint's `numeric`). */
  numeric: number;
  pos?: string;
  pronunciation?: string;
  entryId?: string | null;
  dictId?: string | null;
  entry?: LevelTestEntrySummary | null;
}

/** One item: the headword, its band, and (once generated) its four options. */
export interface LevelTestItem {
  /** `${band}:${head}` — stable across a run so a resumed run can dedupe. */
  id: string;
  head: string;
  /** Universal 1–7 level the headword belongs to. */
  band: number;
  pos?: string;
  pronunciation?: string;
  /** The dictionary entry the key came from, for the diagnostic panel. */
  entryId?: string;
  dictId?: string;
  /** Four options, already shuffled. The app owns `correctChoiceId`. */
  choices?: LevelTestChoice[];
  correctChoiceId?: string;
  /** Where the key came from. English L1 uses the entry's own definition (D6). */
  keySource?: 'entry' | 'model';
  /** The entry the item was built from (kept so a resumed run can regenerate). */
  entry?: LevelTestEntrySummary | null;
}

export interface LevelTestChoice {
  id: string;
  text: string;
}

/** One answered item. `correct` is what the estimator consumes. */
export interface LevelTestResponse {
  itemId: string;
  head: string;
  band: number;
  correct: boolean;
  choiceId: string;
  elapsedMs: number;
  answeredAt: string;
}

/**
 * The word-count estimate (D5).
 *
 * The count is over a fixed doubling rung of the ladder, never a total
 * vocabulary size: the unbounded total cannot carry a usable interval at 24
 * items. `coverage` is internal (it picks the rung) and is never rendered as a
 * number.
 */
export interface LevelTestSizeEstimate {
  /** Cumulative headwords at the chosen rung. */
  benchmark: number;
  /** Point estimate of words recognized among that rung. */
  known: number;
  /** 5th percentile of `known`. */
  low: number;
  /** 95th percentile of `known`. */
  high: number;
  /** `known / benchmark`, 0..1 — internal only. */
  coverage: number;
  /** Which noun the denominator takes: "most common" vs "syllabus" (D11). */
  denominator: 'frequency' | 'syllabus';
}

/** Per-band outcome, for the result strip. `p` is the model's knowing probability. */
export interface LevelTestBandOutcome {
  numeric: number;
  items: number;
  correct: number;
  p: number;
}

/** A completed run. Stored per device (`zthLevelTest:<l2>:history`); no PII. */
export interface LevelTestResult {
  engine: 'level-test-2pl-v1';
  l2: string;
  /** Data scale: 'cefr' | 'hsk_2025' | 'hsk_2010'. */
  scale: string;
  /** Ladder/serving version for a banded language (e.g. 'cov-2026-12'). */
  scaleVersion?: string;
  theta: number;
  /** Posterior SD. */
  se: number;
  /** 1–7. */
  level: number;
  levelLow: number;
  levelHigh: number;
  size?: LevelTestSizeEstimate;
  bands: LevelTestBandOutcome[];
  /** 24 unless the run ended early on pool exhaustion or a quit. */
  answered: number;
  startedAt: string;
  completedAt: string;
  durationMs: number;
}

/** A run in progress, as both clients persist it (device-local, D8). */
export interface LevelTestRunSnapshot {
  id: string;
  l2: string;
  scale: string;
  scaleVersion?: string;
  ladder: LevelTestBandCount[];
  /** Structurally `LevelTestState` from `@langplayer/utils`. */
  state: { startBand: number; responses: LevelTestResponse[] };
  /** Items already fetched and not yet answered. */
  queue: LevelTestItem[];
  startedAt: string;
}

/** A stored result plus the band labels history needs without the endpoint. */
export interface StoredLevelTestResult extends LevelTestResult {
  ladder: Pick<LevelTestBandCount, 'value' | 'numeric'>[];
}

/** `GET /dictionary/level-test/items` payload. */
export interface LevelTestItemsResponse {
  available: boolean;
  l2: string;
  scale: string;
  scaleVersion?: string;
  bands: LevelTestBandCount[];
  items: LevelTestServedItem[];
}

/** An L2 has a Level Test exactly when it has a Word List — the same index. */
export function supportsLevelTest(l2: string): boolean {
  return supportsWordList(l2);
}

/** The scale the item endpoint should serve for an L2 and an optional choice. */
export function levelTestScale(l2: string, requested?: string | null): string {
  const base = (l2.split('-')[0] ?? '').toLowerCase();
  if (base === 'zh' || base === 'lzh') {
    return requested === 'hsk_2010' ? 'hsk_2010' : 'hsk_2025';
  }
  return 'cefr';
}

/**
 * Query string for one item-page request.
 *
 * `bands` is a comma-separated numeric list (the client asks for the bands it
 * wants next, not a level label), `exclude` a comma-separated list of heads
 * already tested on this device. `seed` makes the server's sample stable for a
 * retry of the same request while still differing between two runs.
 */
export function levelTestItemsQuery(params: {
  l2: string;
  scale: string;
  l1: string;
  bands: number[];
  perBand: number;
  exclude?: string[];
  seed: string;
}): string {
  const query = new URLSearchParams({
    l2: params.l2,
    scale: params.scale,
    l1: params.l1,
    bands: params.bands.join(','),
    perBand: String(params.perBand),
    seed: params.seed,
  });
  if (params.exclude && params.exclude.length > 0) {
    query.set('exclude', params.exclude.join(','));
  }
  return query.toString();
}
