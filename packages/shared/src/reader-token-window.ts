import type { LemmatizedToken } from './types';

const RECENT_BLOCKS = 32;
export type ReaderTokenWindow<K extends string | number> = ReadonlyMap<K, LemmatizedToken[]>;

/** SPEC-087. Keep populated blocks on this page (including scrolled ones)
 * ahead of a small history in fill order, independent of the reading direction. */
export function mergeReaderTokens<K extends string | number>(
  previous: ReaderTokenWindow<K>,
  page: readonly K[],
  requested: readonly K[],
  results: readonly (LemmatizedToken[] | undefined)[],
): ReaderTokenWindow<K> {
  const tokens = new Map<K, LemmatizedToken[]>();
  for (let i = 0; i < requested.length; i++) {
    const result = results[i];
    if (result) tokens.set(requested[i]!, result);
  }
  if (!tokens.size) return previous;
  for (const key of page) {
    const cached = previous.get(key);
    if (cached && !tokens.has(key)) tokens.set(key, cached);
  }
  let outside = 0;
  for (const [key, value] of previous) {
    if (tokens.has(key)) continue;
    tokens.set(key, value);
    if (++outside === RECENT_BLOCKS) break;
  }
  return tokens;
}
