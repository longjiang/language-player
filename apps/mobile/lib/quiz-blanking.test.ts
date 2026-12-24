import { describe, expect, it } from 'vitest';
import { isSavedQuizBlank } from './quiz-blanking';

describe('saved-word quiz blanking', () => {
  it('keeps unfamiliar words and punctuation readable on an HSK image-reader page', () => {
    const tokens = [{ text: '他', saved: false, word: true }, { text: '认识', saved: true, word: true }, { text: '，', saved: false, word: false }, { text: '世界', saved: false, word: true }];
    expect(tokens.map(t => isSavedQuizBlank(true, t.saved, t.word, false) ? '＿'.repeat(t.text.length) : t.text).join('')).toBe('他＿＿，世界');
    expect(tokens.map(t => isSavedQuizBlank(true, false, t.word, false))).toEqual([false, false, false, false]);
  });
  it('keeps normal mode, punctuation, and revealed saved occurrences visible', () => {
    expect(isSavedQuizBlank(false, true, true, false)).toBe(false);
    expect(isSavedQuizBlank(true, true, false, false)).toBe(false);
    expect(isSavedQuizBlank(true, true, true, true)).toBe(false);
    expect(isSavedQuizBlank(true, true, true, false)).toBe(true);
  });
});
