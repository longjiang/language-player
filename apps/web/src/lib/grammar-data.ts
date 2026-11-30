import 'server-only';

import { PYTHON_API_URL } from '@/lib/api-url';
import { logerr } from '@/lib/logger';
import type { GrammarBank2010, GrammarData, GrammarItem2025 } from '@/lib/grammar';

/**
 * Server-side load of the two grammar datasets (SPEC-119 § API).
 *
 * The data lives in the Flask repository and reaches the browser through the
 * two read-only endpoints, never from disk. Fetches are cached for a few
 * minutes (the corpus only changes on a data commit), so the page can be
 * prerendered without a request-time dependency on the backend.
 *
 * A failure is returned, not thrown: the page then renders the spec's error
 * state with a Retry, instead of failing the build when the API is not
 * reachable at prerender time.
 */

const REVALIDATE_SECONDS = 300;

export type GrammarLoadResult =
  | { ok: true; data: GrammarData }
  | { ok: false; error: string };

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${PYTHON_API_URL}${path}`, {
    next: { revalidate: REVALIDATE_SECONDS },
  });
  if (!response.ok) {
    throw new Error(`${path} responded ${response.status}`);
  }
  return (await response.json()) as T;
}

export async function loadGrammarData(): Promise<GrammarLoadResult> {
  try {
    const [items, bank] = await Promise.all([
      getJson<GrammarItem2025[]>('/grammar/items'),
      getJson<GrammarBank2010[]>('/grammar/bank'),
    ]);
    return { ok: true, data: { items, bank } };
  } catch (error) {
    // A caught exception: the stack trace is what identifies which endpoint
    // failed and why (the page only shows a generic notice).
    logerr(
      '[LP Web] grammar data load failed: %s',
      error instanceof Error ? error.stack ?? error.message : String(error),
    );
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
