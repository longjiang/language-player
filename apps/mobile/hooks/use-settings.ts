import { canMirrorSettingsPair } from '@/lib/settings-pair';
import { useState, useCallback, useEffect, useRef } from 'react';
import * as SecureStore from 'expo-secure-store';
import { useAuth } from '@/contexts/AuthContext';
import { useUserDataColumns } from '@langplayer/api-client';
import { bootLogger } from '@/lib/logger';
import { enqueueSyncOp, subscribeEntity } from '@/lib/sync-engine';
import { getEntityCacheRow, pendingSettings } from '@/lib/sync-db';
import {
  initOfflineMode,
  isOfflineModeEnabled,
  setOfflineModeEnabled,
} from '@/lib/offline-mode';
import {
  settingsChanges, overlaySettings, type SettingsChange,
  createSettingsV2,
  normalizeSettingsV2,
  mergeDashboardSettings,
  setDashboardWidgetPreference,
  L2_DEFAULTS,
} from '@langplayer/shared';
import { pushSettingsDiag, readSettingsDiag } from '@langplayer/utils';
import type { KeyValueStorage } from '@langplayer/utils';
import type {
  SettingsV2,
  TokenizedTextSettings,
  DisplaySettings,
  PlaybackSettings,
  ReviewSettings,
  SearchSettings,
  L2Settings,
} from '@langplayer/shared';

const { log, logwarn } = bootLogger;

const STORAGE_KEY = 'lp_settings';


/** SecureStore adapter for the settings diagnostics ring buffer. */
const diagStorage: KeyValueStorage = {
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value),
};

/**
 * Unified settings hook (SPEC-039 5.2 row API).
 *
 * - SecureStore replaces localStorage
 * - Authenticated: hydrate from GET /user-settings (settings_v2, pending field overlay)
 * - Changes: SecureStore immediately + durable settings field outbox
 */
export function useSettings() {
  const { user, loading } = useAuth();
  const { getUserSettings } = useUserDataColumns();
  const [settings, setSettings] = useState<SettingsV2>(() => createSettingsV2());
  const [loaded, setLoaded] = useState(false);
  const [cloudHydrated, setCloudHydrated] = useState(false);
  const [offlineMode, setOfflineModeState] = useState<boolean>(() => isOfflineModeEnabled());
  const writing = useRef(new Map<string, SettingsChange[]>());
  const confirmed = useRef('');
  const [restoredUserId, setRestoredUserId] = useState<string | null>(null);
  const userId = user?.id;
  const prevUserIdRef = useRef<string | null | undefined>(undefined);
  /**
   * True once the in-memory settings came from a real source (a saved
   * SecureStore blob or a successful cloud hydrate). While false the state is
   * the pristine `createSettingsV2()` defaults (e.g. after the user-change
   * reset or a fresh install) and persisting it — with a fresh ts — would
   * overwrite the saved copy locally and, via the outbox, destroy it
   * server-side (the same failure mode 32154e91 fixed on web, still reachable
   * through persist-before-hydration vectors like `ensureL2`). The guard in
   * `persist` drops those writes and logs them.
   */
  const hydratedFromSource = useRef(false);

  // Local-only network kill switch: stored separately from SettingsV2 and
  // never included in the cloud PUT, so it never syncs to the account.
  useEffect(() => {
    void initOfflineMode().then((value) => setOfflineModeState(value));
  }, []);

  const setOfflineMode = useCallback((value: boolean) => {
    setOfflineModeState(value);
    return setOfflineModeEnabled(value);
  }, []);

  // ── Load from SecureStore ──
  useEffect(() => {
    (async () => {
      try {
        const raw = await SecureStore.getItemAsync(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<SettingsV2>;
          if (parsed.v === 2) {
            const restored = normalizeSettingsV2(parsed);
            hydratedFromSource.current = true;
            log('[settings] loaded local blob — ts:', restored.ts,
              'review:', JSON.stringify(restored.review));
            void pushSettingsDiag(diagStorage, 'loaded local blob', { ts: restored.ts, review: restored.review });
            setSettings(restored);
          } else {
            log('[settings] local blob has v !== 2 — starting from defaults');
            void pushSettingsDiag(diagStorage, 'local blob has v !== 2 — starting from defaults');
          }
        } else {
          log('[settings] no local blob — starting from defaults');
          void pushSettingsDiag(diagStorage, 'no local blob — starting from defaults');
        }
      } catch {
        logwarn('[settings] local blob corrupted — starting from defaults');
        void pushSettingsDiag(diagStorage, 'local blob corrupted — starting from defaults');
      }
      setLoaded(true);
    })();
  }, []);

  // ── Boot: log the recent settings diagnostics history (survives reloads,
  //    so a reset that happened in a previous session is still explainable) ──
  useEffect(() => {
    void readSettingsDiag(diagStorage).then((events) => {
      const tail = events.slice(-12);
      if (tail.length > 0) {
        log('[settings] recent diagnostics:', tail);
      }
    });
  }, []);

  const applyCloud = useCallback(async (cloud: SettingsV2, owner: string) => {
    const queued = await pendingSettings(owner);
    if (prevUserIdRef.current !== owner || cloud.ts < confirmed.current) return;
    confirmed.current = cloud.ts;
    setSettings(prev => {
      if (prevUserIdRef.current !== owner || cloud.ts < confirmed.current) return prev;
      const merged = overlaySettings({
        ...cloud,
        dashboard: mergeDashboardSettings(prev.dashboard, normalizeSettingsV2(cloud).dashboard),
      }, [...queued, ...[...writing.current.values()].flat()]);
      SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(merged)).catch(() => {});
      return merged;
    });
  }, []);

  // ── Authenticated: hydrate from the row API (pending field overlay) ──
  useEffect(() => {
    if (!loaded || loading) return;
    setRestoredUserId(null);
    if (!userId) {
      setCloudHydrated(true);
      return;
    }
    if (offlineMode) {
      log('[settings] hydrate skipped — offlineMode is on');
      setCloudHydrated(true);
      return;
    }
    setCloudHydrated(false);
    let cancelled = false;
    (async () => {
      try {
        const res = await getUserSettings();
        if (cancelled) return;
        // A definitive answer — even "no row yet" — means the current
        // defaults are a legitimate baseline (nothing saved to destroy).
        hydratedFromSource.current = true;
        setRestoredUserId(userId);
        const cloud = res.settings_v2;
        log('[settings] GET /user-settings ok — user:', userId,
          'cloud v:', cloud?.v, 'cloud ts:', cloud?.ts,
          'cloud review:', JSON.stringify(cloud?.review ?? null));
        if (!cloud || cloud.v !== 2) {
          void pushSettingsDiag(diagStorage, 'GET /user-settings ok — no settings_v2 row', {});
          setCloudHydrated(true);
          return;
        }
        await applyCloud(cloud, userId);
        if (cancelled) return;
        setCloudHydrated(true);
      } catch (err) {
        if (cancelled) return;
        logwarn('[settings] GET /user-settings failed — user:', userId, err);
        void pushSettingsDiag(diagStorage, 'GET /user-settings FAILED', { error: String(err) });
        setCloudHydrated(true);
      }
    })();
    return () => { cancelled = true; };
  }, [userId, loading, loaded, getUserSettings, offlineMode, applyCloud]);

  // ── User change (logout/login): drop the previous user's in-memory state ──
  useEffect(() => {
    if (loading) return; // auth still restoring — don't treat boot as a user change
    const prev = prevUserIdRef.current;
    const next = user?.id ?? null;
    prevUserIdRef.current = next;
    if (prev === undefined) return; // initial boot — keep locally loaded state
    if (prev !== next) {
      hydratedFromSource.current = false; // in-memory state is fresh defaults again
      setCloudHydrated(next === null || offlineMode);
      log('[settings] user changed — resetting local settings',
        { from: prev, to: next });
      void pushSettingsDiag(diagStorage, 'user changed — resetting local settings', {
        from: prev,
        to: next,
      });
      setSettings(createSettingsV2());
      writing.current.clear();
      confirmed.current = "";
      if (next === null) {
        // Logged out: reflect the wipe's Offline Mode reset in the UI state.
        setOfflineModeState(false);
      }
    }
  }, [user?.id, loading]);

  // Enqueue each edit immediately. SQLite owns network retry and replay.
  const persist = useCallback((s: SettingsV2, prev: SettingsV2) => {
    const changes = settingsChanges(s, prev);
    if (!changes.length && !hydratedFromSource.current && userId) return;
    SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(s)).catch(() => {});
    if (!userId || !changes.length) return;
    const { id, at } = changes[0]!;
    writing.current.set(id, changes);
    const save = async () => {
      if (prevUserIdRef.current !== userId || !writing.current.has(id)) return;
      try {
        await enqueueSyncOp({
          entity: 'settings', entityId: 'v2', op: 'upsert',
          payload: { owner: userId, changes }, updatedAt: at,
        });
        writing.current.delete(id);
      } catch {
        log('[LP Mobile] retrying settings outbox insert');
        setTimeout(save, 5000);
      }
    };
    void save();
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    return subscribeEntity('settings', () => {
      void (async () => {
        const row = await getEntityCacheRow('settings', 'v2');
        if (!row || row.deleted_at != null) return;
        const { settings_v2: cloud, owner } = JSON.parse(row.payload);
        if ((!owner || owner === userId) && cloud?.v === 2) await applyCloud(cloud, userId);
      })().catch(() => log('[LP Mobile] settings pull unavailable'));
    });
  }, [userId, applyCloud]);

  // ── SSR-safe updates (write-through) ──
  // `update` accepts either a patch or a patch-builder receiving the latest
  // `prev`, so section setters never build their patch from a stale render
  // closure (two rapid updates to the same section used to lose the first).
  const update = useCallback(
    (patch: Partial<SettingsV2> | ((prev: SettingsV2) => Partial<SettingsV2>)) => {
      setSettings((prev) => {
        const applied = typeof patch === 'function' ? patch(prev) : patch;
        // No-op patch (e.g. ensureL2 when the section already exists) — do
        // not bump ts or re-persist, which would re-rank LWW for nothing.
        if (Object.keys(applied).length === 0) return prev;
        const next = { ...prev, ...applied, ts: new Date().toISOString() };
        persist(next, prev);
        return next;
      });
    },
    [persist],
  );

  const updateTokenizedText = useCallback(
    (patch: Partial<TokenizedTextSettings>) =>
      update((prev) => ({ tokenizedText: { ...prev.tokenizedText, ...patch } })),
    [update],
  );

  const updateDisplay = useCallback(
    (patch: Partial<DisplaySettings>) =>
      update((prev) => ({ display: { ...prev.display, ...patch } })),
    [update],
  );

  const updatePlayback = useCallback(
    (patch: Partial<PlaybackSettings>) =>
      update((prev) => ({ playback: { ...prev.playback, ...patch } })),
    [update],
  );

  const updateReview = useCallback(
    (patch: Partial<ReviewSettings>) =>
      update((prev) => ({ review: { ...prev.review, ...patch } })),
    [update],
  );

  const updateSearch = useCallback(
    (patch: Partial<SearchSettings>) =>
      update((prev) => ({ search: { ...prev.search, ...patch } })),
    [update],
  );

  /** SPEC-146 — switch one dashboard widget. The map is global; its timestamp
   *  is per widget so a stale cross-device blob cannot erase a newer choice. */
  const updateDashboardWidget = useCallback(
    (widgetId: string, enabled: boolean) =>
      update((prev) => {
        const now = new Date().toISOString();
        return {
          dashboard: setDashboardWidgetPreference(prev.dashboard, widgetId, enabled, now),
        };
      }),
    [update],
  );

  const getL2 = useCallback(
    (code: string): L2Settings => settings.l2[code] ?? { ...L2_DEFAULTS },
    [settings.l2],
  );

  const updateL2 = useCallback(
    (code: string, patch: Partial<L2Settings>) =>
      update((prev) => ({
        l2: {
          ...prev.l2,
          [code]: { ...(prev.l2[code] ?? L2_DEFAULTS), ...patch },
        },
      })),
    [update],
  );

  const ensureL2 = useCallback(
    (code: string) => {
      update((prev) => {
        if (prev.l2[code]) return {};
        return { l2: { ...prev.l2, [code]: { ...L2_DEFAULTS } } };
      });
    },
    [update],
  );

  /** Record the learner's last-used L1/L2 pair in the cloud settings (via the
   *  sync outbox) so after login on any device they land back on it instead of
   *  a fresh select-language screen. Last-write-wins by the stamped ts. */
  const setLanguagePair = useCallback(
    (l1: string, l2: string) =>
      update((prev) => prev.languagePair?.l1 === l1 && prev.languagePair.l2 === l2
        ? {}
        : { languagePair: { l1, l2, updatedAt: new Date().toISOString() } }),
    [update],
  );

  return {
    settings,
    loaded,
    tokenizedText: settings.tokenizedText,
    updateTokenizedText,
    display: settings.display,
    updateDisplay,
    playback: settings.playback,
    updatePlayback,
    review: settings.review,
    updateReview,
    search: settings.search,
    updateSearch,
    dashboard: settings.dashboard,
    updateDashboardWidget,
    cloudHydrated,
    canMirrorPair: canMirrorSettingsPair(userId, restoredUserId, loaded && !loading && !offlineMode),
    offlineMode,
    setOfflineMode,
    getL2,
    updateL2,
    ensureL2,
    setLanguagePair,
  };
}
