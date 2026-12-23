'use client';

import { useEffect, useState } from 'react';
import type { DictionaryEntry } from '@langplayer/shared';
import { matchingPopupSavedWords, matchesPopupSavedId, cachedPopupSavedEntry, type PopupSavedWord } from './popup-saved-entries';

/** Recover already-saved missing entries by ID; never mutate saved words and
 * never replace an original entry with a text-search or generated candidate. */
export function usePopupSavedEntries(
  words: readonly PopupSavedWord[], surface: string, l2: string, l1: string,
  current: readonly DictionaryEntry[], ready: boolean,
  fetchEntry: (word: PopupSavedWord, signal: AbortSignal) => Promise<DictionaryEntry | undefined>,
): { entries: DictionaryEntry[]; pending: boolean } {
  const matched = matchingPopupSavedWords(words, surface, l2);
  const missing = matched.filter(word => !current.some(entry => matchesPopupSavedId(word, entry, l2)));
  const cached = missing.flatMap(word => {
    const entry = cachedPopupSavedEntry(word, l2, l1);
    return entry ? [entry] : [];
  });
  const unresolved = missing.filter(word => !cached.some(entry => matchesPopupSavedId(word, entry, l2)));
  const scope = JSON.stringify([l2, l1, surface, matched.map(word => word.id)]);
  const requestKey = JSON.stringify(unresolved.map(word => word.id));
  const [loaded, setLoaded] = useState<{ scope: string; requestKey: string; entries: DictionaryEntry[] } | null>(null);
  useEffect(() => {
    if (!ready || !unresolved.length) return;
    const controller = new AbortController();
    void Promise.all(unresolved.map(async word => {
      const candidate = await fetchEntry(word, controller.signal).catch(() => undefined);
      if (controller.signal.aborted || !matchesPopupSavedId(word, candidate, l2)) return undefined;
      return candidate;
    })).then(entries => {
      if (!controller.signal.aborted) setLoaded({ scope, requestKey, entries: entries.filter((entry): entry is DictionaryEntry => !!entry) });
    });
    return () => controller.abort();
    // The scope/request IDs are stable across unrelated renders or form arrays.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, requestKey, ready, fetchEntry]);
  const fetched = loaded?.scope === scope ? loaded.entries : [];
  return {
    entries: [...cached, ...fetched.filter(entry => missing.some(word => matchesPopupSavedId(word, entry, l2)) &&
      !cached.some(candidate => candidate.id === entry.id))],
    pending: ready && unresolved.length > 0 && (loaded?.scope !== scope || loaded.requestKey !== requestKey),
  };
}
