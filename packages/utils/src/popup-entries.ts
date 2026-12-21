import { WORD_LIST_POS_KEYS, posLabelKey } from '@langplayer/shared';
/**
 * Entry-list assembly for the token popup dictionary (SPEC-125, SPEC-132).
 *
 * A tapped token is looked up through its lemma (the dictionary form), because
 * most taps are inflections ("manges" → "manger"). But a token can carry MORE
 * THAN ONE lemma analysis, and each analysis is a different word: French
 * "fréquente" lemmatizes to both "fréquent" (adjective — frequent) and
 * "fréquenter" (verb — to frequent). A surface form can also be its OWN
 * dictionary head with a different sense: French "liasse" (noun — a
 * wad/bundle of notes) is also the imperfect subjunctive of "lier" (to link).
 *
 * So the popup looks up every lemma and then the clicked surface form, and
 * shows the resulting groups in that order: lemmas in the tokenizer's order
 * (the first is its primary analysis), surface last.
 *
 * The merge is deliberately dumb — group order is preserved and entries are
 * deduplicated by id, so an entry that appears in two groups (e.g. a surface
 * form that IS its lemma) never renders twice. It is not a "best sense first"
 * ranking: the appended groups are exact-head lookups, so a common homograph
 * can add form-of, letter-name or second-sense cards below the leading one.
 */

import type { DictionaryEntry, DictionaryLookupResponse } from '@langplayer/shared';

/**
 * Concatenate already-resolved entry groups in order, deduplicated by id.
 *
 * Each group is one lookup text — lemma[0], lemma[1], …, then the surface
 * form. Empty and null groups are skipped. Entries without an id are always
 * kept (there is nothing to dedupe on) with their relative order preserved.
 */
export function mergePopupEntryGroups(
  groups: readonly (readonly DictionaryEntry[] | null | undefined)[],
): DictionaryEntry[] {
  const seen = new Set<string>();
  const merged: DictionaryEntry[] = [];
  for (const group of groups) {
    if (!group) continue;
    for (const entry of group) {
      if (!entry) continue;
      if (entry.id) {
        if (seen.has(entry.id)) continue;
        seen.add(entry.id);
      }
      merged.push(entry);
    }
  }
  return merged;
}

/** Keep recovery scoped to this tap. Never mutate the tokenizer's analyses. */
export function popupLemmas(original: string[], recovery?: DictionaryLookupResponse['recovery']) {
  const heads = recovery?.lemmas;
  if (!heads?.[0]) return original;
  const rejected = recovery?.rejected && heads[0] !== original[0];
  return [...new Set([...heads, ...original].filter(h => !rejected || h !== original[0]))];
}

// SPEC-148. Identity stays independent of the localized text and of late
// results in other groups. No-ID results remain individually selectable.
export function popupChoices(
  entries: readonly DictionaryEntry[],
  t: (key: string, values?: Record<string, string>) => string,
) {
  return entries.map((entry, index) => {
    const raw = entry.part_of_speech?.trim();
    const aliases: Record<string, string> = { intj: 'interjection', adj: 'adjective', adv: 'adverb', conj: 'conjunction' };
    const key = raw?.toLowerCase().replace(/ /g, '_') ?? '';
    const pos = WORD_LIST_POS_KEYS.find(value => value === (aliases[key] ?? key));
    // Reuse the catalog's localized parenthesized pair, including CJK spacing.
    const label = raw ? t('level.label', {
      levelName: entry.head,
      examLevelName: pos ? t(posLabelKey(pos)) : raw,
    }) : entry.head;
    return { entry, label, key: entry.id || `missing:${index}:${entry.head}` };
  });
}

/** Flatten only one resolved exact head, ignoring case but not accents. */
export function isExactPopupHead(surface: string, head: string, locale: string): boolean {
  if (!surface?.trim() || !head?.trim()) return false;
  const normalize = (word: string) => {
    const trimmed = word.trim();
    try {
      return trimmed.toLocaleLowerCase(locale).normalize('NFC');
    } catch {
      return trimmed.toLowerCase().normalize('NFC');
    }
  };
  return normalize(surface) === normalize(head);
}
