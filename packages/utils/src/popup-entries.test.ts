import { describe, expect, it } from 'vitest';
import type { DictionaryEntry } from '@langplayer/shared';
import { mergePopupEntries } from './popup-entries';

function entry(id: string | null, head: string, partOfSpeech = 'noun'): DictionaryEntry {
  return {
    kind: 'dictionary',
    id: id ?? undefined,
    head,
    part_of_speech: partOfSpeech,
    dictionary: { id: 'wiktionary', name: 'Wiktionary', version: '2021' },
    match_type: 'exact',
    definitions: [{ text: 'def', l1: [] }],
    source: 'wiktionary',
  } as unknown as DictionaryEntry;
}

describe('mergePopupEntries', () => {
  it('returns the primary entries when the surface form has none', () => {
    const lemma = [entry('lier-1', 'lier', 'verb')];
    expect(mergePopupEntries(lemma, [])).toEqual(lemma);
    expect(mergePopupEntries(lemma, null)).toEqual(lemma);
    expect(mergePopupEntries(lemma, undefined)).toEqual(lemma);
  });

  it('keeps the lemma entries first and appends the surface form entries (SPEC-125)', () => {
    // French "liasse": the lemma lookup resolves to "lier" (verb); the clicked
    // surface form is its own noun head, a different sense.
    const lemma = [entry('w1592463628', 'lier', 'verb')];
    const surface = [
      entry('w2168170835', 'liasse', 'noun'),
      entry('w1131297675', 'liasse', 'verb'),
    ];
    const merged = mergePopupEntries(lemma, surface);
    expect(merged.map((e) => e.id)).toEqual([
      'w1592463628',
      'w2168170835',
      'w1131297675',
    ]);
  });

  it('deduplicates by entry id across both lists', () => {
    const shared = entry('same', 'liasse');
    const merged = mergePopupEntries([shared, entry('a', 'lier')], [shared, entry('b', 'liasse')]);
    expect(merged.map((e) => e.id)).toEqual(['same', 'a', 'b']);
  });

  it('keeps entries without an id, even when duplicates', () => {
    const merged = mergePopupEntries([entry(null, 'lier')], [entry(null, 'liasse')]);
    expect(merged.map((e) => e.head)).toEqual(['lier', 'liasse']);
  });

  it('does not mutate its inputs', () => {
    const lemma = [entry('a', 'lier')];
    const surface = [entry('b', 'liasse')];
    mergePopupEntries(lemma, surface);
    expect(lemma.map((e) => e.id)).toEqual(['a']);
    expect(surface.map((e) => e.id)).toEqual(['b']);
  });
});
