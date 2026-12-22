import { describe, it, expect } from 'vitest';
import { isSameEntryId, decomposeWordId, createSavedEntrySnapshot, resolveSavedEntrySnapshot, findSavedEntryId, type DictionaryEntry } from '@langplayer/shared';

describe('word-id-resolver (SPEC-066 saved-entry matching)', () => {
  it('matches identical ids directly', () => {
    expect(isSameEntryId('93628', '93628', 'ja')).toBe(true);
    expect(isSameEntryId('llm-ja-abc123', 'llm-ja-abc123', 'ja')).toBe(true);
  });

  it('matches the scoped form of an llm-prefixed saved id', () => {
    expect(isSameEntryId('llm-ja-abc123', 'ja-abc123', 'ja')).toBe(true);
  });

  it('recognizes the actual scoped Spanish LLM hash without a prefix', () => {
    expect(decomposeWordId('es-d93278563e48', 'es')).toEqual({ dict: 'llm', id: 'es-d93278563e48' });
    expect(isSameEntryId('es-d93278563e48', 'llm-es-d93278563e48', 'es')).toBe(true);
    expect(isSameEntryId('es-d93278563e48', 'es-d93278563e49', 'es')).toBe(false);
    expect(decomposeWordId('ja-d93278563e48', 'es')).toBeNull();
  });

  it('rejects different entries', () => {
    expect(isSameEntryId('llm-ja-abc123', 'llm-ja-other', 'ja')).toBe(false);
    expect(isSameEntryId('93628', '93629', 'ja')).toBe(false);
    expect(isSameEntryId('93628', undefined, 'ja')).toBe(false);
  });

  it('decomposes llm ids for the /dictionary/entry endpoint', () => {
    expect(decomposeWordId('llm-ja-abc123', 'ja')).toEqual({ dict: 'llm', id: 'ja-abc123' });
  });
});

describe('durable AI entry snapshot', () => {
  const id = 'es-d93278563e48';
  const entry = {
    kind: 'llm', id, head: 'fincada', definitions: ['feminine past participle of fincar'],
    dictionary: { id: 'llm', name: 'AI-Generated', version: 'deepseek-v4-flash' },
    part_of_speech: 'adjective', match_type: 'llm', contextSentence: 'private context',
    pronunciation: '', levels: [{ scale: 'cefr', value: 'C1', numeric: 5 }],
  } as unknown as DictionaryEntry;

  it('round-trips original definition and normalizes to the existing saved ID', () => {
    const savedId = 'llm-' + id;
    const snapshot = createSavedEntrySnapshot(savedId, 'es', 'en', entry);
    expect(snapshot?.entry.id).toBe(savedId);
    expect(snapshot?.entry.definitions).toEqual(entry.definitions);
    expect(JSON.stringify(snapshot)).not.toContain('private context');
    expect(resolveSavedEntrySnapshot(savedId, 'es', JSON.parse(JSON.stringify(snapshot)))).toEqual(snapshot);
    const recovered = createSavedEntrySnapshot(savedId, 'es', 'en', entry, true);
    expect(resolveSavedEntrySnapshot(savedId, 'es', recovered)?.recovered).toBe(true);
  });

  it('retains original L1 rather than falsely identifying the fallback as another language', () => {
    const snapshot = createSavedEntrySnapshot(id, 'es', 'en', entry);
    expect(resolveSavedEntrySnapshot(id, 'es', snapshot)?.l1).toBe('en');
    const french = createSavedEntrySnapshot(id, 'es', 'fr', { ...entry, definitions: ['fondée'] });
    expect(french?.l1).toBe('fr');
    expect(french?.entry.id).toBe(id);
  });

  it('rejects another generated hash, non-LLM entries, and empty definitions', () => {
    expect(createSavedEntrySnapshot('es-d93278563e49', 'es', 'en', entry)).toBeUndefined();
    expect(createSavedEntrySnapshot(id, 'es', 'en', { ...entry, dictionary: { id: 'wiktionary', name: 'Wiktionary', version: '' } })).toBeUndefined();
    expect(createSavedEntrySnapshot(id, 'es', 'en', { ...entry, definitions: [] })).toBeUndefined();
    expect(createSavedEntrySnapshot(id, 'fr', 'en', entry)).toBeUndefined();
  });
});

it('removes the real legacy saved ID rather than an alias or another sense', () => {
  const scoped = 'es-d93278563e48';
  const legacy = 'llm-' + scoped;
  const other = 'llm-es-d93278563e49';
  expect(findSavedEntryId([{ id: other }, { id: legacy }], scoped, 'es')).toBe(legacy);
  expect(findSavedEntryId([{ id: legacy }, { id: scoped }], scoped, 'es')).toBe(scoped);
  expect(findSavedEntryId([{ id: other }], scoped, 'es')).toBeUndefined();
});
