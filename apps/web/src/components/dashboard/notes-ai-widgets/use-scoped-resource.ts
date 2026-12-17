'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { log, logerr } from '@/lib/logger';

interface ResourceState<T> {
  scopeKey: string | null;
  items: T[];
  loading: boolean;
  error: boolean;
}

const EMPTY_STATE: ResourceState<never> = {
  scopeKey: null,
  items: [],
  loading: false,
  error: false,
};

export interface ScopedResource<T> {
  items: T[];
  /** A request for the active scope is in flight (first load, refresh or retry). */
  loading: boolean;
  /** The latest request for the active scope failed. */
  error: boolean;
  /** Re-run the request for the current scope. */
  retry: () => void;
}

/**
 * Loads scope-bound widget content (active L2 + signed-in user + plan gate)
 * with SPEC-146's load/refresh rules:
 *
 * - the first load, and a retry after a failure, shows the skeleton because
 *   there is no content yet;
 * - a refresh (`refreshToken`) keeps the previous items until the new response
 *   arrives, so there is no skeleton or empty flash;
 * - responses from an older scope or request are dropped, so a late response
 *   from the previous L2/user can never appear;
 * - the cache is dropped as soon as the scope goes away (sign-out, L2 switch,
 *   plan gate), so private content cannot leak into another view.
 *
 * `load` must be a stable callback (wrap it in `useCallback`): a new identity
 * starts a fresh request. It receives `isStale`, which callers should check
 * between request steps (e.g. before fetching note details) so a superseded
 * request stops early instead of making follow-up calls for an old pair.
 */
export function useScopedResource<T>({
  name,
  scopeKey,
  load,
  refreshToken = 0,
}: {
  name: string;
  scopeKey: string | null;
  load: (isStale: () => boolean) => Promise<T[]>;
  refreshToken?: number;
}): ScopedResource<T> {
  const [state, setState] = useState<ResourceState<T>>(EMPTY_STATE);
  const [retryNonce, setRetryNonce] = useState(0);
  const sequence = useRef(0);

  useEffect(() => {
    if (scopeKey === null) {
      // Signed out, gated, or between users: invalidate in-flight work and drop
      // anything cached from the previous scope.
      sequence.current += 1;
      setState(EMPTY_STATE);
      return;
    }

    const seq = ++sequence.current;
    let cancelled = false;
    const isStale = () => cancelled || seq !== sequence.current;
    log(`[LP Web] ${name}: loading`, { scope: scopeKey });
    setState((prev) =>
      prev.scopeKey === scopeKey
        ? { ...prev, loading: true, error: false }
        : { scopeKey, items: [], loading: true, error: false },
    );

    void (async () => {
      try {
        const items = await load(isStale);
        if (isStale()) {
          log(`[LP Web] ${name}: ignoring stale response`, { scope: scopeKey });
          return;
        }
        log(`[LP Web] ${name}: loaded`, { scope: scopeKey, count: items.length });
        setState({ scopeKey, items, loading: false, error: false });
      } catch (err) {
        if (isStale()) {
          log(`[LP Web] ${name}: ignoring stale error`, { scope: scopeKey });
          return;
        }
        logerr(`[LP Web] ${name}: load failed`, {
          scope: scopeKey,
          error: err instanceof Error ? err.message : String(err),
        }); // non-info-level: request failure — stack trace needed
        setState((prev) =>
          prev.scopeKey === scopeKey
            ? { ...prev, loading: false, error: true }
            : { scopeKey, items: [], loading: false, error: true },
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [load, name, refreshToken, retryNonce, scopeKey]);

  const retry = useCallback(() => setRetryNonce((nonce) => nonce + 1), []);

  if (scopeKey === null) {
    return { items: [], loading: false, error: false, retry };
  }
  if (state.scopeKey !== scopeKey) {
    // The scope changed during this render and its effect has not run yet.
    // Treat it as a first load so the previous pair/user's items never show.
    return { items: [], loading: true, error: false, retry };
  }
  return { items: state.items, loading: state.loading, error: state.error, retry };
}
