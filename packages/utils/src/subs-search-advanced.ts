import type { WrittenFormEntry } from './search-terms';
/** null = unrestricted; [] = deliberately none, never an omitted API filter. */
export type SubsSearchSelection = number[] | null;

export function toggleAllSubsSearchOptions(previous: SubsSearchSelection): SubsSearchSelection {
  return previous === null ? [] : null;
}

/** Unrestricted All represents every listed choice as checked. */
export function isSubsSearchOptionChecked(selection: SubsSearchSelection, id: number): boolean {
  return selection === null || selection.includes(id);
}

/** Toggle one listed ID, preserving the remaining listed choices. Rechecking
 * the last omitted choice restores the unrestricted (no server filter) state.
 * A restricted selection is an explicit include list: results with unknown or
 * absent IDs are present only under unrestricted All, not a partial list. */
export function toggleSubsSearchOption(previous: SubsSearchSelection, id: number, availableIds: readonly number[]): SubsSearchSelection {
  const known = [...new Set([...availableIds, id])];
  const selected = new Set(previous ?? known);
  if (selected.has(id)) selected.delete(id);
  else selected.add(id);
  if (known.every(value => selected.has(value))) return null;
  return [...selected].sort((a, b) => a - b);
}

export function subsSearchAdvancedScope(owner: string, categories: SubsSearchSelection, shows: SubsSearchSelection, excludeTerms: string, limit: number, explicitForms?: readonly string[] | null) {
  return {
    empty: categories?.length === 0 || shows?.length === 0,
    categoryQuery: categories?.length ? [...categories].sort((a, b) => a - b).join(',') : undefined,
    tvShowQuery: shows?.length ? [...shows].sort((a, b) => a - b).join(',') : undefined,
    scope: JSON.stringify([owner, categories === null ? null : [...categories].sort((a,b) => a-b), shows === null ? null : [...shows].sort((a,b) => a-b), excludeTerms, limit, explicitForms == null ? null : [...new Set(explicitForms)].sort()]),
  };
}

/** Ignore an explicitly excluded term only when it appears in the matched
 * subtitle line, exactly as the ordinary advanced search does. */
export function excludesSubtitleMatch(line:string|undefined,excludeTerms:string):boolean{
  if(!line)return false;
  const lower=line.toLowerCase();
  return excludeTerms.split(',').map(term=>term.trim().toLowerCase()).filter(Boolean).some(term=>lower.includes(term));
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


export interface SubsSearchHanForms { simplified?: string; traditional?: string }
export interface SubsSearchFormOption {
  key: 'all' | 'head' | 'kana' | 'inflected' | 'writing' | 'other';
  labelKey: string;
  terms: string[];
  direct?: boolean;
  termScriptLabelKeys?: Record<string, string[]>;
}

/** Only classify existing dictionary data; do not generate transliterations. */
export function subsSearchHanForms(entry: WrittenFormEntry, language: string): SubsSearchHanForms {
  const base = language.split('-')[0]?.toLowerCase();
  if (base !== 'zh' && base !== 'yue' && base !== 'lzh') return {};
  const simplified = entry.han_script?.simplified;
  const traditional = entry.han_script?.traditional;
  // ARCH-007 documents CEDICT zh as head/simplified, alternate/traditional;
  // CC-Canto yue has the opposite canonical field order.
  if (base === 'zh') return { simplified: simplified || entry.head, traditional: traditional || entry.alternate || undefined };
  if (base === 'yue') return { simplified: simplified || entry.alternate || undefined, traditional: traditional || entry.head };
  return { simplified, traditional };
}

export function uniqueSubsSearchForms(terms: readonly string[]): string[] {
  return [...new Set(terms.filter(term => term.trim().length > 0))];
}

/** All = actual available literal forms, including those optimized out of the default query. */
export function subsSearchFormOptions(defaultTerms: readonly string[], head: string, kana: string | null, inflected: readonly string[], written: readonly string[] = [], hanForms: SubsSearchHanForms = {}, discovered: readonly string[] = [], preferTraditional = false): SubsSearchFormOption[] {
  const writtenTerms = uniqueSubsSearchForms([...written, head, ...(kana ? [kana] : []), ...(hanForms.simplified ? [hanForms.simplified] : []), ...(hanForms.traditional ? [hanForms.traditional] : [])]);
  const actualInflections = uniqueSubsSearchForms(inflected.filter(term => !writtenTerms.includes(term)));
  const all = uniqueSubsSearchForms([...defaultTerms, ...writtenTerms, ...actualInflections, ...discovered]);
  const options: SubsSearchFormOption[] = [{ key: 'all', labelKey: 'msg.all_forms', terms: all }];
  const represented = new Set<string>();
  const termScriptLabelKeys: Record<string, string[]> = {};
  if (hanForms.simplified) termScriptLabelKeys[hanForms.simplified] = ['setting.simplified'];
  if (hanForms.traditional) termScriptLabelKeys[hanForms.traditional] = [
    ...(termScriptLabelKeys[hanForms.traditional] ?? []), 'setting.traditional',
  ];
  const preferredHead = (preferTraditional ? hanForms.traditional : hanForms.simplified) || head;
  const direct = (key: SubsSearchFormOption['key'], term: string) => {
    if (!term || represented.has(term)) return;
    represented.add(term);
    options.push({ key, labelKey: '', direct: true, terms: [term] });
  };
  direct('head', preferredHead);
  // For a known Chinese pair, both scripts belong in Writing variants even
  // though the preferred spelling is mirrored by the headword checkbox.
  const hanPair = uniqueSubsSearchForms([hanForms.simplified ?? '', hanForms.traditional ?? '']);
  const writing = uniqueSubsSearchForms([
    ...(hanPair.length > 1 ? hanPair : []),
    ...writtenTerms.filter(term => term !== preferredHead && term !== kana),
  ]);
  if (writing.length) {
    options.push({ key: 'writing', labelKey: 'label.writing_variants', terms: writing, termScriptLabelKeys });
    for (const term of writing) represented.add(term);
  }
  if (kana && kana !== preferredHead) direct('kana', kana);
  options[0]!.termScriptLabelKeys = termScriptLabelKeys;
  if (actualInflections.length) options.push({ key: 'inflected', labelKey: 'title.conjugations', terms: actualInflections });
  const other = all.filter(term => !represented.has(term) && !actualInflections.includes(term));
  if (other.length) options.push({ key: 'other', labelKey: 'label.other', terms: other });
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
