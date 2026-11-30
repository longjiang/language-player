'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useSession } from 'next-auth/react';
import { getGrammarProgress, setGrammarCompletion } from '@langplayer/api-client';
import { log, logwarn } from '@/lib/logger';

/**
 * Study progress for the grammar browser (SPEC-120).
 *
 * A completed point is keyed by its syllabus scale and its id within that scale
 * (`2025:152.03`, `2010:345`), so the same-looking id in the other syllabus is a
 * different point.
 *
 * Signed in: the server is authoritative and the browser keeps a device copy so
 * the ticks paint instantly and survive a reload while the fetch lands.
 * Signed out: the device copy is all there is — marking still works, it just
 * does not follow the learner to another browser.
 */

const STORAGE_KEY = 'zthGrammarComplete';

const keyOf = (l2: string, scale: string, pointId: string) => `${l2}:${scale}:${pointId}`;

function readLocal(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) return new Set(parsed.filter((k): k is string => typeof k === 'string'));
    return new Set();
  } catch {
    return new Set();
  }
}

function writeLocal(keys: Set<string>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...keys]));
  } catch {
    /* storage unavailable (private mode, quota) — the server copy still works */
  }
}

export interface GrammarProgressValue {
  /** False while the server copy is still loading. */
  ready: boolean;
  isComplete: (scale: string, pointId: string) => boolean;
  isPending: (scale: string, pointId: string) => boolean;
  /** Resolves true when the change was saved (or applied locally for a guest). */
  setComplete: (
    scale: string,
    pointId: string,
    next: boolean,
    options?: { optimistic?: boolean },
  ) => Promise<boolean>;
}

const GrammarProgressContext = createContext<GrammarProgressValue | undefined>(undefined);

export function GrammarProgressProvider({ l2, children }: { l2: string; children: ReactNode }) {
  const { status } = useSession();
  const authenticated = status === 'authenticated';

  const [completed, setCompleted] = useState<Set<string>>(() => readLocal());
  const [pending, setPending] = useState<Set<string>>(() => new Set());
  const [ready, setReady] = useState(false);
  // One hydration per session; a later sign-in re-runs it (the ref is reset by
  // the effect's cleanup when `authenticated` flips).
  const hydrated = useRef(false);

  useEffect(() => {
    if (!authenticated || hydrated.current) return;
    hydrated.current = true;
    let cancelled = false;

    getGrammarProgress(l2)
      .then((response) => {
        if (cancelled) return;
        const serverKeys = (response.completed ?? [])
          .map((entry) => keyOf(l2, entry.scale, entry.point_id));
        log('[LP Web] grammar progress hydrated: %d point(s)', serverKeys.length);
        setCompleted((previous) => {
          // Union: a mark made while signed out (device-only) is kept, not
          // silently dropped by the first server read.
          const next = new Set(previous);
          for (const key of serverKeys) next.add(key);
          writeLocal(next);
          return next;
        });
      })
      .catch((error) => {
        logwarn(
          '[LP Web] grammar progress load failed: %s',
          error instanceof Error ? error.message : String(error),
        );
      })
      .finally(() => {
        if (!cancelled) setReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, [authenticated, l2]);

  // A guest has nothing to wait for.
  useEffect(() => {
    if (!authenticated) setReady(true);
  }, [authenticated]);

  const setComplete = useCallback<GrammarProgressValue['setComplete']>(
    async (scale, pointId, next, options) => {
      const key = keyOf(l2, scale, pointId);
      const optimistic = options?.optimistic ?? true;

      const apply = (value: boolean) => {
        setCompleted((previous) => {
          const copy = new Set(previous);
          if (value) copy.add(key);
          else copy.delete(key);
          writeLocal(copy);
          return copy;
        });
      };

      setPending((previous) => new Set(previous).add(key));
      // Optimistic for the list checkbox; the detail button waits for the
      // round-trip so its spinner is what the learner sees, then the label
      // flips.
      if (optimistic || !authenticated) apply(next);

      let saved = true;
      try {
        if (authenticated) {
          await setGrammarCompletion({ l2, scale, point_id: pointId, completed: next });
          if (!optimistic) apply(next);
        }
        log('[LP Web] grammar progress %s %s:%s', next ? 'mark' : 'unmark', scale, pointId);
      } catch (error) {
        saved = false;
        // Put the tick back where it was: a failed write must not look saved.
        if (optimistic || !authenticated) apply(!next);
        logwarn(
          '[LP Web] grammar progress save failed for %s:%s: %s',
          scale,
          pointId,
          error instanceof Error ? error.message : String(error),
        );
      } finally {
        setPending((previous) => {
          const copy = new Set(previous);
          copy.delete(key);
          return copy;
        });
      }
      return saved;
    },
    [authenticated, l2],
  );

  const value = useMemo<GrammarProgressValue>(
    () => ({
      ready,
      isComplete: (scale, pointId) => completed.has(keyOf(l2, scale, pointId)),
      isPending: (scale, pointId) => pending.has(keyOf(l2, scale, pointId)),
      setComplete,
    }),
    [completed, l2, pending, ready, setComplete],
  );

  return (
    <GrammarProgressContext.Provider value={value}>
      {children}
    </GrammarProgressContext.Provider>
  );
}

export function useGrammarProgress(): GrammarProgressValue {
  const context = useContext(GrammarProgressContext);
  if (!context) {
    throw new Error('useGrammarProgress must be used within <GrammarProgressProvider>');
  }
  return context;
}
