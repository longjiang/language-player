import { describe, expect, it } from 'vitest';
import { defaultWordListScale, supportsWordList, WORD_LIST_BAND_L2S } from './word-list';
import { levelTestScale, supportsLevelTest } from './level-test';

const trackedCefrLanguages = ['ar', 'bg', 'bn', 'ca', 'cs', 'da', 'de', 'el', 'en', 'es', 'fa', 'fi', 'fr', 'he', 'hu', 'id', 'is', 'it', 'ja', 'ko', 'lt', 'lv', 'mk', 'ms', 'nb', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'tr', 'uk', 'vi'];

describe('tracked serving-band rollout', () => {
  it('exposes exactly the 36 validated tracked CEFR languages', () => {
    expect([...WORD_LIST_BAND_L2S]).toEqual(trackedCefrLanguages);
  });
  it.each(trackedCefrLanguages)('uses CEFR Word List and Level Test for %s', (l2) => {
    expect(supportsWordList(l2)).toBe(true);
    expect(supportsLevelTest(l2)).toBe(true);
    expect(defaultWordListScale(l2)).toBe('cefr');
    expect(levelTestScale(l2)).toBe('cefr');
  });
  it.each(['zh', 'zh-Hant', 'lzh'])('preserves HSK for %s', (l2) => {
    expect(supportsWordList(l2)).toBe(true);
    expect(supportsLevelTest(l2)).toBe(true);
    expect(defaultWordListScale(l2)).toBe('hsk_2025');
    expect(levelTestScale(l2)).toBe('hsk_2025');
  });
  it.each(['sw', 'hr', 'bs', 'hi', 'hy', 'ta', 'ur'])('does not expose unvalidated %s', (l2) => {
    expect(supportsWordList(l2)).toBe(false);
    expect(supportsLevelTest(l2)).toBe(false);
  });
});
