import { useState, useEffect, useCallback, useRef } from 'react';
import * as SecureStore from 'expo-secure-store';
import { invalidateLevelCache } from './use-progress-level';
import { useAuth } from '@/contexts/AuthContext';
import { useUserDataColumns } from '@langplayer/api-client';
import { mergeStoredLevel } from '@langplayer/shared';
import { syncLogger } from '@/lib/logger';
import { enqueueSyncOp, subscribeEntity } from '@/lib/sync-engine';
import { getEntityCacheRow } from '@/lib/sync-db';

const { log, logwarn } = syncLogger;

const STORAGE_KEY = 'zthProgress'; // match Classic for migration compatibility
const SYNC_DEBOUNCE_MS = 3000;

interface L2Progress {
  level?: number | string | null;
  time?: number;
  hours?: number;
  weeklyHours?: number;
}

type ProgressStore = Record<string, L2Progress | null>;

/** Parse raw level value (number or numeric string) into a number, or undefined. */
function parseLevel(raw: unknown): number | undefined {
  if (typeof raw === 'number' && raw >= 1 && raw <= 7) return raw;
  if (typeof raw === 'string') {
    const n = Number(raw);
    if (n >= 1 && n <= 7) return n;
  }
  return undefined;
}

/**
 * Per-L2 learning progress (SPEC-039 5.2 row API).
 *
 * - SecureStore first (offline-capable)
 * - Authenticated: hydrate from GET /progress (server wins for level, max time)
 * - Changes: SecureStore immediately + debounced PUT /progress for this L2
 */
export function useProgress(l2Code: string) {
  const { user, loading } = useAuth();
  const { getProgress } = useUserDataColumns();
  const [progress, setProgress] = useState<L2Progress>({});
  const [loaded, setLoaded] = useState(false);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cloudLoadedUserId = useRef<string | null>(null);
  const prevUserIdRef = useRef<string | null | undefined>(undefined);
  const locallyEditedLevel = useRef(false);

  const syncToCloud = useCallback(async () => {
    try {
      const raw = await SecureStore.getItemAsync(STORAGE_KEY);
      if (!raw) return;
      const store: ProgressStore = JSON.parse(raw);
      const entry = store[l2Code];
      if (entry) {
        await enqueueSyncOp({
          entity: 'progress',
          entityId: l2Code,
          op: 'upsert',
          payload: {
            l2: l2Code,
            level: entry.level === null ? null : parseLevel(entry.level),
            ...(entry.level === null ? { clearLevel: true } : {}),
            time: entry.time,
            hours: entry.hours,
            weeklyHours: entry.weeklyHours,
          },
          updatedAt: Date.now(),
        });
        log('[progress] queued sync — l2:', l2Code, {
          level: parseLevel(entry.level),
          time: entry.time,
          weeklyHours: entry.weeklyHours,
        });
      }
    } catch (err) {
      logwarn('[progress] Cloud sync failed:', err);
    }
  }, [l2Code]);

  // ── Pull-merge bridge ──
  useEffect(() => {
    const unsub = subscribeEntity('progress', () => {
      void (async () => {
        try {
          const row = await getEntityCacheRow('progress', l2Code);
          if (!row) return;
          const payload = JSON.parse(row.payload) as {
            l2?: string;
            level?: number | null;
            time?: number;
            hours?: number;
            weeklyHours?: number;
          };
          if (payload.l2 !== l2Code) return;
          const raw = await SecureStore.getItemAsync(STORAGE_KEY);
          const store: ProgressStore = raw ? JSON.parse(raw) : {};
          if (row.deleted_at != null) {
            delete store[l2Code];
          } else {
            store[l2Code] = {
              ...store[l2Code],
              level: mergeStoredLevel(payload.level, store[l2Code]?.level),
              time: payload.time ?? store[l2Code]?.time,
              hours: payload.hours ?? store[l2Code]?.hours,
              weeklyHours: payload.weeklyHours ?? store[l2Code]?.weeklyHours,
            };
          }
          await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(store));
          invalidateLevelCache(l2Code);
          const current = store[l2Code];
          setProgress(current ? { ...current, level: parseLevel(current.level) } : {});
        } catch {
          // Corrupt payload — ignore.
        }
      })();
    });
    return unsub;
  }, [l2Code]);

  // ── Load from SecureStore on mount ──
  useEffect(() => {
    (async () => {
      try {
        const raw = await SecureStore.getItemAsync(STORAGE_KEY);
        if (raw) {
          const store: ProgressStore = JSON.parse(raw);
          const entry = store[l2Code];
          if (entry) {
            setProgress({ ...entry, level: parseLevel(entry.level) });
          }
        }
      } catch { /* corrupted data */ }
      setLoaded(true);
    })();
  }, [l2Code]);

  // ── Authenticated: hydrate from the row API ──
  useEffect(() => {
    if (!user || !loaded || cloudLoadedUserId.current === user.id) return;
    cloudLoadedUserId.current = user.id;
    let cancelled = false;
    (async () => {
      try {
        const res = await getProgress();
        if (cancelled) return;
        const cloud = res.progress ?? {};
        const raw = await SecureStore.getItemAsync(STORAGE_KEY);
        const local: ProgressStore = raw ? JSON.parse(raw) : {};
        const merged: ProgressStore = { ...local };
        for (const [code, cloudEntry] of Object.entries(cloud)) {
          if (!cloudEntry) continue;
          const localEntry = local[code];
          merged[code] = {
            level: code === l2Code && locallyEditedLevel.current ? localEntry?.level : mergeStoredLevel(cloudEntry.level, localEntry?.level),
            time: Math.max(cloudEntry.time ?? 0, localEntry?.time ?? 0),
            hours: cloudEntry.hours ?? localEntry?.hours,
            weeklyHours: cloudEntry.weeklyHours ?? localEntry?.weeklyHours,
          };
        }
        await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(merged));
        invalidateLevelCache();
        const currentEntry = merged[l2Code];
        if (currentEntry) {
          setProgress({ ...currentEntry, level: parseLevel(currentEntry.level) });
        }
      } catch (err) {
        logwarn('[progress] Could not load from server:', err);
      }
    })();
    return () => { cancelled = true; };
  }, [user, l2Code, loaded, getProgress]);

  // ── User change (logout/login): drop the previous user's in-memory state ──
  useEffect(() => {
    if (loading) return; // auth still restoring — don't treat boot as a user change
    const prev = prevUserIdRef.current;
    const next = user?.id ?? null;
    prevUserIdRef.current = next;
    if (prev === undefined) return; // initial boot — keep locally loaded state
    if (prev !== next) {
      cloudLoadedUserId.current = null;
      locallyEditedLevel.current = false;
      setProgress({});
      if (syncTimer.current) clearTimeout(syncTimer.current);
    }
  }, [user?.id, loading]);

  // ── Persist to SecureStore + debounced row sync ──
  const persist = useCallback((updates: Partial<L2Progress>) => {
    (async () => {
      try {
        const raw = await SecureStore.getItemAsync(STORAGE_KEY);
        const store: ProgressStore = raw ? JSON.parse(raw) : {};
        store[l2Code] = { ...store[l2Code], ...updates };
        await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(store));
        if ("level" in updates) invalidateLevelCache(l2Code);
        setProgress((prev) => ({ ...prev, ...updates }));
      } catch {}
    })();

    if (!user) return;
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(syncToCloud, SYNC_DEBOUNCE_MS);
  }, [l2Code, user, syncToCloud]);

  const setLevel = useCallback((level: number | undefined) => {
    locallyEditedLevel.current = true;
    invalidateLevelCache(l2Code);
    persist({ level: level ?? null });
  }, [persist, l2Code]);

  const setTime = useCallback((time: number) => persist({ time }), [persist]);

  /**
   * Re-read this L2's level from device storage.
   *
   * The profile level is edited through a different `useProgress` instance (the
   * Profile screen). A screen that stays mounted underneath it in the navigation
   * stack — the Media/Explore tab — keeps its own stale copy, so it re-reads on
   * focus (SPEC-004: the Explore filter tracks the profile level).
   */
  const reload = useCallback(async () => {
    try {
      const raw = await SecureStore.getItemAsync(STORAGE_KEY);
      const store: ProgressStore = raw ? JSON.parse(raw) : {};
      const entry = store[l2Code];
      setProgress(entry ? { ...entry, level: parseLevel(entry.level) } : {});
    } catch { /* corrupted data */ }
  }, [l2Code]);

  return {
    level: parseLevel(progress.level),
    time: progress.time,
    loaded,
    setLevel,
    setTime,
    reload,
  };
}
