import { useCallback, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '@/contexts/AuthContext';
import { PYTHON_API_URL } from '@/lib/api-url';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { log, logwarn } from '@/lib/logger';

/**
 * Study progress for a grammar point, on mobile (SPEC-120, ported for SPEC-121).
 *
 * The web app has had this since SPEC-120; mobile had no grammar surface at all until the
 * Focus on Form dialog, so this is the smallest port that keeps the two platforms saying the
 * same thing: a completed point is keyed by syllabus scale and id (`2025:328`), the device copy
 * paints immediately and works signed out, and a signed-in learner's marks follow them.
 *
 * The device copy is deliberately the *same* storage key as web's (`zthGrammarComplete`), and
 * `lib/user-data-wipe.ts` clears it on logout, so a shared device cannot leak one student's
 * ticks to the next.
 */
export const GRAMMAR_PROGRESS_STORAGE_KEY = 'zthGrammarComplete';

const keyOf = (l2: string, scale: string, pointId: string) => `${l2}:${scale}:${pointId}`;

/**
 * The device copy, shared by every instance for the life of the process — the dialog unmounts
 * on close, and re-reading (or re-showing a spinner over) an unchanged set is pure noise.
 */
let deviceKeys: Set<string> | null = null;
let deviceLoading: Promise<Set<string>> | null = null;

/**
 * Mounted consumers of the shared copy.
 *
 * The browser renders one `useGrammarProgress` per card (up to 50) plus the detail view's Mark
 * complete button. Without a subscription each instance would hold its own snapshot, so marking a
 * point on the detail would leave the card behind it unticked — the same record, two views. Every
 * write notifies them, and logout drops the process cache so the next user starts clean.
 */
type ProgressListener = (keys: Set<string>) => void;
const listeners = new Set<ProgressListener>();

async function loadDeviceKeys(): Promise<Set<string>> {
  if (deviceKeys) return deviceKeys;
  if (!deviceLoading) {
    deviceLoading = AsyncStorage.getItem(GRAMMAR_PROGRESS_STORAGE_KEY)
      .then((raw) => {
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        deviceKeys = new Set(
          Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : [],
        );
        return deviceKeys;
      })
      .catch((error) => {
        logwarn('[LP Mobile] grammar progress read failed: %s', String(error));
        deviceKeys = new Set<string>();
        return deviceKeys;
      })
      .finally(() => {
        deviceLoading = null;
      });
  }
  return deviceLoading;
}

async function persistDeviceKeys(keys: Set<string>): Promise<void> {
  deviceKeys = keys;
  for (const listener of listeners) listener(new Set(keys));
  try {
    await AsyncStorage.setItem(GRAMMAR_PROGRESS_STORAGE_KEY, JSON.stringify([...keys]));
  } catch (error) {
    // Storage unavailable (quota, private mode): the server copy is still authoritative for a
    // signed-in learner, and a guest loses only this session's ticks.
    logwarn('[LP Mobile] grammar progress write failed: %s', String(error));
  }
}

/** One l2 + user combination is hydrated from the server at most once per process. */
const hydratedFor = new Set<string>();

/**
 * Forget the in-memory copy (logout). The storage key itself is removed by
 * `lib/user-data-wipe.ts`; this drops the module-level cache so the next user's
 * first dialog cannot paint the previous student's ticks before the read lands.
 */
export function resetGrammarProgressCache(): void {
  deviceKeys = null;
  deviceLoading = null;
  hydratedFor.clear();
  for (const listener of listeners) listener(new Set());
}

export interface GrammarProgressValue {
  /** False while the first read is still in flight. */
  ready: boolean;
  isComplete: (scale: string, pointId: string) => boolean;
  isPending: (scale: string, pointId: string) => boolean;
  /** Resolves true when the change was saved (or applied locally for a guest). */
  setComplete: (scale: string, pointId: string, next: boolean) => Promise<boolean>;
}

export function useGrammarProgress(l2: string): GrammarProgressValue {
  const { user } = useAuth();
  const userId = user?.id ?? '';
  const authenticated = Boolean(userId);

  const [completed, setCompleted] = useState<Set<string>>(() => deviceKeys ?? new Set());
  const [pending, setPending] = useState<Set<string>>(() => new Set());
  const [ready, setReady] = useState(false);

  // Mirror writes made by any other instance (another card, or the detail view's button).
  useEffect(() => {
    const listener: ProgressListener = (keys) => setCompleted(new Set(keys));
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const local = await loadDeviceKeys();
      if (cancelled) return;
      setCompleted(new Set(local));

      const hydrationKey = `${l2}:${userId}`;
      if (!authenticated) {
        setReady(true);
        return;
      }
      if (hydratedFor.has(hydrationKey)) {
        setReady(true);
        return;
      }
      hydratedFor.add(hydrationKey);

      try {
        const response = await authenticatedFetch(
          `${PYTHON_API_URL}/grammar/progress?l2=${encodeURIComponent(l2)}`,
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload = (await response.json()) as {
          completed?: { scale: string; point_id: string }[];
        };
        const serverKeys = (payload.completed ?? []).map((entry) =>
          keyOf(l2, entry.scale, entry.point_id),
        );
        log('[LP Mobile] grammar progress hydrated: %d point(s)', serverKeys.length);
        // Union, not replace: a mark made while signed out is the learner's too.
        const merged = new Set(deviceKeys ?? []);
        for (const key of serverKeys) merged.add(key);
        await persistDeviceKeys(merged);
        if (!cancelled) setCompleted(new Set(merged));
      } catch (error) {
        // A failed hydration leaves the device copy in place; the next open retries.
        hydratedFor.delete(hydrationKey);
        logwarn('[LP Mobile] grammar progress load failed: %s', String(error));
      } finally {
        if (!cancelled) setReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [l2, userId, authenticated]);

  const setComplete = useCallback<GrammarProgressValue['setComplete']>(
    async (scale, pointId, next) => {
      const key = keyOf(l2, scale, pointId);

      const apply = (value: boolean) => {
        const copy = new Set(deviceKeys ?? []);
        if (value) copy.add(key);
        else copy.delete(key);
        void persistDeviceKeys(copy);
        setCompleted(copy);
      };

      setPending((previous) => new Set(previous).add(key));
      let saved = true;
      try {
        if (authenticated) {
          const response = await authenticatedFetch(`${PYTHON_API_URL}/grammar/progress`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ l2, scale, point_id: pointId, completed: next }),
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
        }
        // Applied only once the write landed, so a failed save cannot look completed.
        apply(next);
        log('[LP Mobile] grammar progress %s %s:%s', next ? 'mark' : 'unmark', scale, pointId);
      } catch (error) {
        saved = false;
        logwarn(
          '[LP Mobile] grammar progress save failed for %s:%s: %s',
          scale,
          pointId,
          String(error),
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

  const completeSet = useMemo(() => completed, [completed]);
  return {
    ready,
    isComplete: (scale, pointId) => completeSet.has(keyOf(l2, scale, pointId)),
    isPending: (scale, pointId) => pending.has(keyOf(l2, scale, pointId)),
    setComplete,
  };
}
