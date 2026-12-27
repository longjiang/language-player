import { describe, expect, it } from 'vitest';
import type { DictionaryEntry } from './types';
import { EMPTY_SAVED_WORD_FILTERS, hasSavedWordFilters, matchSavedWordFilters, savedWordLevelOptions } from './saved-word-filters';

const now = new Date(2026, 11, 27, 15);
const today = new Date(2026, 11, 27, 0, 5).getTime();
const older = new Date(2026, 11, 21, 23).getTime();
const entry = { part_of_speech: 'adj', levels: [{ scale: 'cefr', value: 'B2', numeric: 5 }] } as DictionaryEntry;
const filter = (params: Partial<typeof EMPTY_SAVED_WORD_FILTERS>, date = today, e?: DictionaryEntry) =>
  matchSavedWordFilters({ ...EMPTY_SAVED_WORD_FILTERS, ...params }, 'es', date, e, now);

describe('saved-word metadata filters', () => {
  it('keeps unfiltered rows and does not count unknown metadata without a filter', () => {
    expect(hasSavedWordFilters(EMPTY_SAVED_WORD_FILTERS)).toBe(false);
    expect(filter({})).toEqual({ matches: true, unknown: false });
  });
  it('matches normalized POS and levels and combines criteria', () => {
    const level = savedWordLevelOptions('es').find(x => x.endsWith('B2'))!;
    expect(filter({ pos: 'adjective', level, date: 'today' }, today, entry)).toEqual({ matches: true, unknown: false });
    expect(filter({ pos: 'noun', level }, today, entry).matches).toBe(false);
    expect(filter({ level: 'CEFR A1' }, today, entry).matches).toBe(false);
  });
  it('retains unresolved rows but still excludes known mismatches', () => {
    expect(filter({ pos: 'noun' })).toEqual({ matches: true, unknown: true });
    expect(filter({ pos: 'noun', date: 'earlier' })).toEqual({ matches: false, unknown: false });
    expect(filter({ pos: 'noun', level: 'CEFR A1' }, today, { ...entry, part_of_speech: undefined })).toEqual({ matches: false, unknown: false });
  });
  it('uses local calendar day boundaries for saved date presets', () => {
    expect(filter({ date: 'today' }, older).matches).toBe(false);
    expect(filter({ date: 'earlier' }, older).matches).toBe(true);
    expect(filter({ date: '7' }, older).matches).toBe(true);
    expect(filter({ date: '7' }, new Date(2026, 11, 20, 23, 59).getTime()).matches).toBe(false);
  });
});
