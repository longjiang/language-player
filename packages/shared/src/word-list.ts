import type { DictionaryEntry } from './types';

/**
 * Word List (SPEC-126) — the vocabulary counterpart of the grammar browser.
 *
 * Study → Word List lists one proficiency level at a time, filters by keyword
 * and part of speech, and renders the words as the same compact card the
 * saved-words grid uses. The rows come from the Flask
 * `GET /dictionary/word-list` endpoint, which owns the level data.
 */

/** The syllabi the Word List can show. `cefr` is the band family. */
export type WordListScaleValue = 'hsk_2025' | 'hsk_2010' | 'cefr';

export interface WordListScale {
  value: WordListScaleValue;
  /** Display label as the syllabus spells it ("HSK 2025", "CEFR"). */
  label: string;
}

export interface WordListLevel {
  /** Filter value sent back to the endpoint ("3", "7-9", "B1"). */
  value: string;
  /** Display label ("3", "7-9", "B1"). */
  label: string;
  /** Cross-scale numeric band (1–7). */
  numeric: number;
  /** Words on this level under the current keyword/POS filters. */
  count: number;
}

/**
 * One part-of-speech category. `key` is the stable, localisable identifier
 * (`pos.noun`, `pos.measure_word` …), never a raw syllabus label.
 */
export interface WordListPosGroup {
  key: string;
  count: number;
}

export interface WordListWord {
  head: string;
  pronunciation: string;
  /** The band this word is listed under (see `WordListLevel.value`). */
  level: string;
  numeric: number;
  /** POS key, or null on a scale with no POS data (HSK 2010). */
  pos: string | null;
  /**
   * The enriched dictionary entry the card renders. The endpoint resolves it
   * server-side so web and mobile get identical cards, and `null` is only
   * possible if a dictionary row disappears between indexing and the request.
   */
  entry: DictionaryEntry | null;
}

export interface WordListResponse {
  /** False when the L2 has no level data yet (the page shows its empty state). */
  available: boolean;
  l2: string;
  scale: WordListScaleValue;
  scales: WordListScale[];
  levels: WordListLevel[];
  /** False on HSK 2010 (no POS column in that syllabus). */
  hasPos: boolean;
  posGroups: WordListPosGroup[];
  total: number;
  offset: number;
  limit: number;
  words: WordListWord[];
}

/**
 * Languages whose Word List is the HSK syllabi (CEDICT-backed).
 * `lzh` reads the same CEDICT table, so literary Chinese gets HSK too.
 */
export const WORD_LIST_HSK_L2S = ['zh', 'lzh'] as const;

/**
 * Languages whose Word List is the CEFR frequency bands (SPEC-124).
 * The product rolls out all 36 non-Chinese tracked cov-2026-12 serving-band
 * slices, verified against the production Word List endpoint on 2026-12-22
 * (SPEC-126). Chinese and literary Chinese use HSK instead. Languages whose
 * serving data has not been validated stay hidden from navigation and routes.
 */
export const WORD_LIST_BAND_L2S = [
  'ar',
  'bg',
  'bn',
  'ca',
  'cs',
  'da',
  'de',
  'el',
  'en',
  'es',
  'fa',
  'fi',
  'fr',
  'he',
  'hu',
  'id',
  'is',
  'it',
  'ja',
  'ko',
  'lt',
  'lv',
  'mk',
  'ms',
  'nb',
  'nl',
  'pl',
  'pt',
  'ro',
  'ru',
  'sk',
  'sl',
  'sv',
  'tr',
  'uk',
  'vi',
] as const;

/** POS keys the Word List groups by, in display order. */
export const WORD_LIST_POS_KEYS = [
  'noun',
  'verb',
  'adjective',
  'adverb',
  'pronoun',
  'numeral',
  'measure_word',
  'quantifier',
  'conjunction',
  'adposition',
  'auxiliary',
  'determiner',
  'particle',
  'interjection',
  'onomatopoeia',
  'prefix',
  'suffix',
  'proper_noun',
  'other',
] as const;

/** Base language code ("zh-Hant" → "zh"). */
function base(l2: string): string {
  return (l2 || '').split('-')[0]!.toLowerCase();
}

/**
 * Base language code ("zh-Hant" → "zh").
 *
 * Exported so other shared registries (the nav in `nav.ts`) normalize an L2 the
 * same way instead of growing their own `split('-')[0]`.
 */
export function baseLanguageCode(l2: string): string {
  return base(l2);
}

/** True when the L2 gets the HSK 2025 / HSK 2010 scale toggle. */
export function isHskWordListL2(l2: string): boolean {
  return (WORD_LIST_HSK_L2S as readonly string[]).includes(base(l2));
}

/**
 * True when the L2 has a Word List at all. The nav item and the page route are
 * gated on this; an unsupported L2 404s exactly like `/grammar` does.
 */
export function supportsWordList(l2: string): boolean {
  // Norwegian is exposed as `no` in the application picker. Its tracked
  // lexical dataset is Bokmål (`nb`); only availability is normalized here.
  // Keep `no` in routes, endpoint requests, progress and test history.
  const raw = base(l2);
  const code = raw === 'no' ? 'nb' : raw;
  return (
    (WORD_LIST_HSK_L2S as readonly string[]).includes(code) ||
    (WORD_LIST_BAND_L2S as readonly string[]).includes(code)
  );
}

/** The scale pills for an L2: two HSK syllabi, or the single CEFR family. */
export function wordListScalesFor(l2: string): WordListScale[] {
  if (isHskWordListL2(l2)) {
    return [
      { value: 'hsk_2025', label: 'HSK 2025' },
      { value: 'hsk_2010', label: 'HSK 2010' },
    ];
  }
  return [{ value: 'cefr', label: 'CEFR' }];
}

/** Default scale for an L2 — the newest syllabus, or CEFR. */
export function defaultWordListScale(l2: string): WordListScaleValue {
  return isHskWordListL2(l2) ? 'hsk_2025' : 'cefr';
}

/** i18n key for a POS key (`noun` → `pos.noun`). */
export function posLabelKey(key: string): string {
  return `pos.${key}`;
}

// ── Filter state (shared by web and mobile) ───────────────────────────────

export type WordListView = 'list' | 'categories';

/** Fields the advanced panel's keyword can be scoped to. */
export type WordListKeywordField = '' | 'head' | 'pinyin';

export interface WordListFilters {
  scale: WordListScaleValue;
  level: string;
  q: string;
  field: WordListKeywordField;
  pos: string;
  view: WordListView;
}

/** A scale has POS data everywhere except HSK 2010 (the syllabus has no POS). */
export function scaleHasPos(scale: WordListScaleValue): boolean {
  return scale !== 'hsk_2010';
}

/** The keyword field options for the advanced panel (pinyin is HSK-only). */
export function keywordFields(l2: string): WordListKeywordField[] {
  return isHskWordListL2(l2) ? ['', 'head', 'pinyin'] : ['', 'head'];
}

/** The filter state both clients start from. */
export function defaultWordListFilters(l2: string): WordListFilters {
  return {
    scale: defaultWordListScale(l2),
    level: '',
    q: '',
    field: '',
    pos: '',
    view: 'list',
  };
}

/**
 * The endpoint's query string for one page. Both clients build the same URL;
 * only the base (their own `PYTHON_API_URL`) differs.
 */
export function wordListQueryString(
  l2: string,
  filters: WordListFilters,
  offset: number,
  limit: number,
): string {
  const params = new URLSearchParams({
    l2,
    scale: filters.scale,
    offset: String(offset),
    limit: String(limit),
  });
  if (filters.level) params.set('level', filters.level);
  if (filters.q) params.set('q', filters.q);
  if (filters.field) params.set('field', filters.field);
  if (filters.pos) params.set('pos', filters.pos);
  return params.toString();
}
