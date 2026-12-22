import { describe, expect, it } from 'vitest';
import { EXPERIMENTAL_L2S, isExperimentalL2 } from './language-data';
import { supportsWordList } from './word-list';

describe('experimental L2 coverage badge', () => {
  it.each(['bn', 'he'])('marks %s with levels but missing a dedicated tokenizer as experimental', (l2) => {
    expect(supportsWordList(l2)).toBe(true);
    expect(EXPERIMENTAL_L2S).toContain(l2);
    expect(isExperimentalL2(l2)).toBe(true);
  });
  it.each(['hi', 'th', 'yue', 'hr'])('marks %s with tokenization but no validated levels as experimental', (l2) => {
    expect(supportsWordList(l2)).toBe(false);
    expect(EXPERIMENTAL_L2S).not.toContain(l2);
    expect(isExperimentalL2(l2)).toBe(true);
  });
  it.each(['no', 'no-NO', 'nb', 'zh', 'zh-Hant', 'lzh', 'en', 'es', 'fr', 'sv'])('does not mark %s with both kinds of support', (l2) => {
    expect(isExperimentalL2(l2)).toBe(false);
  });
});
