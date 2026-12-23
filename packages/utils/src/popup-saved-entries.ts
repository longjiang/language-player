import { decomposeWordId, isSameEntryId, resolveSavedEntrySnapshot, type DictionaryEntry, type SavedEntrySnapshot } from '@langplayer/shared';
import { getCachedEntries, getCachedEntryById, getL1CachedEntry } from './dictionary-cache';
import { isExactPopupHead } from './popup-entries';

export interface PopupSavedWord {
  id: string;
  forms?: readonly string[];
  head?: string;
  context?: { form?: string };
  instances?: readonly { form?: string; context?: { form?: string } }[];
  entrySnapshot?: SavedEntrySnapshot;
  canonicalEntry?: DictionaryEntry;
  canonicalEntryL1?: string;
}

/** Match recorded forms and actual saved occurrences, not substrings or an
 * AI-generated spelling guess. The same form may have several saved senses. */
export function matchingPopupSavedWords<T extends PopupSavedWord>(words: readonly T[], surface: string, l2: string): T[] {
  if (!surface.trim()) return [];
  return words.filter(word => [
    ...(word.forms ?? []), word.head, word.context?.form,
    word.entrySnapshot?.entry.head, word.canonicalEntry?.head,
    ...(word.instances ?? []).flatMap(instance => [instance.form, instance.context?.form]),
  ].some(form => typeof form === 'string' && isExactPopupHead(surface, form, l2)));
}

export function matchesPopupSavedId(word: PopupSavedWord, entry: DictionaryEntry | undefined, l2: string): entry is DictionaryEntry {
  return !!entry?.head && isSameEntryId(word.id, entry.id, l2);
}

export function cachedPopupSavedEntry(word: PopupSavedWord, l2: string, l1: string): DictionaryEntry | undefined {
  const snapshot = resolveSavedEntrySnapshot(word.id, l2, word.entrySnapshot);
  if (snapshot?.l1 === l1) return snapshot.entry;
  if (word.canonicalEntryL1 === l1 && matchesPopupSavedId(word, word.canonicalEntry, l2)) return word.canonicalEntry;
  const ids = [word.id, decomposeWordId(word.id, l2)?.id].filter((id): id is string => !!id);
  const candidates = ids.flatMap(id => [getL1CachedEntry(l2, l1, id), ...(l1 === 'en' ? [getCachedEntryById(l2, id)] : [])]);
  if (l1 === 'en') {
    for (const form of word.forms ?? []) candidates.push(...(getCachedEntries(l2, form) ?? []));
  }
  return candidates.find(entry => matchesPopupSavedId(word, entry, l2));
}

