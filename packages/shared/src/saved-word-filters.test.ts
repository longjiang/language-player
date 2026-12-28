import { describe, expect, it } from 'vitest';
import type { DictionaryEntry } from './types';
import { EMPTY_SAVED_WORD_FILTERS, hasSavedWordFilters, matchSavedWordFilters, savedWordLevelOptions, projectSavedWordFilterPage, SAVED_WORD_UNKNOWN_LEVEL, SAVED_WORD_UNKNOWN_POS, SAVED_WORD_FILTER_PAGE, SAVED_WORD_FILTER_BATCH } from './saved-word-filters';

const now = new Date(2026, 11, 27, 15);
const today = new Date(2026, 11, 27, 0, 5).getTime();
const older = new Date(2026, 11, 21, 23).getTime();
const entry = { part_of_speech: 'adj', levels: [{ scale: 'cefr', value: 'B2', numeric: 5 }] } as DictionaryEntry;
const filter = (params: Partial<typeof EMPTY_SAVED_WORD_FILTERS>, date = today, e?: DictionaryEntry) =>
  matchSavedWordFilters({ ...EMPTY_SAVED_WORD_FILTERS, ...params }, 'es', date, e, now);

describe('saved-word metadata filters', () => {
  it('maps actual short dictionary POS tags including Spanish det',()=>{
    expect(filter({pos:'determiner'},today,{...entry,part_of_speech:'det'}).matches).toBe(true);
    expect(filter({pos:'other'},today,{...entry,part_of_speech:'det'}).matches).toBe(false);
    expect(filter({pos:'conjunction'},today,{...entry,part_of_speech:'conj'}).matches).toBe(true);
  });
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
  it('excludes unresolved metadata rows and still excludes known date mismatches', () => {
    expect(filter({ pos: 'noun' })).toEqual({ matches: false, unknown: true });
    expect(filter({ pos: 'noun', date: 'earlier' })).toEqual({ matches: false, unknown: false });
    expect(filter({ pos: 'noun', level: 'CEFR A1' }, today, { ...entry, part_of_speech: undefined })).toEqual({ matches: false, unknown: false });
  });
  it('distinguishes genuinely absent level from unmounted/unavailable metadata', () => {
    const unknown = { level: SAVED_WORD_UNKNOWN_LEVEL };
    expect(filter(unknown, today, { ...entry, levels: null })).toEqual({ matches: true, unknown: false });
    expect(filter(unknown, today, { ...entry, levels: [] })).toEqual({ matches: true, unknown: false });
    expect(filter(unknown, today, entry).matches).toBe(false);
    expect(filter(unknown).matches).toBe(false);
    expect(filter({ level: 'CEFR B2' }, today, { ...entry, levels: null }).matches).toBe(false);
  });
  it('requires confirmed absence for Unknown POS and intersects it with level/date', () => {
    const unknown = { pos: SAVED_WORD_UNKNOWN_POS };
    expect(filter(unknown, today, { ...entry, part_of_speech: null })).toEqual({ matches: true, unknown: false });
    expect(filter(unknown, today, { ...entry, part_of_speech: '  ' })).toEqual({ matches: true, unknown: false });
    expect(filter(unknown, today, entry).matches).toBe(false);
    expect(filter(unknown, today, { ...entry, part_of_speech: 'other' }).matches).toBe(false);
    expect(filter(unknown).matches).toBe(false);
    expect(filter({ pos: 'noun' }, today, { ...entry, part_of_speech: null }).matches).toBe(false);
    expect(filter({ ...unknown, level: SAVED_WORD_UNKNOWN_LEVEL }, today, { ...entry, part_of_speech: null }).matches).toBe(false);
    expect(filter({ ...unknown, level: SAVED_WORD_UNKNOWN_LEVEL }, today, { ...entry, part_of_speech: null, levels: null }).matches).toBe(true);
    expect(filter({ ...unknown, date: 'earlier' }, today, { ...entry, part_of_speech: null }).matches).toBe(false);
  });
  it('uses local calendar day boundaries for saved date presets', () => {
    expect(filter({ date: 'today' }, older).matches).toBe(false);
    expect(filter({ date: 'earlier' }, older).matches).toBe(true);
    expect(filter({ date: '7' }, older).matches).toBe(true);
    expect(filter({ date: '7' }, new Date(2026, 11, 20, 23, 59).getTime()).matches).toBe(false);
  });
});

describe('matching pages across the full saved roster', () => {
  const roster = Array.from({ length: 160 }, (_, i) => ({ id: String(i), date: today }));
  const unknown = { ...EMPTY_SAVED_WORD_FILTERS, level: SAVED_WORD_UNKNOWN_LEVEL };
  const resolved = new Map<string, DictionaryEntry | null>();
  const getPage = (limit = SAVED_WORD_FILTER_PAGE, filters = unknown) => projectSavedWordFilterPage(
    roster, filters, 'es', w => resolved.get(w.id), w => w.date, limit, SAVED_WORD_FILTER_BATCH, now,
  );
  it('requests bounded successive batches, finds rare later matches, and retains stable order', () => {
    resolved.clear();
    let page = getPage();
    expect(page.words).toHaveLength(0);
    expect(page.pending).toHaveLength(SAVED_WORD_FILTER_BATCH);
    expect(page.hasMore).toBe(true);
    let batches = 0;
    while (page.pending.length) {
      expect(page.pending.length).toBeLessThanOrEqual(SAVED_WORD_FILTER_BATCH);
      for (const w of page.pending) resolved.set(w.id, Number(w.id) >= 80 ? { ...entry, levels: null } : entry);
      page = getPage();
      expect(++batches).toBeLessThan(20);
    }
    expect(page.words.map(w => Number(w.id))).toEqual(Array.from({ length: 48 }, (_, i) => i + 80));
    expect(page.hasMore).toBe(true);
    page = getPage(96);
    while (page.pending.length) {
      for (const w of page.pending) resolved.set(w.id, { ...entry, levels: null });
      page = getPage(96);
    }
    expect(page.words).toHaveLength(80);
    expect(page.hasMore).toBe(false);
    expect(page.words.at(-1)?.id).toBe('159');
    // Reset / switch criteria does not retain the old matching-page cap.
    expect(getPage(48, EMPTY_SAVED_WORD_FILTERS).words).toHaveLength(160);
    expect(getPage(48, { ...unknown, level: 'CEFR B2' }).words.map(w => w.id)).toEqual(roster.slice(0, 48).map(w => w.id));
    expect(getPage(48, { ...unknown, date: 'earlier' }).words).toHaveLength(0);
  });
  it('finds a rare POS intersection beyond the first known level batch', () => {
    resolved.clear();
    for (const w of roster) resolved.set(w.id, { ...entry, part_of_speech: Number(w.id) === 135 ? 'noun' : 'adjective', levels: null });
    const page = getPage(48, { ...unknown, pos: 'noun' });
    expect(page.words.map(w => w.id)).toEqual(['135']);
    expect(page.hasMore).toBe(false);
  });
  it('scans rare Unknown POS across pages without requiring a level criterion', () => {
    resolved.clear();
    const posUnknown = { ...EMPTY_SAVED_WORD_FILTERS, pos: SAVED_WORD_UNKNOWN_POS };
    let page = getPage(48, posUnknown);
    expect(page.pending).toHaveLength(16);
    let batches = 0;
    while (page.pending.length) {
      for (const w of page.pending) resolved.set(w.id, Number(w.id) >= 155 ? null : Number(w.id) >= 80 ? { ...entry, part_of_speech: null } : entry);
      page = getPage(48, posUnknown);
      expect(++batches).toBeLessThan(20);
    }
    expect(page.words.map(w => Number(w.id))).toEqual(Array.from({ length: 48 }, (_, i) => i + 80));
    page = getPage(96, posUnknown);
    while (page.pending.length) {
      for (const w of page.pending) resolved.set(w.id, Number(w.id) >= 155 ? null : { ...entry, part_of_speech: null });
      page = getPage(96, posUnknown);
    }
    expect(page.words).toHaveLength(75);
    expect(page.unavailableCount).toBe(5);
    expect(page.hasMore).toBe(false);
    expect(getPage(48, { ...posUnknown, pos: 'adjective' }).words.map(w => w.id)).toEqual(roster.slice(0, 48).map(w => w.id));
  });
  it('never reports unresolved records as Unknown, and does not scan beyond a known nonmatch date', () => {
    resolved.clear();
    for (const w of roster) resolved.set(w.id, null);
    const page = getPage();
    expect(page.words).toHaveLength(0);
    expect(page.pending).toHaveLength(0);
    expect(page.unavailableCount).toBe(160);
    expect(page.hasMore).toBe(false);
    resolved.clear();
    const noDateMatches = getPage(48, { ...unknown, date: 'earlier' });
    expect(noDateMatches.pending).toHaveLength(0);
    expect(noDateMatches.hasMore).toBe(false);
  });
});
