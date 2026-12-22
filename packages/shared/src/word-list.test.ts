import { describe, expect, it } from 'vitest';
import { defaultWordListScale, defaultWordListFilters, wordListQueryString, supportsWordList, WORD_LIST_BAND_L2S } from './word-list';
import { levelTestScale, levelTestItemsQuery, supportsLevelTest } from './level-test';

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
  it.each(['zh', 'zh-Hant'])('preserves HSK for %s', (l2) => {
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

it.each(['no', 'no-NO', 'nb', 'nb-NO'])('offers the Norwegian Bokmål CEFR features via %s', (l2) => {
  expect(supportsWordList(l2)).toBe(true);
  expect(supportsLevelTest(l2)).toBe(true);
  expect(defaultWordListScale(l2)).toBe('cefr');
  expect(levelTestScale(l2)).toBe('cefr');
});
it('preserves the app identity in requests, and does not expose Nynorsk', () => {
  expect(new URLSearchParams(wordListQueryString('no', defaultWordListFilters('no'), 0, 10)).get('l2')).toBe('no');
  expect(new URLSearchParams(levelTestItemsQuery({l2:'no', scale:'cefr', l1:'en', bands:[1], perBand:1, seed:'sample'})).get('l2')).toBe('no');
  expect(supportsWordList('nn')).toBe(false);
  expect(supportsLevelTest('nn')).toBe(false);
});

it.each(['lzh', 'lzh-Hant'])('retains the HSK reference Word List but disables placement tests for %s', (l2) => {
  expect(supportsWordList(l2)).toBe(true);
  expect(defaultWordListScale(l2)).toBe('hsk_2025');
  expect(supportsLevelTest(l2)).toBe(false);
});
