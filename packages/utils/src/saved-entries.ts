import { decomposeWordId, isSameEntryId, type DictionaryEntry } from '@langplayer/shared';
import { enqueueLookupWords, getCachedEntries, getCachedEntryById, setCachedEntryById } from './dictionary-cache';

const pending = new Map<string, Promise<DictionaryEntry | undefined>>();

function fetchEntry(api: string, l2: string, id: string) {
  const ref = decomposeWordId(id, l2);
  if (!ref) return;
  const url = `${api}/dictionary/entry?l2=${encodeURIComponent(l2)}&dict=${encodeURIComponent(ref.dict)}&id=${encodeURIComponent(ref.id)}&l1=en`;
  const existing = pending.get(url);
  if (existing) return existing;
  const request = fetch(url).then(async response => {
    if (!response.ok) return;
    const { entry } = await response.json() as { entry?: DictionaryEntry };
    if (!entry?.head) return;
    setCachedEntryById(l2, { ...entry, id });
    return entry;
  }).catch(() => undefined).finally(() => pending.delete(url));
  pending.set(url, request);
  return request;
}

/** Batch common headwords first. Inflected forms may only resolve by saved ID. */
export async function resolveSavedEntries(
  words: { id: string; text: string }[], l2: string, api: string, signal: AbortSignal,
  publish: (entries: Map<string, DictionaryEntry>) => void,
) {
  const entries = new Map<string, DictionaryEntry>();
  function collect() {
    return words.filter(({ id, text }) => {
      const candidates = getCachedEntries(l2, text);
      const entry = getCachedEntryById(l2, id)
        ?? candidates?.find(e => isSameEntryId(id, e.id, l2))
        ?? (!decomposeWordId(id, l2) && candidates?.length === 1 ? candidates[0] : undefined);
      if (entry) entries.set(id, entry);
      return !entry;
    });
  }
  const missing = collect();
  publish(new Map(entries));
  if (!missing.length) return;
  await enqueueLookupWords(missing.map(({ text }) => ({ text, l2Code: l2 })), api).catch(() => false);
  if (signal.aborted) return;
  const queue = collect();
  publish(new Map(entries));
  async function worker() {
    while (!signal.aborted) {
      const word = queue.shift();
      if (!word) break;
      const entry = await fetchEntry(api, l2, word.id);
      if (entry && !signal.aborted) {
        entries.set(word.id, entry);
        publish(new Map(entries));
      }
    }
  }
  await Promise.all([worker(), worker()]);
}
