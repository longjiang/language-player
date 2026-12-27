import {
  decomposeWordId,
  isSameEntryId,
  SAVED_WORD_FILTER_BATCH,
  type DictionaryEntry,
  type SavedWordFilterMetadata,
} from '@langplayer/shared';
import { getCachedEntries, getCachedEntryById } from './dictionary-cache';
import { baseCode } from './language';

export interface SavedWordFilterCandidate {
  id: string;
  forms: readonly string[];
}

function exact(candidate: SavedWordFilterCandidate, l2: string, entry: DictionaryEntry | undefined | null): DictionaryEntry | undefined {
  return entry && typeof entry.id === 'string' && typeof entry.head === 'string' &&
    entry.dictionary && (entry.levels == null || Array.isArray(entry.levels)) &&
    isSameEntryId(candidate.id, entry.id, l2) ? entry : undefined;
}

/** Reuse exact ID or exact saved identity among cached homographs; never
 * substitute a different dictionary entry just because its head matches. */
export function cachedSavedWordFilterEntry(candidate: SavedWordFilterCandidate, l2: string): DictionaryEntry | undefined {
  const scoped = decomposeWordId(candidate.id, l2)?.id;
  for (const code of new Set([l2, baseCode(l2)])) {
    for (const id of new Set([candidate.id, scoped].filter((v): v is string => !!v))) {
      const found = exact(candidate, code, getCachedEntryById(code, id));
      if (found) return found;
    }
    for (const form of candidate.forms) {
      const found = getCachedEntries(code, form)?.find(entry => exact(candidate, code, entry));
      if (found) return found;
    }
  }
  return undefined;
}

/** Keep just the fields required by filtering, not definitions or full cards. */
export function savedWordFilterMetadata(entry: DictionaryEntry): SavedWordFilterMetadata {
  return { part_of_speech: entry.part_of_speech, levels: entry.levels };
}

/** One bounded, abortable SQL-only batch. Do not use the general cache helper:
 * it retries failed batches per word. Never call rich or translated lookup. */
export async function fetchSavedWordFilterMetadata(
  candidates: readonly SavedWordFilterCandidate[],
  l2: string,
  apiUrl: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, SavedWordFilterMetadata | null>> {
  if (candidates.length > SAVED_WORD_FILTER_BATCH) throw new Error('Saved word filter batch too large');
  const results: Record<string, SavedWordFilterMetadata | null> = Object.create(null);
  const requests: { candidate: SavedWordFilterCandidate; heads: string[] }[] = [];
  const base = baseCode(l2);
  for (const candidate of candidates) {
    const hit = cachedSavedWordFilterEntry(candidate, l2);
    if (hit) {
      results[candidate.id] = savedWordFilterMetadata(hit);
      continue;
    }
    // LLM entries are not in the SQL dictionaries; an absent saved snapshot
    // must stay unavailable rather than regenerating an entry.
    const heads = [...new Set(candidate.forms.map(s => s.trim()).filter(Boolean))].slice(0, 2);
    if (decomposeWordId(candidate.id, base)?.dict === 'llm' || !heads.length) results[candidate.id] = null;
    else requests.push({ candidate, heads });
  }
  if (!requests.length) return results;
  const heads = [...new Set(requests.flatMap(r => r.heads))];
  const res = await fetchImpl(`${apiUrl.replace(/\/$/, '')}/dictionary/lookup-batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ words: heads.map(text => ({ text, l2: base })) }),
    signal,
  });
  if (!res.ok) throw new Error(`Dictionary filter batch HTTP ${res.status}`);
  const data = await res.json();
  if (!data?.results || typeof data.results !== 'object' || Array.isArray(data.results) ||
      heads.some(h => !Object.prototype.hasOwnProperty.call(data.results, h) || !Array.isArray(data.results[h]))) {
    throw new Error('Incomplete dictionary filter batch response');
  }
  for (const { candidate, heads: forms } of requests) {
    const entry = forms.flatMap(h => data.results[h] as DictionaryEntry[]).find(entry => exact(candidate, base, entry));
    results[candidate.id] = entry ? savedWordFilterMetadata(entry) : null;
  }
  return results;
}
