/**
 * Dictionary cache transfer between JS contexts (ARCH-019 / SPEC-086 §8).
 *
 * The shared batch cache (`packages/utils/src/dictionary-cache.ts`) is module
 * memory, so every JS context has its own copy. The page tokenizer
 * (`page-content.js`) and the side panel (transcript tokenization) warm theirs
 * with `/dictionary/lookup-batch` (English definitions, ARCH-007), but the
 * dictionary modal renders in the extension-origin `page-dictionary-frame`
 * iframe — a separate document with an empty cache. Without a transfer every
 * modal lookup is a cold `/dictionary/lookup` miss; for `l1 ≠ en` that call
 * LLM-translates the definitions server-side and takes seconds, while apps/web
 * paints the cached entries instantly.
 *
 * Producers therefore attach the groups they already hold to the lookup
 * payload, and the frame seeds its own cache from it before rendering, so
 * DictionaryCard's existing cache-first path hits immediately.
 */

import type { DictionaryEntry } from '@langplayer/shared';
import { baseCode, getCachedEntries, getL1CachedEntries, setCachedEntries, setL1CachedEntry } from '@langplayer/utils';

/** Cached entries for one lookup text (a lemma or the surface form). */
export interface LookupCacheGroup {
  text: string;
  entries: DictionaryEntry[];
}

export interface LookupCachePayload {
  cachedEntries?: LookupCacheGroup[];
  cachedL1Entries?: DictionaryEntry[];
}

/** The texts DictionaryCard searches, in order: every lemma, then the surface. */
export function lookupCacheTexts(token: { text: string; lemmas?: Array<{ lemma?: string }> }): string[] {
  const lemmas = (token.lemmas || [])
    .map((lemma) => lemma?.lemma)
    .filter((lemma): lemma is string => typeof lemma === 'string' && lemma.length > 0);
  return [...lemmas, token.text].filter((text, index, all) => !!text && all.indexOf(text) === index);
}

/**
 * Collect the cached entry groups this context already holds for a token.
 * Empty when the batch lookup has not landed yet (the frame then falls back to
 * the network exactly as before).
 */
export function collectLookupCache(
  token: { text: string; lemmas?: Array<{ lemma?: string }> },
  l1Code: string,
  l2Code: string,
): Required<LookupCachePayload> {
  const base = baseCode(l2Code);
  const cachedEntries: LookupCacheGroup[] = [];
  for (const text of lookupCacheTexts(token)) {
    const entries = getCachedEntries(base, text);
    if (entries && entries.length > 0) cachedEntries.push({ text, entries });
  }

  let cachedL1Entries: DictionaryEntry[] = [];
  if (l1Code !== 'en' && cachedEntries.length > 0) {
    const ids = [
      ...new Set(
        cachedEntries
          .flatMap((group) => group.entries.map((entry) => entry.id))
          .filter((id): id is string => typeof id === 'string' && id.length > 0),
      ),
    ];
    cachedL1Entries = getL1CachedEntries(base, l1Code, ids);
  }

  return { cachedEntries, cachedL1Entries };
}

/** Seed this context's shared cache from a lookup payload (iframe side). */
export function seedLookupCache(
  payload: (LookupCachePayload & { l1Code?: string; l2Code?: string }) | null | undefined,
): { groups: number; entries: number; l1Entries: number } {
  const result = { groups: 0, entries: 0, l1Entries: 0 };
  if (!payload) return result;

  const base = baseCode(payload.l2Code || 'en');
  const l1Code = payload.l1Code || 'en';

  for (const group of payload.cachedEntries || []) {
    if (!group?.text || !Array.isArray(group.entries) || group.entries.length === 0) continue;
    setCachedEntries(base, group.text, group.entries);
    result.groups += 1;
    result.entries += group.entries.length;
  }

  for (const entry of payload.cachedL1Entries || []) {
    if (!entry?.id) continue;
    setL1CachedEntry(base, l1Code, entry);
    result.l1Entries += 1;
  }

  return result;
}
