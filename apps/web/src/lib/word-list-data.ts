import 'server-only';

import { defaultWordListScale, type WordListResponse } from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { logerr } from '@/lib/logger';
import { WORD_LIST_PAGE_SIZE } from '@/lib/word-list';

/**
 * Server-side first page for Study → Word List (SPEC-126).
 *
 * Only the *default* view (newest scale, level "All", no filters) is fetched
 * here: the page reads `params` and never `searchParams`, so the shell stays
 * static and the client child owns the query string — the same constraint the
 * grammar browser documents (SPEC-119 § Implementation notes, SPEC-108).
 *
 * A failed load is returned, not thrown, so a prerender without the Flask API
 * renders the error state with Retry instead of failing the build.
 */

const REVALIDATE_SECONDS = 300;

export type WordListLoadResult =
  | { ok: true; data: WordListResponse }
  | { ok: false; error: string };

export async function loadFirstWordListPage(l2: string): Promise<WordListLoadResult> {
  const params = new URLSearchParams({
    l2,
    scale: defaultWordListScale(l2),
    limit: String(WORD_LIST_PAGE_SIZE),
  });

  try {
    const response = await fetch(
      `${PYTHON_API_URL}/dictionary/word-list?${params.toString()}`,
      { next: { revalidate: REVALIDATE_SECONDS } },
    );
    if (!response.ok) {
      throw new Error(`/dictionary/word-list responded ${response.status}`);
    }
    return { ok: true, data: (await response.json()) as WordListResponse };
  } catch (error) {
    // A caught exception: the stack is what identifies the failing endpoint,
    // while the page only shows a generic notice.
    logerr(
      '[LP Web] word list data load failed: %s',
      error instanceof Error ? error.stack ?? error.message : String(error),
    );
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
