import { describe, expect, it } from 'vitest';

import {
  DEFAULT_LEARNING_PATH_SCALE,
  hoursRange,
  learningPathActivityHours,
  learningPathBaseHours,
  learningPathExamLevel,
  learningPathFsiWeeks,
  learningPathLevelLabel,
  learningPathStops,
  learningPathTotalHours,
  learningPathTotalRange,
  roundToSignificantDigit,
  supportsHskScale,
} from './learning-path';

describe('learning path hours', () => {
  it('uses the FSI Category IV anchor for Chinese', () => {
    expect(learningPathFsiWeeks('zh')).toBe(88);
    expect(learningPathBaseHours('zh')).toBe(1540);
    expect(learningPathTotalHours('zh')).toBe(6160);
  });

  it('falls back to Category III for languages with no FSI row', () => {
    expect(learningPathFsiWeeks('xx')).toBe(44);
    expect(learningPathBaseHours('xx')).toBe(770);
  });

  it('rounds to one significant digit', () => {
    expect(roundToSignificantDigit(6160)).toBe(6000);
    expect(roundToSignificantDigit(1540)).toBe(2000);
    expect(roundToSignificantDigit(96.25)).toBe(100);
  });

  it('builds the one-significant-digit ranges', () => {
    expect(hoursRange(96.25)).toEqual({ low: 50, high: 200 });
    expect(hoursRange(192.5)).toEqual({ low: 100, high: 300 });
    expect(hoursRange(385)).toEqual({ low: 300, high: 500 });
    expect(hoursRange(770)).toEqual({ low: 700, high: 900 });
    expect(hoursRange(1540)).toEqual({ low: 1000, high: 3000 });
    expect(hoursRange(3080)).toEqual({ low: 2000, high: 4000 });
    expect(hoursRange(6160)).toEqual({ low: 5000, high: 7000 });
  });

  it('gives Chinese stops the Classic point estimates', () => {
    const stops = learningPathStops('zh');
    expect(stops.map((stop) => stop.pointHours)).toEqual([100, 100, 200, 390, 770, 1540, 3080]);
    expect(stops.map((stop) => stop.range)).toEqual([
      { low: 50, high: 200 },
      { low: 50, high: 200 },
      { low: 100, high: 300 },
      { low: 300, high: 500 },
      { low: 700, high: 900 },
      { low: 1000, high: 3000 },
      { low: 2000, high: 4000 },
    ]);
    expect(learningPathTotalRange('zh')).toEqual({ low: 5000, high: 7000 });
  });

  it('splits the stage into the four activity lines', () => {
    expect(learningPathActivityHours('zh', 1)).toEqual({
      vocabulary: 50,
      conversation: 25,
      input: 25,
    });
    expect(learningPathActivityHours('zh', 4)).toEqual({
      vocabulary: 100,
      conversation: 100,
      input: 190,
    });
  });
});

describe('learning path labels', () => {
  it('offers the HSK switch for modern Chinese only', () => {
    expect(supportsHskScale('zh')).toBe(true);
    expect(supportsHskScale('zh-Hant')).toBe(true);
    expect(supportsHskScale('lzh')).toBe(false);
    expect(supportsHskScale('ja')).toBe(false);
    expect(DEFAULT_LEARNING_PATH_SCALE).toBe('2025');
  });

  it('puts the syllabus year in the Chinese label', () => {
    expect(learningPathLevelLabel('zh', 3, '2025')).toBe('HSK 3 (2025)');
    expect(learningPathLevelLabel('zh', 3, '2010')).toBe('HSK 3 (2010)');
    expect(learningPathLevelLabel('zh', 7, '2025')).toBe('HSK 7-9 (2025)');
    expect(learningPathLevelLabel('zh', 7, '2010')).toBe('C2');
    expect(learningPathLevelLabel('zh-Hans', 1, '2010')).toBe('HSK 1 (2010)');
  });

  it('keeps the label suffix-free for lzh and uses scale prefixes elsewhere', () => {
    expect(learningPathLevelLabel('lzh', 3, '2010')).toBe('HSK 3');
    expect(learningPathLevelLabel('ja', 2)).toBe('JLPT N5');
    expect(learningPathLevelLabel('en', 5)).toBe('IELTS 6.5');
    expect(learningPathLevelLabel('fr', 4)).toBe('B1');
    expect(learningPathLevelLabel('ja', 7)).toBe('C2');
  });

  it('maps stops to the exam row level, with no 2010 level-7 exam', () => {
    expect(learningPathExamLevel('zh', 3, '2025')).toBe('3');
    expect(learningPathExamLevel('zh', 7, '2025')).toBe('7-9');
    expect(learningPathExamLevel('zh', 7, '2010')).toBeNull();
    expect(learningPathExamLevel('ja', 4)).toBe('4');
  });

  it('labels every stop with the canonical colour', () => {
    const stops = learningPathStops('zh');
    expect(stops).toHaveLength(7);
    expect(stops[0]!.hexColor).toBe('#f8b51e');
    expect(stops[6]!.range).toEqual({ low: 2000, high: 4000 });
  });
});
