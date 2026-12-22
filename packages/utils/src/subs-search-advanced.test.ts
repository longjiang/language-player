import { describe, expect, it } from 'vitest';
import { mergeSubsSearchCategories, subsSearchAdvancedScope, toggleAllSubsSearchOptions, toggleSubsSearchOption, subsSearchFormOptions, subsSearchFormGroupChecked, toggleSubsSearchFormGroup, commitSubsSearchForms } from './subs-search-advanced';

describe('advanced subtitle-search checklists (both apps)', () => {
  it('distinguishes unrestricted, none and individual selection', () => {
    expect(toggleAllSubsSearchOptions(null)).toEqual([]);
    expect(toggleAllSubsSearchOptions([])).toBeNull();
    expect(toggleSubsSearchOption(null, 12)).toEqual([12]);
    expect(toggleSubsSearchOption([12], 3)).toEqual([3, 12]);
    expect(toggleSubsSearchOption([12], 12)).toEqual([]);
    expect(toggleAllSubsSearchOptions([12])).toBeNull();
  });

  it('never substitutes an unrestricted request for an explicitly empty selection', () => {
    const unrestricted = subsSearchAdvancedScope('es:noticia', null, null, '', 50);
    const none = subsSearchAdvancedScope('es:noticia', [], null, '', 50);
    const filtered = subsSearchAdvancedScope('es:noticia', [25, 10], [4], 'malo', 50);
    expect(unrestricted.empty).toBe(false);
    expect(none.empty).toBe(true);
    expect(subsSearchAdvancedScope('es:noticia', null, [], '', 50).empty).toBe(true);
    expect(none.scope).not.toBe(unrestricted.scope);
    expect(filtered).toMatchObject({ categoryQuery: '10,25', tvShowQuery: '4', empty: false });
    expect(filtered.scope).not.toBe(unrestricted.scope);
    expect(filtered.scope).toBe(subsSearchAdvancedScope('es:noticia', [10, 25], [4], 'malo', 50).scope);
    expect(subsSearchAdvancedScope('es:noticia', null, null, 'malo', 50).scope).not.toBe(unrestricted.scope);
    expect(subsSearchAdvancedScope('es:noticia', null, null, '', 500).scope).not.toBe(unrestricted.scope);
    expect(subsSearchAdvancedScope('fr:nouvelle', null, null, '', 50).scope).not.toBe(unrestricted.scope);
  });

  it('preserves previously observed category options through a narrow or empty pool', () => {
    const options = mergeSubsSearchCategories([], [{ category: 10 }, { category: 25 }, { category: 25 }, {}]);
    expect(options).toEqual([{ id: 25, count: 2 }, { id: 10, count: 1 }]);
    expect(mergeSubsSearchCategories(options, [{ category: 10 }])).toEqual(options);
    expect(mergeSubsSearchCategories(options, [])).toEqual(options);
  });
});


describe('actual form checklists', () => {
  const options = subsSearchFormOptions(['pasar', 'pasó'], 'pasar', null, ['pasar', 'pasó', 'pasaré', 'pasaría', 'pasaré']);
  const all = options[0]!.terms;
  const conjugations = options.find(option => option.key === 'inflected')!.terms;
  it('retains existing raw written variants even when optimized out of the query', () => {
    const options = subsSearchFormOptions(['語'], '語', 'ご', [], ['語', '言語', 'ご']);
    expect(options[0]?.terms).toEqual(['語', '言語', 'ご']);
    expect(options.find(option => option.key === 'kana')?.terms).toEqual(['ご']);
  });
  it('counts unique actual terms rather than hiding unrequested inflections', () => {
    expect(all).toEqual(['pasar', 'pasó', 'pasaré', 'pasaría']);
    expect(conjugations).toEqual(['pasó', 'pasaré', 'pasaría']);
    expect(commitSubsSearchForms(all, all)).toBeNull(); // use hidden optimized query
  });
  it('shares overlapping selections and applies chosen literal forms once', () => {
    expect(subsSearchFormGroupChecked(all, conjugations)).toBe(true);
    const none = toggleSubsSearchFormGroup(all, all);
    expect(none).toEqual([]);
    const one = toggleSubsSearchFormGroup(none, ['pasaré']);
    expect(subsSearchFormGroupChecked(one, all)).toBe('mixed');
    expect(subsSearchFormGroupChecked(one, conjugations)).toBe('mixed');
    expect(commitSubsSearchForms(one, all)).toEqual(['pasaré']);
    expect(toggleSubsSearchFormGroup(one, conjugations)).toEqual(['pasaré', 'pasó', 'pasaría']);
    expect(commitSubsSearchForms(none, all)).toEqual([]);
  });
});
