import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiClient } from './client';

export interface UserLibraryCounts {
  watchHistory: number | null;
  myChannels: number | null;
}

const EMPTY: UserLibraryCounts = { watchHistory: null, myChannels: null };

function validCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function readCounts(response: unknown): UserLibraryCounts {
  if (!response || typeof response !== 'object') return EMPTY;
  const data = response as Record<string, unknown>;
  return {
    watchHistory: validCount(data.watchHistory),
    myChannels: validCount(data.myChannels),
  };
}

/**
 * Menu-open summary for the authenticated owner's current L2 (SPEC-040).
 * Shell-local only: scope changes invalidate results synchronously, in-flight
 * requests are coalesced, and stale/aborted responses never become visible.
 * Both clients fetch lazily when the user opens the account menu.
 */
export function useUserLibraryCounts({
  ownerId, l2, enabled,
}: {
  ownerId: string | null;
  l2: string;
  enabled: boolean;
}) {
  const scope = useMemo(() => enabled && ownerId && l2 ? { ownerId, l2 } : null, [enabled, ownerId, l2]);
  const liveScope = useRef(scope);
  liveScope.current = scope;
  const pending = useRef<{ scope: NonNullable<typeof scope>; controller: AbortController } | null>(null);
  const [snapshot, setSnapshot] = useState<{ scope: NonNullable<typeof scope>; counts: UserLibraryCounts } | null>(null);

  const refresh = useCallback(() => {
    if (!scope || liveScope.current !== scope || pending.current?.scope === scope) return;
    pending.current?.controller.abort();
    const controller = new AbortController();
    const request = { scope, controller };
    pending.current = request;
    void (async () => {
      let counts = EMPTY;
      try {
        const response = await apiClient.get<unknown>('/user-library-counts', {
          params: { l2: scope.l2 },
          signal: controller.signal,
          timeout: 10_000,
        });
        counts = readCounts(response);
      } catch {
        // Unavailable on older server builds, offline, or other failures.
        // Never synthesize a zero or block the existing navigation.
      } finally {
        if (pending.current === request && liveScope.current === scope && !controller.signal.aborted) {
          pending.current = null;
          setSnapshot({ scope, counts });
        }
      }
    })();
  }, [scope]);

  useEffect(() => {
    return () => {
      if (pending.current?.scope === scope) {
        pending.current.controller.abort();
        pending.current = null;
      }
    };
  }, [scope]);

  return {
    counts: scope && snapshot?.scope === scope ? snapshot.counts : EMPTY,
    refresh,
  };
}
