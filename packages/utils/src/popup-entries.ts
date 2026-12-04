/**
 * Entry-list assembly for the token popup dictionary (SPEC-125).
 *
 * A tapped token is looked up through its lemma (the dictionary form), because
 * most taps are inflections ("manges" → "manger"). But a surface form can also
 * be its OWN dictionary head with a different sense: French "liasse" (noun —
 * a wad/bundle of notes) is also the imperfect subjunctive of "lier" (to link),
 * and the lemmatizer only reports the verb. The popup therefore also looks up
 * the clicked surface form and appends whatever it returns.
 *
 * The merge is deliberately dumb: primary (lemma) entries first — that is the
 * order the popup has always shown — then the surface form's own entries,
 * deduplicated by entry id so an entry that is both (e.g. a surface form that
 * IS its lemma) never renders twice. Ordering is not "best sense first": the
 * surface lookup is exact-head only, so for a common homograph the appended
 * cards can include letter-name or form-of entries. Keeping them after the
 * lemma's cards preserves today's leading card for every word.
 */

import type { DictionaryEntry } from '@langplayer/shared';

/**
 * Concatenate the popup's primary (lemma-derived) entries with the clicked
 * surface form's own entries, deduplicated by id.
 *
 * Entries without an id are always kept (there is nothing to dedupe on) and
 * their relative order is preserved.
 */
export function mergePopupEntries(
  primary: readonly DictionaryEntry[],
  surfaceEntries: readonly DictionaryEntry[] | null | undefined,
): DictionaryEntry[] {
  if (!surfaceEntries || surfaceEntries.length === 0) return [...primary];

  const seen = new Set<string>();
  const merged: DictionaryEntry[] = [];
  for (const entry of [...primary, ...surfaceEntries]) {
    if (!entry) continue;
    if (entry.id) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
    }
    merged.push(entry);
  }
  return merged;
}
