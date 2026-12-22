import { describe, expect, it } from 'vitest';
import { mergeSubsSearchCategories, subsSearchAdvancedScope, toggleAllSubsSearchOptions, isSubsSearchOptionChecked, toggleSubsSearchOption, subsSearchHanForms, subsSearchFormOptions, subsSearchFormGroupChecked, toggleSubsSearchFormGroup, commitSubsSearchForms } from './subs-search-advanced';

describe('advanced subtitle-search checklists (both apps)', () => {
  it('distinguishes unrestricted, none and individual selection', () => {
    expect(toggleAllSubsSearchOptions(null)).toEqual([]);
    expect(toggleAllSubsSearchOptions([])).toBeNull();
    const available = [3, 12, 15];
    expect(available.every(id => isSubsSearchOptionChecked(null, id))).toBe(true);
    expect(available.some(id => isSubsSearchOptionChecked([], id))).toBe(false);
    const afterDeselect = toggleSubsSearchOption(null, 12, available);
    expect(afterDeselect).toEqual([3, 15]);
    expect(isSubsSearchOptionChecked(afterDeselect, 12)).toBe(false);
    expect(isSubsSearchOptionChecked(afterDeselect, 3)).toBe(true);
    expect(toggleSubsSearchOption(afterDeselect, 12, available)).toBeNull();
    expect(toggleSubsSearchOption([], 12, available)).toEqual([12]);
    expect(toggleSubsSearchOption([12], 3, available)).toEqual([3, 12]);
    expect(toggleSubsSearchOption([12], 12, available)).toEqual([]);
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


describe('script variants are not conjugations', () => {
  const entry = {head:'感觉', alternate:'感覺', han_script:{simplified:'感觉',traditional:'感覺'}};
  const pair = subsSearchHanForms(entry, 'zh');
  it('uses canonical Mandarin and Cantonese ordering when script metadata is missing', () => {
    expect(subsSearchHanForms({head:'感觉', alternate:'感覺'}, 'zh')).toEqual(pair);
    expect(subsSearchHanForms({head:'感覺', alternate:'感觉'}, 'yue')).toEqual(pair);
    expect(subsSearchHanForms({head:'osetiti', alternate:'осетити'}, 'sr')).toEqual({});
  });
  it('keeps both literal spellings and mirrors the preferred head without a fake conjugation group', () => {
    const args = [['感觉', '感覺'], '感觉', null, ['感覺'], ['感觉', '感覺'], pair, ['感覺']] as const;
    const traditional = subsSearchFormOptions(...args, true);
    const simplified = subsSearchFormOptions(...args, false);
    expect(traditional.map(group => group.key)).toEqual(['all', 'head', 'writing']);
    expect(traditional[0]?.terms).toEqual(['感觉', '感覺']);
    expect(traditional[1]?.terms).toEqual(['感覺']);
    expect(simplified[1]?.terms).toEqual(['感觉']);
    expect(traditional[2]?.termScriptLabelKeys).toEqual({'感觉':['setting.simplified'],'感覺':['setting.traditional']});
    expect(toggleSubsSearchFormGroup(traditional[0]!.terms,['感觉'])).toEqual(['感覺']);
    expect(subsSearchFormGroupChecked(['感覺'], traditional[1]!.terms)).toBe(true);
    expect(subsSearchFormGroupChecked(['感覺'], traditional[2]!.terms)).toBe('mixed');
  });
  it('separates unknown corpus discoveries from real inflections and recognizes same-form scripts once', () => {
    const options = subsSearchFormOptions(['感觉', '感覺', '感觸'], '感觉', null, [], ['感觉','感覺'], pair, ['感覺','感觸']);
    expect(options.find(group=>group.key==='inflected')).toBeUndefined();
    expect(options.find(group=>group.key==='other')?.terms).toEqual(['感觸']);
    const identical = subsSearchFormOptions(['人'], '人', null, ['人'], ['人'], {simplified:'人',traditional:'人'});
    expect(identical[0]?.terms).toEqual(['人']);
    expect(identical.map(group=>group.key)).toEqual(['all','head']);
  });
  it('keeps explicit simplified/traditional selection in separate result cache scopes', () => {
    const both = subsSearchAdvancedScope('zh:感觉', null, null, '', 50, null);
    const simplified = subsSearchAdvancedScope('zh:感觉', null, null, '', 50, ['感觉']);
    const traditional = subsSearchAdvancedScope('zh:感觉', null, null, '', 50, ['感覺']);
    expect(new Set([both.scope,simplified.scope,traditional.scope]).size).toBe(3);
  });
});
