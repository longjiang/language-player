import { describe, expect, it } from 'vitest';
import type { DictionaryEntry } from '@langplayer/shared';
import enLocale from '../../shared/locales/en.json';
import esLocale from '../../shared/locales/es.json';
import deLocale from '../../shared/locales/de.json';
import { mergePopupEntryGroups, popupLemmas, popupChoices, prioritizePopupSelection, prioritizeSavedPopupEntries, popupPartOfSpeech, popupDefinitionRuns, clipPopupDefinitionRuns, isExactPopupHead } from './popup-entries';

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

describe('mergePopupEntryGroups', () => {
  it('keeps lemma cards first and appends the surface form (SPEC-125)', () => {
    // French "liasse": the lemma lookup resolves to "lier" (verb); the clicked
    // surface form is its own noun head, a different sense.
    const merged = mergePopupEntryGroups([
      [entry('w1592463628', 'lier', 'verb')],
      [
        entry('w2168170835', 'liasse', 'noun'),
        entry('w1131297675', 'liasse', 'verb'),
      ],
    ]);
    expect(merged.map((e) => e.id)).toEqual([
      'w1592463628',
      'w2168170835',
      'w1131297675',
    ]);
  });

  it('keeps group order: lemma[0], lemma[1], surface (SPEC-132)', () => {
    // French "fréquente": the tokenizer reports two analyses, and both are
    // real words — "fréquent" (adjective) and "fréquenter" (verb). The popup
    // used to stop at the first group, so the verb was never shown.
    const groups = [
      [entry('w2033322249', 'fréquent', 'adj')],
      [entry('w752724218', 'fréquenter', 'verb')],
      [entry('w2760018035', 'fréquente', 'verb')],
    ];
    expect(mergePopupEntryGroups(groups).map((e) => e.id)).toEqual([
      'w2033322249',
      'w752724218',
      'w2760018035',
    ]);
  });

  it('skips null, undefined and empty groups', () => {
    const merged = mergePopupEntryGroups([
      null,
      undefined,
      [],
      [entry('a', 'fréquent', 'adj')],
      [],
      [entry('b', 'fréquenter', 'verb')],
    ]);
    expect(merged.map((e) => e.id)).toEqual(['a', 'b']);
  });

  it('deduplicates by entry id across every group, keeping the first occurrence', () => {
    const shared = entry('same', 'fréquenter', 'verb');
    const merged = mergePopupEntryGroups([
      [shared, entry('a', 'fréquent', 'adj')],
      [shared],
      [entry('same', 'fréquente', 'verb'), entry('b', 'fréquente', 'verb')],
    ]);
    expect(merged.map((e) => e.id)).toEqual(['same', 'a', 'b']);
    expect(merged[0]).toBe(shared);
  });

  it('keeps entries without an id', () => {
    const merged = mergePopupEntryGroups([
      [entry(null, 'fréquent', 'adj')],
      [entry(null, 'fréquenter', 'verb')],
    ]);
    expect(merged.map((e) => e.head)).toEqual(['fréquent', 'fréquenter']);
  });

  it('returns an empty list for no groups', () => {
    expect(mergePopupEntryGroups([])).toEqual([]);
  });

  it('does not mutate its inputs', () => {
    const first = [entry('a', 'fréquent', 'adj')];
    const second = [entry('b', 'fréquenter', 'verb')];
    mergePopupEntryGroups([first, second]);
    expect(first.map((e) => e.id)).toEqual(['a']);
    expect(second.map((e) => e.id)).toEqual(['b']);
  });
});

it('replaces only rejected proposals and preserves alternatives', () => {
  expect(popupLemmas(['embisteír', 'otro'], { rejected: true, lemmas: ['embestir', 'otro'] }))
    .toEqual(['embestir', 'otro']);
  expect(popupLemmas([], { rejected: true, lemmas: ['deshecho', 'deshacer'] }))
    .toEqual(['deshecho', 'deshacer']);
  expect(popupLemmas(['猫'], { rejected: true, lemmas: [] })).toEqual(['猫']);
  expect(popupLemmas(['猫'], { rejected: false, lemmas: ['猫'] })).toEqual(['猫']);
});

describe('popupChoices', () => {
  const t = (key: string, values?: Record<string, string>) =>
    values ? `${values.levelName} (${values.examLevelName})` : key.replace('pos.inline_', '');
  it('uses localized punctuation only with a part of speech', () => {
    const choices = popupChoices([entry('1', 'aire'), entry('2', 'aire', '')],
      (_, v) => v ? `${v.levelName}（${v.examLevelName}）` : '名词');
    expect(choices.map(c => c.label)).toEqual(['aire（名词）', 'aire']);
  });

  it('distinguishes homographs while keeping the selected key across translation', () => {
    const noun = { ...entry('a', 'aire'), definitions: ['wind'] };
    const other = { ...entry('b', 'aire', 'interjection'), definitions: ['go away'] };
    const choices = popupChoices([noun, other], t);
    expect(choices.map(c => c.label)).toEqual(['aire (noun)', 'aire (interjection)']);
    expect(popupChoices([{ ...other, definitions: ['fuera'] }], t)[0]?.key).toBe(choices[1]?.key);
  });

  it('preserves the casing supplied by the popup-specific translations', () => {
    for (const [locale, expected] of [[enLocale, 'verb'], [esLocale, 'verbo'], [deLocale, 'Verb']] as const) {
      const tInline = (key: string, values?: Record<string, string>) =>
        values ? values.levelName + ' (' + values.examLevelName + ')' : key === 'pos.inline_verb' ? locale.pos.inline_verb : key;
      expect(popupChoices([entry('verb', 'alentar', 'verb')], tInline)[0]?.label).toBe('alentar (' + expected + ')');
    }
    expect(enLocale.pos.verb).toBe('Verb');
  });

  it('shares a localized inline label with definition groups and preserves unknown labels', () => {
    const localized = (key: string) => key === 'pos.inline_pronoun' ? esLocale.pos.inline_pronoun : key;
    expect(popupPartOfSpeech(' pron ', localized)).toBe('pronombre');
    expect(popupPartOfSpeech('idiom', localized)).toBe('idiom');
    expect(popupPartOfSpeech(' ', localized)).toBeUndefined();
  });

  it('keeps distinct generated records and missing IDs', () => {
    const choices = popupChoices(['gen1', 'gen2', null, null].map(id => ({
      ...entry(id, 'siglo XVI'), definitions: ['16th century'],
    })), t);
    expect(choices.map(c => c.label)).toEqual(Array(4).fill('siglo XVI (noun)'));
    expect(new Set(choices.map(c => c.key)).size).toBe(4);
  });
});

describe('isExactPopupHead', () => {
  it('treats case and Unicode composition as presentation only', () => {
    expect(isExactPopupHead('Compañía', 'compañía'.normalize('NFD'), 'es')).toBe(true);
    expect(isExactPopupHead('İnsan', 'insan', 'tr')).toBe(true);
  });

  it('keeps inflections and distinct accent marks separate', () => {
    expect(isExactPopupHead('atenta', 'atento', 'es')).toBe(false);
    expect(isExactPopupHead('sí', 'si', 'es')).toBe(false);
    expect(isExactPopupHead('', '', 'es')).toBe(false);
  });
});


describe('popup definition runs', () => {
  it('preserves original punctuation while replacing number periods and separators', () => {
    expect(popupDefinitionRuns(['to treat', 'to address; handle'])).toEqual([
      { text: '1\u00a0', number: true },
      { text: 'to treat' },
      { text: '\u2002' },
      { text: '2\u00a0', number: true },
      { text: 'to address; handle' },
    ]);
    expect(popupDefinitionRuns(['to treat'])).toEqual([{ text: 'to treat' }]);
  });

  it('does not leave the next definition number dangling in a clipped preview', () => {
    const runs = popupDefinitionRuns(['to treat', 'to address']);
    const prefix = '1\u00a0to treat\u20022';
    expect(clipPopupDefinitionRuns(runs, prefix.length).map(run => run.text).join('')).toBe('1\u00a0to treat');
  });
});

describe('whole selection priority',()=>{
  it.each(['por mi cuenta','unos cuantos'])('promotes exact %s without dropping identities or fragment alternatives',surface=>{
    const fragment = entry('frag',surface.split(' ')[0]!);
    const exact = entry('saved-ai',surface,'determiner');
    const unrelated = entry('en','en','preposition');
    const alternative = entry('alt',surface.toUpperCase(),'adverb');
    const input = [unrelated,fragment,exact,alternative];
    expect(prioritizePopupSelection(input,surface,'es')).toEqual([exact,alternative,unrelated,fragment]);
    expect(prioritizePopupSelection(input,surface.replace(' ','\n'),'es',true)[0]).toBe(exact);
    expect(input[0]).toBe(unrelated);
  });
  it('preserves regular single-word lemma order',()=>{
    const first = entry('verb','lier','verb'), exact = entry('noun','liasse');
    expect(prioritizePopupSelection([first,exact],'liasse','fr')).toEqual([first,exact]);
  });
});

describe('saved popup entry priority', () => {
  it('promotes the saved noun of intrusa without promoting an unsaved homograph', () => {
    const exact = entry('intrusa-noun', 'intrusa');
    const adjective = entry('intruso-adj', 'intruso', 'adjective');
    const noun = entry('intruso-noun', 'intruso');
    const verb = entry('intrusar-verb', 'intrusar', 'verb');
    const entries = [exact, adjective, noun, verb];
    expect(prioritizeSavedPopupEntries(entries, [{ id: noun.id }], 'intrusa', 'es')).toEqual([noun, exact, adjective, verb]);
    expect(entries).toEqual([exact, adjective, noun, verb]);
  });
  it('uses saved LLM aliases and preserves relative order for multiple saved cards', () => {
    const first = entry('1', 'intrusa');
    const saved = entry('es-abc123', 'intruso');
    const saved2 = entry('3', 'intruso', 'adjective');
    expect(prioritizeSavedPopupEntries([first,saved,saved2],[{id:'llm-es-abc123'},{id:'3'}],'intrusa','es')).toEqual([saved,saved2,first]);
    expect(prioritizeSavedPopupEntries([first,saved,saved2],[],'intrusa','es')).toEqual([first,saved,saved2]);
  });
  it('does not displace an explicit whole-phrase selection with a saved component', () => {
    const fragment = entry('fragment', 'cuenta');
    const exact = entry('phrase', 'por mi cuenta');
    expect(prioritizeSavedPopupEntries([fragment,exact],[{id:'fragment'}],'por mi cuenta','es',true)).toEqual([exact,fragment]);
  });
});
