/**
 * Search-term generation for the /subs-search endpoint.
 *
 * Terms are matched as substrings against subtitle lines (`subs_l2 ILIKE
 * '%term%'`), so a shorter term matches every line a longer one would — as
 * long as it stays specific enough. These helpers turn a dictionary entry
 * into the minimal term set that still matches the same subtitle lines.
 */

/** The entry fields we care about when building written search terms. */
export interface WrittenFormEntry {
  /** Dictionary entry id — used to correlate corpus-discovered surface forms. */
  id?: string;
  head: string;
  /**
   * Part of speech from the dictionary entry (EDICT tags like "v1,vt" for
   * Japanese, "verb"/"noun" for Wiktionary-sourced languages). Passed to the
   * inflector as `verb_type` and used to suppress fabricated paradigms —
   * see ARCH-038.
   */
  part_of_speech?: string | null;
  alternate?: string | null;
  han_script?: {
    simplified?: string;
    traditional?: string;
    kanji?: string | null;
    hanja?: string | null;
    hangul?: string;
    han?: string;
    hantu?: string;
  } | null;
  phonetic_detail?: {
    kana?: string;
  } | null;
}

/**
 * Collect the written forms of a dictionary entry that can actually appear
 * in subtitle text:
 * - the head form
 * - alternate script(s): traditional Chinese, kana reading, hanja, …
 * - `han_script` variants
 * - the kana reading for Japanese (hiragana/katakana IS written in subs)
 *
 * Explicitly excludes phonetic guides (IPA, romaji, pinyin, jyutping, …) —
 * those never appear in subtitle text and would pollute the search.
 */
export function writtenFormVariants(
  entry: WrittenFormEntry,
  l2Code: string,
): string[] {
  const base = (l2Code.split('-')[0] ?? l2Code).toLowerCase();
  const out: string[] = entry.head ? [entry.head] : [];
  const push = (value?: string | null) => {
    if (!value || value === entry.head || out.includes(value)) return;
    out.push(value);
  };

  push(entry.alternate);

  const hs = entry.han_script;
  if (hs) {
    push(hs.simplified);
    push(hs.traditional);
    push(hs.kanji);
    push(hs.hanja);
    push(hs.hangul);
    push(hs.han);
    push(hs.hantu);
  }

  // Japanese: the kana reading is the native script of the subtitles.
  if (base === 'ja' && entry.phonetic_detail?.kana) {
    push(entry.phonetic_detail.kana);
  }

  return out.length ? out : [entry.head];
}

/**
 * Drop terms that contain another term. Under substring search the shorter
 * term already matches every line the longer one would, so the longer one is
 * redundant (e.g. "running" → "run").
 */
export function minimalSearchTerms(terms: string[]): string[] {
  const unique = [...new Set(terms)].filter((t) => t.length > 0);
  return unique.filter(
    (term) => !unique.some((other) => other !== term && term.includes(other)),
  );
}

/** Exact ordinary subtitle-search extraction from the normal inflector.
 * Drop provider errors instead of treating them as searchable forms. */
export function extractInflectionSearchForms(data:unknown,head:string):string[]{
  if(!Array.isArray(data))return [];
  return data.flatMap((item:unknown)=>{
    if(typeof item==='string')return item;
    if(!item||typeof item!=='object'||!('form' in item)||('table' in item&&item.table==='error'))return [];
    return typeof item.form==='string'?item.form:[];
  }).filter(form=>form.length>1&&form!==head&&form!=='Unsupported language');
}

/** Append known exact-entry surface forms just as the browser incorporates
 * corpus-discovered forms into its otherwise optimized default query. */
export function mergeDiscoveredSearchTerms(terms:readonly string[],discovered:readonly string[],head:string):string[]{
  const seen=new Set(terms),out=[...terms];
  for(const f of discovered){
    if(!f||f.length<=1||seen.has(f)||f===head)continue;
    seen.add(f);out.push(f);
  }
  return out;
}

export interface ReduceSearchTermsOptions {
  /** Written variants (kana, traditional script, …) — always kept separately. */
  variants?: string[];
  /** Inflected/conjugated forms from the backend. */
  inflected?: string[];
}

/**
 * Build the minimal substring-search term set for a headword:
 *
 * 1. The exact head word is always searched. Searching it is a substring
 *    match (`subs_l2 ILIKE '%term%'`), so any inflected form that CONTAINS
 *    the head (e.g. "running" contains "run") is already captured and is
 *    dropped — we never shorten the head to a looser partial like "ma" or
 *    食.
 * 2. Forms the head cannot capture (e.g. "made" from "make", "ran" from
 *    "run", 食べた from 食べる) stay as their own terms, so nothing is lost.
 * 3. Written variants (kana, traditional script, …) are merged in and
 *    redundant substrings are removed.
 */
export function reduceSearchTerms(
  head: string,
  options: ReduceSearchTermsOptions = {},
): string[] {
  const { variants = [], inflected = [] } = options;
  const pruned = minimalSearchTerms([head, ...inflected, ...variants]);
  // Never drop the exact head word, even if some form is a substring of it.
  return pruned.includes(head) ? pruned : [head, ...pruned];
}

// ── Forms filter (SPEC-109) ──────────────────────────────────────────────

/**
 * Languages whose Python backend exposes an inflection endpoint. Shared so
 * web and mobile request exactly the same conjugations.
 */
export const INFLECTION_ENDPOINTS: Record<string, string> = {
  ja: '/inflect-japanese',
  ko: '/inflect-korean',
  ru: '/inflect-pymorphy',
  uk: '/inflect-pymorphy',
  en: '/inflect-pattern',
  fr: '/inflect-pattern',
  de: '/inflect-pattern',
  es: '/inflect-pattern',
  it: '/inflect-pattern',
  nl: '/inflect-pattern',
};

/** The inflection endpoint for an L2 code, or null when the language has none. */
export function inflectionEndpoint(l2Code: string): string | null {
  const base = (l2Code.split('-')[0] ?? l2Code).toLowerCase();
  return INFLECTION_ENDPOINTS[base] ?? null;
}

/**
 * Languages served by `pattern`'s hand-curated, verb-only grid (ARCH-038).
 * Pattern fills every configured slot for whatever it is given, so a noun gets
 * a fabricated verb paradigm (`Haus` → `hausen`). Only these languages need a
 * POS gate; pymorphy2 returns real declensions for nouns and adjectives, and
 * the Japanese/Korean engines already return the head row alone for a non-verb.
 */
export const PATTERN_INFLECTOR_LANGS: readonly string[] = [
  'en', 'de', 'es', 'fr', 'it', 'nl',
];

/**
 * True when the entry's part of speech proves the inflector would fabricate
 * forms, so the Conjugations surface should be suppressed.
 *
 * Only pattern languages are gated, and only when the POS is known: an unknown
 * POS keeps today's behavior (show the table) rather than hiding a valid one.
 */
export function impliesNoInflection(
  l2Code: string,
  partOfSpeech?: string | null,
): boolean {
  const base = (l2Code.split('-')[0] ?? l2Code).toLowerCase();
  if (!PATTERN_INFLECTOR_LANGS.includes(base)) return false;
  const pos = partOfSpeech?.trim().toLowerCase();
  if (!pos) return false;
  return !pos.includes('verb');
}

/**
 * Query string for an `/inflect-*` request.
 *
 * `text` carries the lemma and `lang` the base L2 code. Japanese also forwards
 * the entry's EDICT part_of_speech as `verb_type` — without it an ichidan verb
 * is classified as godan (`食べる` → `食べります`, ARCH-038). Other languages
 * ignore the parameter, so it is deliberately only sent for `ja`.
 *
 * Built by hand rather than with `URLSearchParams` because React Native's URL
 * implementation is incomplete; every caller already uses `encodeURIComponent`.
 */
export function inflectionQuery(
  head: string,
  l2Code: string,
  partOfSpeech?: string | null,
): string {
  const base = (l2Code.split('-')[0] ?? l2Code).toLowerCase();
  let query = `text=${encodeURIComponent(head)}&lang=${base}`;
  const verbType = base === 'ja' ? partOfSpeech?.trim() : '';
  if (verbType) query += `&verb_type=${encodeURIComponent(verbType)}`;
  return query;
}

/** The form groups a learner can include in a subs search (SPEC-109). */
export type SearchFormGroup = 'head' | 'kana' | 'inflected';

/** Form data the forms dialog and the search-term builder need. */
export interface SearchFormGroups {
  /** Dictionary lemma (head form). */
  head: string;
  /** Kana reading of the head — Japanese only, null when absent or identical. */
  kana?: string | null;
  /** Conjugated forms (+ corpus-discovered surface forms). */
  inflected?: string[];
}

/**
 * The kana reading of a dictionary entry's head form, Japanese only.
 * Returns null when the entry has no kana reading or the head is already kana
 * (searching both would duplicate the same term).
 */
export function entryKanaForm(
  entry: WrittenFormEntry,
  l2Code: string,
): string | null {
  const base = (l2Code.split('-')[0] ?? l2Code).toLowerCase();
  if (base !== 'ja') return null;
  const kana = entry.phonetic_detail?.kana?.trim();
  if (!kana || kana === entry.head) return null;
  return kana;
}

/**
 * Search terms for a form-group selection. An empty selection means
 * "All forms" and returns `allTerms` (already including written variants and
 * corpus-discovered forms). For a specific selection the union of the chosen
 * groups is pruned with the same substring rules as `reduceSearchTerms`, but
 * the head is only forced in when the learner actually selected it — so
 * "conjugations only" really searches conjugations without the lemma.
 */
export function buildFormSearchTerms(
  allTerms: string[],
  groups: SearchFormGroups,
  selected: SearchFormGroup[],
): string[] {
  if (selected.length === 0) return allTerms;

  const picked: string[] = [];
  if (selected.includes('head') && groups.head) picked.push(groups.head);
  if (selected.includes('kana') && groups.kana && groups.kana !== groups.head) {
    picked.push(groups.kana);
  }
  if (selected.includes('inflected')) picked.push(...(groups.inflected ?? []));

  const pruned = minimalSearchTerms(picked);
  if (picked.includes(groups.head) && !pruned.includes(groups.head)) {
    return [groups.head, ...pruned];
  }
  // A group with no terms (e.g. "conjugations" before they load) falls back
  // to the head so the search never stalls on an empty term string.
  return pruned.length > 0 ? pruned : [groups.head];
}
