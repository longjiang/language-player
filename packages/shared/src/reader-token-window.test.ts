import { expect, it } from 'vitest';
import { mergeReaderTokens, type ReaderTokenWindow } from './reader-token-window';

const tokens = (text: string) => [{ text, lemmas: [] }];

it.each(['web', 'mobile'])('bounds history without evicting the live page on %s', platform => {
  const key = (index: number) => platform === 'web' ? `s:${index}` : index;
  let state: ReaderTokenWindow<string | number> = new Map();
  // Descending keys also exercise backtracking. Numeric order is not recency.
  for (let n = 255; n >= 0; n--) {
    const page = [0, 1, 2, 3].map(i => key(4 * n + i));
    state = mergeReaderTokens(state, page, page, page.map(k => tokens(String(k))));
    expect(state.size).toBeLessThanOrEqual(36);
    for (const k of page) expect(state.get(k)?.[0]?.text).toBe(String(k));
  }
  expect(state.get(key(4))).toBeDefined();
  expect(state.get(key(1023))).toBeUndefined();
});

it('pins a large page through partial loads and ignores missing replies', () => {
  const page = Array.from({ length: 80 }, (_, i) => i);
  let state: ReaderTokenWindow<number> = new Map();
  for (const key of page) state = mergeReaderTokens(state, page, [key], [tokens(String(key))]);
  expect(state.get(0)).toEqual(tokens('0'));
  expect(state.get(79)).toEqual(tokens('79'));
  expect(mergeReaderTokens(state, [80], [80], [])).toBe(state);
  const next = mergeReaderTokens(state, [79, 80], [80], [tokens('new')]);
  expect(next.get(79)).toBe(state.get(79));
  expect(next.get(80)).toEqual(tokens('new'));
  expect(next.size).toBe(34);
  expect(state.get(80)).toBeUndefined();
});
