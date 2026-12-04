import {
  defaultWordListFilters,
  isHskWordListL2,
  scaleHasPos,
  wordListQueryString,
  type WordListFilters,
  type WordListKeywordField,
  type WordListScaleValue,
  type WordListView,
} from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';

/**
 * Word List filter state (SPEC-126) — the web half.
 *
 * The filters live in the query string, exactly like the grammar browser's:
 * a filtered view is shareable and survives back/forward. The rows themselves
 * are filtered and paged by the Flask endpoint (the banded lists are ~22k
 * words), so this module only owns the URL ⇄ state mapping and the request URL.
 * The filter shape itself lives in `@langplayer/shared` so mobile builds the
 * same request.
 */

export const WORD_LIST_PAGE_SIZE = 60;

export type {
  WordListFilters,
  WordListKeywordField,
  WordListView,
  WordListScaleValue,
};

export { keywordFields, scaleHasPos } from '@langplayer/shared';

/** Read filter state from a query string, normalised against the L2. */
export function filtersFromParams(params: URLSearchParams, l2: string): WordListFilters {
  const defaults = defaultWordListFilters(l2);
  const rawScale = params.get('scale');
  const scale: WordListScaleValue = isHskWordListL2(l2)
    ? rawScale === 'hsk_2010'
      ? 'hsk_2010'
      : 'hsk_2025'
    : 'cefr';

  const rawView = params.get('view');
  const view: WordListView =
    rawView === 'categories' && scaleHasPos(scale) ? 'categories' : 'list';

  const rawField = params.get('field');
  const field: WordListKeywordField =
    rawField === 'head' || rawField === 'pinyin' ? rawField : '';

  return {
    ...defaults,
    scale,
    level: params.get('level') ?? '',
    q: params.get('q') ?? '',
    field,
    pos: params.get('pos') ?? '',
    view,
  };
}

/** Serialise filter state, omitting defaults so a plain view keeps a clean URL. */
export function filtersToQuery(filters: WordListFilters, l2: string): string {
  const defaults = defaultWordListFilters(l2);
  const params = new URLSearchParams();
  if (filters.scale !== defaults.scale) params.set('scale', filters.scale);
  if (filters.level) params.set('level', filters.level);
  if (filters.q) params.set('q', filters.q);
  if (filters.field) params.set('field', filters.field);
  if (filters.pos) params.set('pos', filters.pos);
  if (filters.view === 'categories') params.set('view', 'categories');
  return params.toString();
}

/** Stable identity for the *data* a request depends on (the view is cosmetic). */
export function filtersKey(filters: WordListFilters): string {
  return [filters.scale, filters.level, filters.q, filters.field, filters.pos].join('|');
}

/** The endpoint URL for one page of words. */
export function wordListRequestUrl(
  l2: string,
  filters: WordListFilters,
  offset: number,
  limit: number = WORD_LIST_PAGE_SIZE,
): string {
  return `${PYTHON_API_URL}/dictionary/word-list?${wordListQueryString(l2, filters, offset, limit)}`;
}
