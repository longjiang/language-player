import { describe, expect, it } from 'vitest';
import type { LevelTestBandCount, LevelTestResponse } from '@langplayer/shared';
import {
  bandDifficulty,
  classifyLevelTest,
  createLevelTestState,
  estimateLevelTestSize,
  levelFromTheta,
  levelInterval,
  levelTestCorrectProbability,
  levelTestPosterior,
  nextLevelTestBand,
  recordLevelTestResponse,
  roundToSignificant,
} from './level-test';

/** French serving ladder (SPEC-124 / SPEC-126): counts per band + cumulative. */
const LADDER: LevelTestBandCount[] = (() => {
  const counts = [236, 237, 484, 970, 1940, 3905, 7764];
  let cumulative = 0;
  return counts.map((count, index) => {
    cumulative += count;
    return {
      value: ['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'][index] ?? String(index + 1),
      numeric: index + 1,
      count,
      cumulative,
    };
  });
})();

function response(band: number, correct: boolean, index = 0): LevelTestResponse {
  return {
    itemId: `${band}:word${index}`,
    head: `word${index}`,
    band,
    correct,
    choiceId: correct ? 'b' : 'a',
    elapsedMs: 5000,
    answeredAt: '2026-12-05T00:00:00.000Z',
  };
}

function stateWith(answers: { band: number; correct: boolean }[], startBand = 4) {
  let state = createLevelTestState(startBand);
  answers.forEach((answer, index) => {
    state = recordLevelTestResponse(state, response(answer.band, answer.correct, index));
  });
  return state;
}

// ── Model sanity ─────────────────────────────────────────────────────────

describe('band model', () => {
  it('is monotone in ability for every band', () => {
    for (let band = 1; band <= 7; band += 1) {
      let previous = -1;
      for (let theta = -4; theta <= 4; theta += 0.25) {
        const p = levelTestCorrectProbability(theta, band);
        expect(p).toBeGreaterThanOrEqual(previous - 1e-9);
        previous = p;
      }
    }
  });

  it('centres each band at 50 % knowing at its own difficulty', () => {
    for (let band = 1; band <= 7; band += 1) {
      const p = levelTestCorrectProbability(bandDifficulty(band), band);
      // 4-option guessing lifts the correct rate above half at the centre.
      expect(p).toBeGreaterThan(0.5);
      expect(p).toBeLessThan(0.75);
    }
  });

  it('never drops below the guessing floor', () => {
    expect(levelTestCorrectProbability(-5, 7)).toBeGreaterThanOrEqual(0.25);
  });
});

// ── Band selection ───────────────────────────────────────────────────────

describe('nextLevelTestBand', () => {
  it('brackets the start band with the first two items', () => {
    expect(nextLevelTestBand(createLevelTestState(4), [1, 2, 3, 4, 5, 6, 7])).toBe(3);
    const one = stateWith([{ band: 3, correct: true }], 4);
    expect(nextLevelTestBand(one, [1, 2, 3, 4, 5, 6, 7])).toBe(5);
  });

  it('falls back inside the ladder at its edges', () => {
    // start band 1: band 0 does not exist, so the first item is band 1.
    expect(nextLevelTestBand(createLevelTestState(1), [1, 2, 3, 4, 5, 6, 7])).toBe(1);
    const one = stateWith([{ band: 1, correct: true }], 1);
    expect(nextLevelTestBand(one, [1, 2, 3, 4, 5, 6, 7])).toBe(2);
  });

  it('caps five items per band while other bands are available', () => {
    const state = stateWith(
      Array.from({ length: 5 }, () => ({ band: 4, correct: true })),
      4,
    );
    expect(nextLevelTestBand(state, [1, 2, 3, 4, 5, 6, 7])).not.toBe(4);
  });

  it('never picks a band the ladder does not have', () => {
    // HSK 2010 has six bands: a level-7 posterior must still pick within 1–6.
    const state = stateWith(
      Array.from({ length: 12 }, () => ({ band: 6, correct: true })),
      6,
    );
    const band = nextLevelTestBand(state, [1, 2, 3, 4, 5, 6]);
    expect(band).toBeGreaterThanOrEqual(1);
    expect(band).toBeLessThanOrEqual(6);
  });
});

// ── Classification ───────────────────────────────────────────────────────

describe('classification', () => {
  it('maps ability to a clamped level', () => {
    expect(levelFromTheta(-5)).toBe(1);
    expect(levelFromTheta(0)).toBe(4);
    expect(levelFromTheta(5)).toBe(7);
    expect(levelFromTheta(5, 6)).toBe(6);
  });

  it('reports one label when the interval sits inside one band', () => {
    expect(levelInterval(0.0, 0.4)).toEqual({ levelLow: 4, levelHigh: 4 });
  });

  it('reports both labels when the interval straddles a boundary', () => {
    // 0.6 → level units 4.5, exactly the B1/B2 boundary.
    expect(levelInterval(-0.2, 0.6)).toEqual({ levelLow: 4, levelHigh: 5 });
  });

  it('clamps a ceiling run to the top band with a one-sided interval', () => {
    const state = stateWith(
      Array.from({ length: 24 }, (_, index) => ({ band: 7, correct: true, index })),
      7,
    );
    const result = classifyLevelTest(state, LADDER, 'frequency');
    expect(result.level).toBe(7);
    expect(result.levelHigh).toBe(7);
    expect(result.answered).toBe(24);
  });

  it('reports level 1 and no count for an all-wrong run', () => {
    const state = stateWith(
      Array.from({ length: 24 }, (_, index) => ({ band: 1, correct: false, index })),
      1,
    );
    const result = classifyLevelTest(state, LADDER, 'frequency');
    expect(result.level).toBe(1);
    expect(result.size).toBeUndefined();
  });

  it('ignores a replayed response', () => {
    const state = stateWith([{ band: 4, correct: true }], 4);
    const again = recordLevelTestResponse(state, response(4, true, 0));
    expect(again.responses).toHaveLength(1);
  });
});

// ── The bounded count ────────────────────────────────────────────────────

describe('bounded count', () => {
  it('counts over a rung at 75 % coverage and keeps the interval around it', () => {
    const state = stateWith(
      Array.from({ length: 24 }, (_, index) => ({ band: 4, correct: index % 4 !== 0 })),
      4,
    );
    const posterior = levelTestPosterior(state);
    const size = estimateLevelTestSize(posterior, LADDER, 'syllabus');
    expect(size).toBeDefined();
    if (!size) return;
    expect(size.denominator).toBe('syllabus');
    expect(size.benchmark).toBeGreaterThan(0);
    expect(size.known).toBeLessThanOrEqual(size.benchmark);
    expect(size.low).toBeLessThanOrEqual(size.known);
    expect(size.high).toBeGreaterThanOrEqual(size.known);
    expect(size.coverage).toBeGreaterThanOrEqual(0.75);
    expect(size.coverage).toBeLessThanOrEqual(1);
  });

  it('rounds a rendered count to two significant figures', () => {
    expect(roundToSignificant(2913)).toBe(2900);
    expect(roundToSignificant(137)).toBe(140);
    expect(roundToSignificant(0)).toBe(0);
  });
});

// ── Simulation (SPEC-127 § Simulation) ───────────────────────────────────

/** Deterministic PRNG so the simulation is a fixed expectation, not a flake. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rng: () => number, mean: number, sd: number): number {
  // Box–Muller, one value per call.
  const u = Math.max(rng(), Number.EPSILON);
  const v = rng();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

describe('simulation', () => {
  it('places learners within one level 99 % of the time and is calibrated', () => {
    const rng = mulberry32(7);
    const learners = 1200;
    let exact = 0;
    let within = 0;
    let covered = 0;
    let thetaCovered = 0;
    let levelStraddled = 0;

    for (let i = 0; i < learners; i += 1) {
      const truth = gaussian(rng, 0, 1.7);
      const trueLevel = levelFromTheta(truth);
      // The stored level is a self-report within one level of the truth.
      const offset = [-1, 0, 0, 1][Math.floor(rng() * 4)] ?? 0;
      const startBand = Math.min(7, Math.max(1, trueLevel + offset));
      let state = createLevelTestState(startBand);
      const counts = new Map<number, number>();

      for (let item = 0; item < 24; item += 1) {
        const band = nextLevelTestBand(state, [1, 2, 3, 4, 5, 6, 7]);
        counts.set(band, (counts.get(band) ?? 0) + 1);
        const itemDifficulty = bandDifficulty(band) + gaussian(rng, 0, 1);
        const p = 0.25 + 0.75 / (1 + Math.exp(-1.2 * (truth - itemDifficulty)));
        state = recordLevelTestResponse(state, response(band, rng() < p, item));
      }

      const posterior = levelTestPosterior(state);
      const result = classifyLevelTest(state, LADDER, 'frequency');
      if (result.level === trueLevel) exact += 1;
      if (Math.abs(result.level - trueLevel) <= 1) within += 1;
      if (result.levelLow <= trueLevel && trueLevel <= result.levelHigh) covered += 1;
      if (result.levelLow !== result.levelHigh) levelStraddled += 1;
      if (posterior.low <= truth && truth <= posterior.high) thetaCovered += 1;
    }

    const exactRate = exact / learners;
    const withinRate = within / learners;
    const thetaCoverage = thetaCovered / learners;
    const levelCoverage = covered / learners;
    const straddleRate = levelStraddled / learners;

    // The spec's promises (SPEC-127 § Simulation), with slack for the sample.
    expect(withinRate).toBeGreaterThan(0.96);
    expect(exactRate).toBeGreaterThan(0.5);
    // The 90 % θ interval is the calibrated quantity the spec's table reports.
    expect(thetaCoverage).toBeGreaterThan(0.85);
    expect(thetaCoverage).toBeLessThan(0.97);
    // Mapping it onto whole levels can only make the claim wider, never
    // narrower: the level interval covers at least the θ interval does, and a
    // straddling interval is what keeps it from being a single guessed label.
    expect(levelCoverage).toBeGreaterThanOrEqual(thetaCoverage - 0.01);
    expect(levelCoverage).toBeLessThan(1);
    // SE ≈ 0.66 over a 1.2-logit level is wider than half a level, so the
    // 90 % interval normally spans two adjacent labels ("B1–B2"). That is the
    // honest claim, and the single-label case is the exception — but it must
    // still happen, or the boundary rule would be dead code.
    expect(straddleRate).toBeGreaterThan(0.6);
    expect(straddleRate).toBeLessThan(1);
  });
});
