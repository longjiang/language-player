'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  projectSavedWordFilterPage, SAVED_WORD_FILTER_PAGE,
  type SavedWordFilters, type SavedWordFilterMetadata,
} from '@langplayer/shared';
import type { SavedWordFilterCandidate } from '@langplayer/utils';

/** Platform peers share the pure page projection. Only demand-resolve one
 * bounded pending batch; cancellation prevents a stale query publishing. */
export function useSavedWordFilterScan<W extends { id: string }>(
  roster: readonly W[],
  filters: SavedWordFilters,
  l2: string,
  cacheScope: string,
  search: string,
  getMetadata: (word: W) => SavedWordFilterMetadata | undefined,
  getDate: (word: W) => number | undefined,
  toCandidate: (word: W) => SavedWordFilterCandidate,
  resolveBatch: (words: readonly SavedWordFilterCandidate[], signal: AbortSignal) => Promise<Record<string, SavedWordFilterMetadata | null>>,
) {
  const scope = JSON.stringify([cacheScope, search, filters]);
  const [page, setPage] = useState({ scope, limit: SAVED_WORD_FILTER_PAGE });
  const [errorScope, setErrorScope] = useState<string | null>(null);
  const [resolved, setResolved] = useState<Record<string, SavedWordFilterMetadata | null>>({});
  const limit = page.scope === scope ? page.limit : SAVED_WORD_FILTER_PAGE;
  const error = errorScope === scope;
  useEffect(() => {
    setPage({ scope, limit: SAVED_WORD_FILTER_PAGE });
    setErrorScope(null);
  }, [scope]);
  const result = useMemo(() => projectSavedWordFilterPage(
    roster, filters, l2,
    word => getMetadata(word) ?? resolved[cacheScope + ':' + word.id],
    getDate, limit,
  ), [roster, filters, l2, cacheScope, getMetadata, resolved, getDate, limit]);
  // The serialized candidate set stabilizes requests against unrelated
  // visible-card enrichment rerenders, and includes head-form changes.
  const pendingKey = JSON.stringify(result.pending.map(toCandidate));
  useEffect(() => {
    const pending: SavedWordFilterCandidate[] = JSON.parse(pendingKey);
    if (!pending.length || error) return;
    const controller = new AbortController();
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) {
        cancelled = true;
        controller.abort();
        setErrorScope(scope);
      }
    }, 15_000);
    void resolveBatch(pending, controller.signal).then(found => {
      if (cancelled) return;
      setResolved(prev => {
        const next = { ...prev };
        for (const word of pending) next[cacheScope + ':' + word.id] = found[word.id] ?? null;
        return next;
      });
    }).catch(() => {
      if (!cancelled) setErrorScope(scope);
    }).finally(() => clearTimeout(timer));
    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [pendingKey, scope, cacheScope, error, resolveBatch]);
  const loading = result.pending.length > 0 && !error;
  return {
    ...result,
    loading,
    error,
    retry: () => setErrorScope(null),
    loadMore: () => {
      if (!loading && !error && result.hasMore) setPage(p => {
        const currentLimit = p.scope === scope ? p.limit : limit;
        // Scroll and footer clicks can race on the same displayed page.
        return currentLimit === limit ? { scope, limit: limit + SAVED_WORD_FILTER_PAGE } : p;
      });
    },
  };
}
