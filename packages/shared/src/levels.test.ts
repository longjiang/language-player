import { describe, expect, it } from 'vitest';

import { SCALES, formatNumericLevel, formatProficiencyLevel, getLevelLabelWithFallback, primaryScale, shouldShowLevel, switcherLevelLabel, storedLanguageLevels, mergeStoredLevel } from './levels';

describe('Chinese level scales', () => {
  it('treats Literary Chinese (lzh) like zh', () => {
    expect(primaryScale('lzh')).toBe('hsk_2010');
    expect(primaryScale('zh')).toBe('hsk_2010');
    expect(primaryScale('zh-Hans')).toBe('hsk_2010');
  });

  it('shows only HSK levels for lzh, matching zh', () => {
    expect(shouldShowLevel({ scale: 'hsk_2025' }, 'lzh')).toBe(true);
    expect(shouldShowLevel({ scale: 'hsk_2010' }, 'lzh')).toBe(true);
    expect(shouldShowLevel({ scale: 'cefr' }, 'lzh')).toBe(false);
    expect(shouldShowLevel({ scale: 'cefr' }, 'zh')).toBe(false);
  });

  it('shows all scales for non-Chinese languages', () => {
    expect(shouldShowLevel({ scale: 'cefr' }, 'ja')).toBe(true);
    expect(primaryScale('ja')).toBe('jlpt');
  });
});

describe('language switcher badges', () => {
  it('uses compact scale labels and the existing CEFR fallback', () => {
    expect(switcherLevelLabel(3, 'fr')).toBe('A2');
    expect(switcherLevelLabel(6, 'ja')).toBe('N1');
    expect(switcherLevelLabel(2, 'zh')).toBe('HSK 2');
    expect(switcherLevelLabel(7, 'ja')).toBe('C2');
    expect(switcherLevelLabel(4, 'ko')).toBe('TOPIK 3');
  });

  it('includes only stored and valid integer levels', () => {
    expect(storedLanguageLevels({ fr: { level: 3 }, ja: { level: '6' }, es: { time: 10 }, ko: { level: 8 }, en: { level: true }, zh: { level: 2.5 }, it: null })).toEqual({ fr: 3, ja: 6 });
    expect(storedLanguageLevels(null)).toEqual({});
  });
});

it('retains an authoritative null instead of resurrecting a stale level', () => {
  expect(mergeStoredLevel(null, 3)).toBeNull();
  expect(mergeStoredLevel(4, null)).toBe(4);
  expect(mergeStoredLevel(undefined, null)).toBeNull();
  expect(mergeStoredLevel(undefined, '3')).toBe(3);
  expect(storedLanguageLevels({ tr: { level: null }, fr: { level: 3 } })).toEqual({ fr: 3 });
});

describe('Chinese level 7 display', () => {
  it.each(['zh', 'zh-Hans', 'zh-Hant', 'lzh'])('uses HSK 7-9 for %s across the common numeric and switcher labels', (l2) => {
    expect(formatNumericLevel(7, primaryScale(l2))).toMatchObject({ short: 'HSK 7-9', long: 'HSK (2025) 7-9', numeric: 7 });
    expect(switcherLevelLabel(7, l2)).toBe('HSK 7-9');
    expect(formatNumericLevel(6, primaryScale(l2)).long).toBe('HSK (2010) 6');
  });
  it('does not invent a seventh 2010 syllabus band or alter other languages', () => {
    expect(SCALES.hsk_2010.labels[7]).toBeUndefined();
    expect(SCALES.hsk_2025.labels[7]).toBe('7-9');
    expect(getLevelLabelWithFallback(7, 'hsk_2010')).toEqual({ label: '7-9', prefix: 'HSK', sourceScaleId: 'hsk_2025' });
    expect(formatProficiencyLevel({ scale: 'hsk_2010', value: 7, numeric: 7 }).short).toBe('HSK:2025 7-9');
    expect(formatNumericLevel(7, primaryScale('ja')).short).toBe('CEFR C2');
    expect(formatNumericLevel(7, primaryScale('fr')).short).toBe('CEFR C2');
    expect(formatNumericLevel(7, primaryScale('ko')).short).toBe('TOPIK 6');
    expect(formatNumericLevel(7, primaryScale('en')).short).toBe('IELTS 9');
  });
});
