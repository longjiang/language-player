import { WORD_LIST_POS_KEYS, findSavedEntryId } from '@langplayer/shared';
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

const POPUP_POS_ALIASES: Record<string, string> = {
  intj: 'interjection', adj: 'adjective', adv: 'adverb', conj: 'conjunction', pron: 'pronoun',
};

/** Use the same written, localized POS label in popup tabs and definition groups. */
export function popupPartOfSpeech(
  value: string | null | undefined,
  t: (key: string, values?: Record<string, string>) => string,
): string | undefined {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return undefined;
  const key = raw.toLowerCase().replace(/ /g, '_');
  const pos = WORD_LIST_POS_KEYS.find(candidate => candidate === (POPUP_POS_ALIASES[key] ?? key));
  return pos ? t('pos.inline_' + pos) : raw;
}

// SPEC-148. Identity stays independent of the localized text and of late
// results in other groups. No-ID results remain individually selectable.
export function popupChoices(
  entries: readonly DictionaryEntry[],
  t: (key: string, values?: Record<string, string>) => string,
) {
  return entries.map((entry, index) => {
    const pos = popupPartOfSpeech(entry.part_of_speech, t);
    // Reuse the catalog's localized parenthesized pair, including CJK spacing.
    const label = pos ? t('level.label', {
      levelName: entry.head,
      examLevelName: pos,
    }) : entry.head;
    return { entry, label, key: entry.id || `missing:${index}:${entry.head}` };
  });
}

export interface PopupDefinitionRun {
  text: string;
  number?: true;
}

/** Compact inline formatting; the visible flow and its ruler use the same runs. */
export function popupDefinitionRuns(definitions: readonly string[]): PopupDefinitionRun[] {
  return definitions.flatMap((text, i) => {
    if (definitions.length === 1) return [{ text }];
    return [
      ...(i ? [{ text: '\u2002' }] : []),
      { text: `${i + 1}\u00a0`, number: true as const },
      { text },
    ];
  });
}

/** Measure and display a UTF-16 prefix without leaving an orphaned number. */
export function clipPopupDefinitionRuns(runs: readonly PopupDefinitionRun[], length: number): PopupDefinitionRun[] {
  const clipped: PopupDefinitionRun[] = [];
  let remaining = length;
  for (const run of runs) {
    if (remaining <= 0) break;
    clipped.push({ ...run, text: run.text.slice(0, remaining) });
    remaining -= run.text.length;
  }
  if (clipped.at(-1)?.number) clipped.pop();
  const last = clipped.at(-1);
  if (last) last.text = last.text.trimEnd();
  return clipped;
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

/** Explicit selection or merged multiword token: a whole-form card outranks
 * components/canonical guesses but does not discard other entries or IDs. */
export function prioritizePopupSelection(entries: readonly DictionaryEntry[], surface: string, locale: string, explicitSelection = false): DictionaryEntry[] {
  if (!explicitSelection && !/\s/u.test(surface.trim())) return [...entries];
  const normalized = (text:string) => text.trim().replace(/\s+/gu, ' ');
  const exact = (entry:DictionaryEntry) => isExactPopupHead(normalized(surface), normalized(entry.head), locale);
  return [...entries.filter(exact), ...entries.filter(entry=>!exact(entry))];
}

/** Rank saved entries ahead of unsaved entries without losing alternatives.
 * The bookmark's persisted-ID resolver (not the headword) defines a save.
 * Explicit range lookups retain the whole-form ordering specified in SPEC-132.
 */
export function prioritizeSavedPopupEntries(
  entries: readonly DictionaryEntry[], saved: readonly { id: string }[],
  surface: string, locale: string, explicitSelection = false,
): DictionaryEntry[] {
  const ranked = prioritizePopupSelection(entries, surface, locale, explicitSelection);
  if (!saved.length) return ranked;
  const savedEntries: DictionaryEntry[] = [];
  const unsavedEntries: DictionaryEntry[] = [];
  for (const entry of ranked) {
    (entry.id && findSavedEntryId(saved, entry.id, locale) ? savedEntries : unsavedEntries).push(entry);
  }
  const ordered = [...savedEntries, ...unsavedEntries];
  return explicitSelection ? prioritizePopupSelection(ordered, surface, locale, true) : ordered;
}
