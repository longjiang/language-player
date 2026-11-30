'use client';

import { useEffect, useState } from 'react';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log } from '@/lib/logger';
import type { GrammarItem2025 } from '@/lib/grammar';

/**
 * One HSK 2025 grammar item, fetched by id (SPEC-121).
 *
 * A task's Focus on Form chip needs **one row**, so it must not pull the 876 KB
 * `/grammar/items` payload the browser uses — hence `/grammar/items/<id>`, which also
 * resolves the matched 2010 bank row the detail view links to.
 *
 * Cached per id for the session: five chips cost at most five small requests, and
 * revisiting a task costs none. A failure is *not* cached, so the next mount retries.
 */
export type GrammarItemRow = GrammarItem2025 & {
  /** The 2010 bank row `id` the item's `2010_code` resolves to; "" when unmatched. */
  matched_bank_id?: string;
};

const cache = new Map<string, GrammarItemRow>();
const inFlight = new Map<string, Promise<GrammarItemRow | null>>();

async function fetchItem(itemId: string): Promise<GrammarItemRow | null> {
  const response = await fetch(`${PYTHON_API_URL}/grammar/items/${encodeURIComponent(itemId)}`);
  if (!response.ok) {
    // A 404 is an authoring typo (the id is the CSV's item id), so it is worth a line.
    log('[LP Web] grammar item %s: HTTP %d', itemId, response.status);
    return null;
  }
  return (await response.json()) as GrammarItemRow;
}

export function useGrammarItem(itemId: string): GrammarItemRow | null {
  const [row, setRow] = useState<GrammarItemRow | null>(() => cache.get(itemId) ?? null);

  useEffect(() => {
    const cached = cache.get(itemId);
    if (cached) {
      setRow(cached);
      return;
    }

    let cancelled = false;
    setRow(null);
    let pending = inFlight.get(itemId);
    if (!pending) {
      pending = fetchItem(itemId)
        .then((fetched) => {
          if (fetched) cache.set(itemId, fetched);
          return fetched;
        })
        .catch((error) => {
          log('[LP Web] grammar item %s: fetch failed %s', itemId, String(error));
          return null;
        })
        .finally(() => {
          inFlight.delete(itemId);
        });
      inFlight.set(itemId, pending);
    }

    void pending.then((fetched) => {
      if (!cancelled && fetched) setRow(fetched);
    });

    return () => {
      cancelled = true;
    };
  }, [itemId]);

  return row;
}
