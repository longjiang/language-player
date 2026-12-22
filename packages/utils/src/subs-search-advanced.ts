/** null = unrestricted; [] = deliberately none, never an omitted API filter. */
export type SubsSearchSelection = number[] | null;

export function toggleAllSubsSearchOptions(previous: SubsSearchSelection): SubsSearchSelection {
  return previous === null ? [] : null;
}

/** Preserve the one-tap quick filter: from unrestricted, an ID includes only itself. */
export function toggleSubsSearchOption(previous: SubsSearchSelection, id: number): number[] {
  const selected = previous ?? [];
  return (selected.includes(id) ? selected.filter(value => value !== id) : [...selected, id]).sort((a, b) => a - b);
}

export function subsSearchAdvancedScope(owner: string, categories: SubsSearchSelection, shows: SubsSearchSelection, excludeTerms: string, limit: number) {
  return {
    empty: categories?.length === 0 || shows?.length === 0,
    categoryQuery: categories?.length ? [...categories].sort((a, b) => a - b).join(',') : undefined,
    tvShowQuery: shows?.length ? [...shows].sort((a, b) => a - b).join(',') : undefined,
    scope: JSON.stringify([owner, categories === null ? null : [...categories].sort((a,b) => a-b), shows === null ? null : [...shows].sort((a,b) => a-b), excludeTerms, limit]),
  };
}

export interface SubsSearchCategoryOption { id: number; count: number }

/** Preserve options while a filtered pool loses matching categories. */
export function mergeSubsSearchCategories(previous: readonly SubsSearchCategoryOption[], videos: readonly { category?: number | null }[]): SubsSearchCategoryOption[] {
  const counts = new Map<number, number>();
  for (const video of videos) {
    if (video.category != null) counts.set(video.category, (counts.get(video.category) ?? 0) + 1);
  }
  return [...new Map([...previous.map(option => [option.id, option.count] as const), ...counts]).entries()]
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count || a.id - b.id);
}


export interface SubsSearchFormOption { key: 'all' | 'head' | 'kana' | 'inflected'; labelKey: string; terms: string[] }

export function uniqueSubsSearchForms(terms: readonly string[]): string[] {
  return [...new Set(terms.filter(term => term.trim().length > 0))];
}

/** All = actual available literal forms, including those optimized out of the default query. */
export function subsSearchFormOptions(defaultTerms: readonly string[], head: string, kana: string | null, inflected: readonly string[], written: readonly string[] = []): SubsSearchFormOption[] {
  const options: SubsSearchFormOption[] = [
    { key: 'all', labelKey: 'msg.all_forms', terms: uniqueSubsSearchForms([...defaultTerms, ...written, head, ...(kana ? [kana] : []), ...inflected]) },
    { key: 'head', labelKey: 'label.lemma', terms: uniqueSubsSearchForms([head]) },
    { key: 'kana', labelKey: 'word.kana', terms: kana && kana !== head ? [kana] : [] },
    { key: 'inflected', labelKey: 'title.conjugations', terms: uniqueSubsSearchForms(inflected.filter(term => term !== head && term !== kana)) },
  ];
  return options.filter(option => option.terms.length > 0);
}

export function subsSearchFormGroupChecked(selected: readonly string[], group: readonly string[]): boolean | 'mixed' {
  const count = group.filter(term => selected.includes(term)).length;
  return count === 0 ? false : count === group.length ? true : 'mixed';
}

export function toggleSubsSearchFormGroup(selected: readonly string[], group: readonly string[]): string[] {
  return subsSearchFormGroupChecked(selected, group) === true
    ? selected.filter(term => !group.includes(term))
    : uniqueSubsSearchForms([...selected, ...group]);
}

/** null is the ongoing dynamic optimized default; [] is explicit none. */
export function commitSubsSearchForms(selected: readonly string[], allAvailableTerms: readonly string[]): string[] | null {
  const unique = uniqueSubsSearchForms(selected);
  const defaults = uniqueSubsSearchForms(allAvailableTerms);
  return unique.length === defaults.length && defaults.every(term => unique.includes(term)) ? null : unique;
}
