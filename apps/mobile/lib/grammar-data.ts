import { PYTHON_API_URL } from '@/lib/api-url';
import { log, logerr, logwarn } from '@/lib/logger';
import type { GrammarBank2010, GrammarData, GrammarItem2025, GrammarItemRow } from './grammar';

/**
 * Grammar data transport for the mobile browser (SPEC-119 § Mobile port).
 *
 * Two shapes of request live here:
 *
 * - `loadGrammarData()` — the whole corpus (`/grammar/items` + `/grammar/bank`), fetched **once
 *   per app session** and filtered on the device. The corpus is read-only and changes only on a
 *   data commit, so a module-level promise absorbs every re-entry into the browser, the detail
 *   route and a retry.
 * - `fetchGrammarItem(id)` — one row for a Focus on Form chip (SPEC-121), so a task page never
 *   downloads the 876 KB items payload to render three cards.
 *
 * No new endpoint: this is the same Flask pair web fetches, and mobile already downloads the items
 * payload for corrective feedback (SPEC-122), which is why the "lean mobile catalog" follow-up is
 * tracked there rather than here.
 */

export type GrammarLoadResult =
  | { ok: true; data: GrammarData }
  | { ok: false; error: string };

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${PYTHON_API_URL}${path}`);
  if (!response.ok) {
    throw new Error(`${path} responded ${response.status}`);
  }
  return (await response.json()) as T;
}

/** One promise for the corpus, shared by the browser, the detail route and Retry. */
let corpusPromise: Promise<GrammarLoadResult> | null = null;

export function loadGrammarData(): Promise<GrammarLoadResult> {
  if (!corpusPromise) {
    const pending: Promise<GrammarLoadResult> = Promise.all([
      getJson<GrammarItem2025[]>('/grammar/items'),
      getJson<GrammarBank2010[]>('/grammar/bank'),
    ])
      .then(([items, bank]): GrammarLoadResult => {
        log('[LP Mobile] grammar data loaded: %d items, %d bank rows', items.length, bank.length);
        return { ok: true, data: { items, bank } };
      })
      .catch((error: unknown): GrammarLoadResult => {
        const message = error instanceof Error ? error.message : String(error);
        // A caught exception: the stack is what says which endpoint failed and why; the browser
        // shows the generic notice and a Retry.
        logerr(
          '[LP Mobile] grammar data load failed: %s',
          error instanceof Error ? error.stack ?? error.message : String(error),
        );
        // Do not cache the failure: the Retry button must be able to refetch.
        corpusPromise = null;
        return { ok: false, error: message };
      });
    corpusPromise = pending;
  }
  return corpusPromise;
}

/** Drop the session cache (tests, and a future "refresh the corpus" action). */
export function resetGrammarDataCache(): void {
  corpusPromise = null;
}

/**
 * One item by id, or null.
 *
 * A 404 is an authoring typo (the id is the matched table's item id), so it is logged for the
 * person who can fix it; the chip then renders nothing (SPEC-121 § States).
 */
export async function fetchGrammarItem(itemId: string): Promise<GrammarItemRow | null> {
  try {
    const response = await fetch(
      `${PYTHON_API_URL}/grammar/items/${encodeURIComponent(itemId)}`,
    );
    if (!response.ok) {
      log('[LP Mobile] grammar item %s: HTTP %d', itemId, response.status);
      return null;
    }
    return (await response.json()) as GrammarItemRow;
  } catch (error) {
    // A network failure, not a missing row: one line so a broken connection is distinguishable
    // from an authoring typo without a stack trace at info level.
    logwarn('[LP Mobile] grammar item %s fetch failed: %s', itemId, String(error));
    return null;
  }
}
