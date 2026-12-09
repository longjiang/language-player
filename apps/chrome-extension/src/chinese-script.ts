/**
 * Simplified ↔ Traditional Chinese conversion for the extension (SPEC-135
 * EXT-11 / EXT-31).
 *
 * The web app lazy-loads OpenCC (5.8 MB) as a separate ESM chunk. The extension
 * bundles IIFE content scripts with no code splitting, so it uses a generated
 * character-level table instead (`chinese-script-map.json`, ~80 KB, produced by
 * `scripts/generate-chinese-script-map.mjs` from opencc-js `cn`/`t` presets).
 *
 * Display only: the tokenizer, lookup, saved words and copy always see the
 * source text.
 */

import scriptMap from './chinese-script-map.json';

const CN_TO_T = (scriptMap as { cn2t: Record<string, string> }).cn2t;
const T_TO_CN = (scriptMap as { t2cn: Record<string, string> }).t2cn;

const CACHE_MAX = 4000;
const cache = new Map<string, string>();

function convert(text: string, table: Record<string, string>, direction: 't' | 's'): string {
  if (!text) return text;
  const key = `${direction}:${text}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  let out = '';
  for (const ch of text) out += table[ch] ?? ch;
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(key, out);
  return out;
}

/** Convert Simplified Chinese text to Traditional (idempotent for chars already traditional). */
export function toTraditional(text: string): string {
  return convert(text, CN_TO_T, 't');
}

/** Convert Traditional Chinese text to Simplified. */
export function toSimplified(text: string): string {
  return convert(text, T_TO_CN, 's');
}
