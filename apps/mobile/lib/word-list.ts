import {
  wordListQueryString,
  type WordListFilters,
  type WordListResponse,
} from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log, logwarn } from '@/lib/logger';
import { fetchOfflineWordListPage } from './word-list-offline';

/**
 * Word List data access for mobile (SPEC-126).
 *
 * The filter shape and query string live in `@langplayer/shared`, so web and
 * mobile ask the endpoint for the same page; only the API base differs.
 */

export const WORD_LIST_PAGE_SIZE = 60;

/** Fetch one page of the Word List. Throws when neither source can answer. */
export async function fetchWordListPage(
  l2: string,
  filters: WordListFilters,
  offset: number,
  limit: number = WORD_LIST_PAGE_SIZE,
): Promise<WordListResponse> {
  const url = `${PYTHON_API_URL}/dictionary/word-list?${wordListQueryString(l2, filters, offset, limit)}`;
  let serverError: unknown = null;
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`word list responded ${response.status}`);
    }
    return await readPage(l2, filters, offset, limit, response);
  } catch (e) {
    serverError = e;
  }

  // SPEC-137 Phases 4–5: the sidecar carries the same index, so the list keeps
  // working when the request cannot be made (Offline Mode, airplane mode, a
  // flaky connection). No sidecar → surface the original server error.
  try {
    const offline = await fetchOfflineWordListPage(l2, filters, offset, limit);
    if (offline) {
      log('[LP Mobile] word list page served offline', {
        l2,
        scale: offline.scale,
        offset,
        total: offline.total,
        words: offline.words.length,
      });
      return offline;
    }
  } catch (offlineError) {
    logwarn('[LP Mobile] offline word list failed — l2:', l2, (offlineError as Error)?.message ?? offlineError);
  }
  throw serverError;
}

async function readPage(
  l2: string,
  filters: WordListFilters,
  offset: number,
  limit: number,
  response: Response,
): Promise<WordListResponse> {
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
