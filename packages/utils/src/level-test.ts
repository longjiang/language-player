/**
 * Vocabulary Level Test engine (SPEC-127).
 *
 * A small Bayesian estimator, not an IRT package: 24 four-option items, one
 * headword each, band-seeded difficulty, EAP ability on a fixed grid.
 *
 * The one idea worth reading twice is the *marginal* item model. The app has no
 * calibrated item parameters, and frequency explains only ~22 % of item
 * difficulty (r² = .09 across 1 000-word bands). So a band is a prior on the
 * item's difficulty, not the item's difficulty: the response function is
 * integrated over `b_L + ε`, ε ~ N(0, 1). The reported interval is therefore
 * honest about the mapping it does not know, instead of pretending the band is
 * the item (SPEC-127 D2). Everything below follows from that.
 *
 * Pure: no storage, no network, no React. The web and mobile hooks own those.
 */

import type {
  LevelTestBandCount,
  LevelTestBandOutcome,
  LevelTestEntrySummary,
  LevelTestResponse,
  LevelTestSizeEstimate,
} from '@langplayer/shared';

// ── Model constants (SPEC-127 § Band selection, § Estimation) ─────────────

/** Items per run. Fixed length: the user asked for a predictable test (D1). */
export const LEVEL_TEST_ITEM_COUNT = 24;
/** Logits per level step on the ability scale. */
export const LEVEL_TEST_BAND_SPACING = 1.2;
/** Fixed item discrimination. */
export const LEVEL_TEST_DISCRIMINATION = 1.2;
/** 4-option guessing floor. */
export const LEVEL_TEST_GAME_FLOOR = 0.25;
/** Residual SD of an item's difficulty around its band (the mapping's error). */
export const LEVEL_TEST_BAND_NOISE_SD = 1;
/** Prior SD around the start band. */
export const LEVEL_TEST_PRIOR_SD = 1.5;
/** At most this many items from one band in a run. */
export const LEVEL_TEST_MAX_PER_BAND = 5;
/** The count's rung must be covered at least this well (D5). */
export const LEVEL_TEST_COVERAGE_THRESHOLD = 0.75;
/** Ability grid. */
const GRID_MIN = -5.5;
const GRID_MAX = 5.5;
const GRID_STEP = 0.05;
/** Item-difficulty noise quadrature, normal-weighted. */
const NOISE_MIN = -3.5;
const NOISE_MAX = 3.5;
const NOISE_STEP = 0.1;

export const LEVEL_TEST_ENGINE = 'level-test-2pl-v1' as const;

const GRID: number[] = (() => {
  const points: number[] = [];
  const steps = Math.round((GRID_MAX - GRID_MIN) / GRID_STEP);
  for (let i = 0; i <= steps; i += 1) points.push(GRID_MIN + i * GRID_STEP);
  return points;
})();

/** Normal-weighted quadrature nodes for ε (the band → difficulty noise). */
const NOISE: { eps: number; weight: number }[] = (() => {
  const nodes: { eps: number; weight: number }[] = [];
  const steps = Math.round((NOISE_MAX - NOISE_MIN) / NOISE_STEP);
  for (let i = 0; i <= steps; i += 1) {
    const eps = NOISE_MIN + i * NOISE_STEP;
    nodes.push({ eps, weight: Math.exp(-0.5 * eps * eps) });
  }
  const total = nodes.reduce((sum, node) => sum + node.weight, 0);
  return nodes.map((node) => ({ eps: node.eps, weight: node.weight / total }));
})();

function logistic(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

/** Difficulty of a band on the ability scale. Band 4 (B1) sits at 0. */
export function bandDifficulty(band: number): number {
  return (band - 4) * LEVEL_TEST_BAND_SPACING;
}

/** P(correct | θ, band) integrated over the band's difficulty noise. */
function correctProbabilityAt(theta: number, band: number): number {
  const centre = bandDifficulty(band);
  let probability = 0;
  for (const { eps, weight } of NOISE) {
    const x = LEVEL_TEST_DISCRIMINATION * (theta - (centre + LEVEL_TEST_BAND_NOISE_SD * eps));
    probability += weight * (LEVEL_TEST_GAME_FLOOR + (1 - LEVEL_TEST_GAME_FLOOR) * logistic(x));
  }
  return probability;
}

/** P(knows the word | θ, band) — un-guessed, the quantity the count uses. */
function knowingProbabilityAt(theta: number, band: number): number {
  return (correctProbabilityAt(theta, band) - LEVEL_TEST_GAME_FLOOR) / (1 - LEVEL_TEST_GAME_FLOOR);
}

/** Memoised `[gridIndex][band-1]` tables; rebuilt once per module. */
const TABLES = (() => {
  const correct: number[][] = [];
  const knowing: number[][] = [];
  for (const theta of GRID) {
    const rowC: number[] = [];
    const rowK: number[] = [];
    for (let band = 1; band <= 7; band += 1) {
      const p = correctProbabilityAt(theta, band);
      rowC.push(p);
      rowK.push((p - LEVEL_TEST_GAME_FLOOR) / (1 - LEVEL_TEST_GAME_FLOOR));
    }
    correct.push(rowC);
    knowing.push(rowK);
  }
  return { correct, knowing };
})();

function gridIndexFor(theta: number): number {
  const index = Math.round((theta - GRID_MIN) / GRID_STEP);
  return Math.min(GRID.length - 1, Math.max(0, index));
}

/** P(correct) for an item of `band` at ability `theta`. Exported for tests. */
export function levelTestCorrectProbability(theta: number, band: number): number {
  const row = TABLES.correct[gridIndexFor(theta)]!;
  return row[Math.min(row.length, Math.max(1, Math.round(band))) - 1]!;
}

/** P(knows) for a word of `band` at ability `theta`. */
export function levelTestKnowingProbability(theta: number, band: number): number {
  const row = TABLES.knowing[gridIndexFor(theta)]!;
  return row[Math.min(row.length, Math.max(1, Math.round(band))) - 1]!;
}

// ── Session state ─────────────────────────────────────────────────────────

export interface LevelTestState {
  /** The learner's stored level, or 4 when there is none. */
  startBand: number;
  responses: LevelTestResponse[];
}

export function createLevelTestState(startBand?: number): LevelTestState {
  const band = typeof startBand === 'number' && startBand >= 1 && startBand <= 7 ? startBand : 4;
  return { startBand: band, responses: [] };
}

export function recordLevelTestResponse(
  state: LevelTestState,
  response: LevelTestResponse,
): LevelTestState {
  // Ignore a duplicate id: a retried POST or a resumed run can replay one.
  if (state.responses.some((existing) => existing.itemId === response.itemId)) return state;
  return { ...state, responses: [...state.responses, response] };
}

export interface LevelTestPosterior {
  mean: number;
  sd: number;
  /** 5th / 95th percentile of θ. */
  low: number;
  high: number;
  /** Normalised posterior weights, one per grid point. */
  weights: number[];
}

/** EAP posterior over θ, from the prior plus every answered item. */
export function levelTestPosterior(state: LevelTestState): LevelTestPosterior {
  const logPrior = GRID.map(
    (theta) =>
      -0.5 * ((theta - bandDifficulty(state.startBand)) / LEVEL_TEST_PRIOR_SD) ** 2,
  );

  const logLikelihood = new Array<number>(GRID.length).fill(0);
  for (const response of state.responses) {
    const bandColumn = Math.min(7, Math.max(1, Math.round(response.band))) - 1;
    for (let i = 0; i < GRID.length; i += 1) {
      const p = TABLES.correct[i]![bandColumn]!;
      logLikelihood[i] = logLikelihood[i]! + Math.log(response.correct ? p : 1 - p);
    }
  }

  const logPosterior = GRID.map((_, i) => logPrior[i]! + logLikelihood[i]!);
  const max = Math.max(...logPosterior);
  const raw = logPosterior.map((value) => Math.exp(value - max));
  const total = raw.reduce((sum, value) => sum + value, 0);
  const weights = raw.map((value) => value / total);

  let mean = 0;
  for (let i = 0; i < GRID.length; i += 1) mean += weights[i]! * GRID[i]!;
  let variance = 0;
  for (let i = 0; i < GRID.length; i += 1) variance += weights[i]! * (GRID[i]! - mean) ** 2;

  return {
    mean,
    sd: Math.sqrt(variance),
    low: weightedQuantile(weights, 0.05),
    high: weightedQuantile(weights, 0.95),
    weights,
  };
}

/** Quantile of a distribution given per-point weights (already normalised). */
function weightedQuantile(weights: number[], q: number): number {
  let cumulative = 0;
  for (let i = 0; i < weights.length; i += 1) {
    cumulative += weights[i]!;
    if (cumulative >= q) return GRID[i]!;
  }
  return GRID[GRID.length - 1]!;
}

// ── Band selection ────────────────────────────────────────────────────────

/**
 * The band the next item should come from.
 *
 * Nearest band to the posterior mean, at most five items per band, ties going
 * to the band used least and then to the lower band. The first two items
 * bracket the start band instead of stacking on it, so a wrong self-reported
 * level costs two items rather than a block.
 */
export function nextLevelTestBand(
  state: LevelTestState,
  availableBands: number[],
): number {
  const bands = [...new Set(availableBands)].sort((a, b) => a - b);
  if (bands.length === 0) throw new Error('nextLevelTestBand: no bands available');

  const answered = state.responses.length;
  const counts = new Map<number, number>();
  for (const band of bands) counts.set(band, 0);
  for (const response of state.responses) {
    counts.set(response.band, (counts.get(response.band) ?? 0) + 1);
  }
  const unCapped = (band: number) => (counts.get(band) ?? 0) < LEVEL_TEST_MAX_PER_BAND;

  if (answered < 2) {
    const offset = answered === 0 ? -1 : 1;
    const bracketed = state.startBand + offset;
    if (bands.includes(bracketed) && unCapped(bracketed)) return bracketed;
  }

  const { mean } = levelTestPosterior(state);
  const ranked = [...bands].sort((a, b) => {
    const distance = Math.abs(bandDifficulty(a) - mean) - Math.abs(bandDifficulty(b) - mean);
    if (Math.abs(distance) > 1e-9) return distance;
    const use = (counts.get(a) ?? 0) - (counts.get(b) ?? 0);
    if (use !== 0) return use;
    return a - b;
  });

  return ranked.find(unCapped) ?? ranked[0]!;
}

// ── Classification ────────────────────────────────────────────────────────

export function levelFromTheta(theta: number, maxBand = 7): number {
  const raw = Math.round(theta / LEVEL_TEST_BAND_SPACING + 4);
  return Math.min(maxBand, Math.max(1, raw));
}

/**
 * The levels the 90 % interval touches.
 *
 * A level L covers [L−0.5, L+0.5), so the touched range is the ceil/floor of
 * the interval's ends shifted by half a level. An interval inside one band is
 * a single label; a straddling one is two.
 */
export function levelInterval(
  low: number,
  high: number,
  maxBand = 7,
): { levelLow: number; levelHigh: number } {
  const a = low / LEVEL_TEST_BAND_SPACING + 4;
  const b = high / LEVEL_TEST_BAND_SPACING + 4;
  const levelLow = Math.min(maxBand, Math.max(1, Math.ceil(Math.min(a, b) - 0.5)));
  const levelHigh = Math.min(maxBand, Math.max(1, Math.floor(Math.max(a, b) + 0.5)));
  return { levelLow, levelHigh: Math.max(levelLow, levelHigh) };
}

// ── The bounded count (D5) ────────────────────────────────────────────────

/**
 * Which rung of the ladder to count over, and how many of it the learner knows.
 *
 * The rung is the largest cumulative boundary the learner covers at least
 * 75 % of; below 75 % the interval doubles in width (the boundary is where the
 * count is least stable). The rung is chosen once, from the point estimate, so
 * the interval never mixes two denominators.
 */
export function estimateLevelTestSize(
  posterior: LevelTestPosterior,
  ladder: LevelTestBandCount[],
  denominator: 'frequency' | 'syllabus',
): LevelTestSizeEstimate | undefined {
  const rungs = ladder
    .filter((rung) => rung.cumulative > 0 && rung.count > 0)
    .sort((a, b) => a.numeric - b.numeric);
  if (rungs.length === 0) return undefined;

  const coverageAt = (theta: number, rung: LevelTestBandCount): number => {
    let known = 0;
    for (const band of rungs) {
      if (band.numeric > rung.numeric) break;
      known += band.count * levelTestKnowingProbability(theta, band.numeric);
    }
    return known / rung.cumulative;
  };

  const covered = rungs.filter(
    (rung) => coverageAt(posterior.mean, rung) >= LEVEL_TEST_COVERAGE_THRESHOLD,
  );
  // All-wrong and near-beginner runs never clear the smallest rung: report no
  // count rather than a number that says "you know 0 words" (D5).
  if (covered.length === 0) return undefined;

  const rung = covered[covered.length - 1]!;
  const coverage = coverageAt(posterior.mean, rung);
  const known = rung.cumulative * coverage;

  // Interval: hold the rung fixed and vary θ over the posterior.
  const counts = GRID.map((theta) => rung.cumulative * coverageAt(theta, rung));
  const low = weightedQuantileOf(posterior.weights, counts, 0.05);
  const high = weightedQuantileOf(posterior.weights, counts, 0.95);

  return {
    benchmark: rung.cumulative,
    known,
    low: Math.min(low, known),
    high: Math.max(high, known),
    coverage,
    denominator,
  };
}

/** Weighted quantile of an arbitrary per-grid-point quantity. */
function weightedQuantileOf(weights: number[], values: number[], q: number): number {
  const pairs = values.map((value, index) => ({ value, weight: weights[index] ?? 0 }));
  pairs.sort((a, b) => a.value - b.value);
  let cumulative = 0;
  for (const pair of pairs) {
    cumulative += pair.weight ?? 0;
    if (cumulative >= q) return pair.value;
  }
  return pairs[pairs.length - 1]?.value ?? 0;
}

/** Knowing probability and answer counts per band, for the result strip. */
export function levelTestBandOutcomes(
  state: LevelTestState,
  theta: number,
  bands: LevelTestBandCount[],
): LevelTestBandOutcome[] {
  return bands
    .slice()
    .sort((a, b) => a.numeric - b.numeric)
    .map((band) => {
      const responses = state.responses.filter((response) => response.band === band.numeric);
      return {
        numeric: band.numeric,
        items: responses.length,
        correct: responses.filter((response) => response.correct).length,
        p: levelTestKnowingProbability(theta, band.numeric),
      };
    });
}

export interface LevelTestClassification {
  theta: number;
  se: number;
  level: number;
  levelLow: number;
  levelHigh: number;
  size?: LevelTestSizeEstimate;
  bands: LevelTestBandOutcome[];
  answered: number;
}

/** Everything a finished run reports, from the ladder it was served. */
export function classifyLevelTest(
  state: LevelTestState,
  ladder: LevelTestBandCount[],
  denominator: 'frequency' | 'syllabus',
): LevelTestClassification {
  const posterior = levelTestPosterior(state);
  const maxBand = ladder.reduce((max, band) => Math.max(max, band.numeric), 7);
  const { levelLow, levelHigh } = levelInterval(posterior.low, posterior.high, maxBand);

  return {
    theta: posterior.mean,
    se: posterior.sd,
    level: levelFromTheta(posterior.mean, maxBand),
    levelLow,
    levelHigh,
    size: estimateLevelTestSize(posterior, ladder, denominator),
    bands: levelTestBandOutcomes(state, posterior.mean, ladder),
    answered: state.responses.length,
  };
}

/** Round a count to 2 significant figures, as the result screen renders it. */
export function roundToSignificant(value: number, digits = 2): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  const magnitude = Math.floor(Math.log10(Math.abs(value)));
  const factor = 10 ** (digits - 1 - magnitude);
  return Math.round(value * factor) / factor;
}

// ── Item text helpers (shared by web and mobile) ──────────────────────────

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

/** The definition an item is built from, or '' when the entry has none. */
export function levelTestSourceDefinition(item: { entry?: LevelTestEntrySummary | null }): string {
  const definitions = item.entry?.definitions;
  const first = Array.isArray(definitions) ? definitions[0] : undefined;
  return trimLevelTestDefinition(first);
}
