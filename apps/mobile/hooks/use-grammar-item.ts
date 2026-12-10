import { useEffect, useState } from 'react';
import type { GrammarItemRow } from '@/lib/grammar';
import { fetchGrammarItem } from '@/lib/grammar-data';

/**
 * One grammar item by id, cached for the session (SPEC-121).
 *
 * The Focus on Form chip fetches its own row rather than the 1,144-item payload: a task page
 * must not download the whole syllabus to show three cards. Concurrent callers for the same id
 * share one request, and a failure is not cached so a reopened task retries.
 */
const cache = new Map<string, GrammarItemRow>();
const inFlight = new Map<string, Promise<GrammarItemRow | null>>();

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
      pending = fetchGrammarItem(itemId)
        .then((fetched) => {
          if (fetched) cache.set(itemId, fetched);
          return fetched;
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
