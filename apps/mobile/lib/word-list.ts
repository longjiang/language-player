import {
  wordListQueryString,
  type WordListFilters,
  type WordListResponse,
} from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log } from '@/lib/logger';

/**
 * Word List data access for mobile (SPEC-126).
 *
 * The filter shape and query string live in `@langplayer/shared`, so web and
 * mobile ask the endpoint for the same page; only the API base differs.
 */

export const WORD_LIST_PAGE_SIZE = 60;

/** Fetch one page of the Word List. Throws on a non-OK response. */
export async function fetchWordListPage(
  l2: string,
  filters: WordListFilters,
  offset: number,
  limit: number = WORD_LIST_PAGE_SIZE,
): Promise<WordListResponse> {
  const url = `${PYTHON_API_URL}/dictionary/word-list?${wordListQueryString(l2, filters, offset, limit)}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`word list responded ${response.status}`);
  }
  const data = (await response.json()) as WordListResponse;
  log('[LP Mobile] word list page loaded', {
    l2,
    scale: data.scale,
    level: filters.level,
    q: filters.q,
    field: filters.field,
    pos: filters.pos,
    offset,
    total: data.total,
    words: data.words.length,
    available: data.available,
  });
  return data;
}
