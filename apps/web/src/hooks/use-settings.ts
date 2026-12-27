'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { useSession } from 'next-auth/react';
import { useUserDataColumns } from '@langplayer/api-client';
import { log, logwarn } from '@/lib/logger';
import {
  SETTINGS_STORAGE_KEY as STORAGE_KEY,
  isNewerSettings,
  parseSettingsStorageValue,
} from '@/lib/settings-storage';
import { pushSettingsDiag, readSettingsDiag } from '@langplayer/utils';
import type { KeyValueStorage } from '@langplayer/utils';
import {
  acknowledgesSettings, overlaySettings, settingsChanges, type SettingsChange,
  createSettingsV2,
  normalizeSettingsV2,
  applyLegacySeed,
  hasLegacySeedValues,
  mergeDashboardSettings,
  setDashboardWidgetPreference,
  L2_DEFAULTS,
} from '@langplayer/shared';
import type {
  PromoDismissals,
  SettingsV2,
  TokenizedTextSettings,
  DisplaySettings,
  PlaybackSettings,
  ReviewSettings,
  SearchSettings,
  L2Settings,
  LegacySettingsSeed,
} from '@langplayer/shared';

const SYNC_DEBOUNCE_MS = 3000;

/** localStorage adapter for the settings diagnostics ring buffer. */
const diagStorage: KeyValueStorage = {
  // A throwing `localStorage` (a hardened browser, a full quota) must not escape
  // as a rejected promise from a synchronous adapter: diagnostics are a
  // convenience, and they used to break `pushSettingsDiag` / the boot path.
  getItem: (key) => {
    try {
      return Promise.resolve(localStorage.getItem(key));
    } catch {
      return Promise.resolve(null);
    }
  },
  setItem: (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* best effort */
    }
    return Promise.resolve();
  },
};

/**
 * Unified settings hook (SPEC-039 5.2 row API).
 *
 * - localStorage key: `lp_settings`
 * - Authenticated: hydrate from GET /user-settings (settings_v2, pending field overlay)
 * - Changes: localStorage immediately + queued PATCH /user-settings
 */
export function useSettings() {
  const { data: session, status } = useSession();
  const { getUserSettings, patchUserSettings } = useUserDataColumns();
  const [settings, setSettings] = useState<SettingsV2>(() => createSettingsV2());
  const [loaded, setLoaded] = useState(false);
  const [cloudHydrated, setCloudHydrated] = useState(false);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * True once the in-memory settings came from a real source (a saved local
   * blob, a legacy migration, or a successful cloud hydrate). While false the
   * state is the pristine `createSettingsV2()` defaults and persisting it —
   * with a fresh `ts` — would overwrite the user's saved copy locally and,
   * via the queued PATCH, destroy it server-side (the exact failure mode
   * fixed in 32154e91, still reachable through persist-before-hydration
   * vectors like `ensureL2`). The guard in `persist` drops those writes.
   */
  const hydratedFromSource = useRef(false);

  /** Pre-V2 legacy values that are now per-L2, waiting for the first language
   *  entry to be created (see `migrateFromLegacy` / `ensureL2`). Transient —
   *  never persisted or synced. */
  const legacySeedRef = useRef<LegacySettingsSeed | null>(null);

  const owner = session?.user?.id;
  const pending = useRef(new Map<string, SettingsChange[]>());
  const confirmed = useRef('');
  const flushRef = useRef<() => void>(() => {});
  const schedule = useCallback((delay = SYNC_DEBOUNCE_MS) => {
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(() => flushRef.current(), delay);
  }, []);

  useEffect(() => {
    if (!owner) return;
    const prefix = 'lp_settings_edit:' + owner + ':';
    const queue = new Map<string, SettingsChange[]>();
    pending.current = queue;
    confirmed.current = '';
    let active = true;
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith(prefix)) queue.set(key, JSON.parse(localStorage.getItem(key)!));
      }
    } catch { log('[LP Web] settings queue unavailable'); }
    flushRef.current = async () => {
      if (!active || !queue.size) return;
      const keys: string[] = [];
      const changes: SettingsChange[] = [];
      for (const [key, batch] of queue) {
        if (changes.length + batch.length > 256) break;
        changes.push(...batch);
        keys.push(key);
      }
      try {
        const result = await patchUserSettings({ owner, changes });
        if (!active) return;
        if (!acknowledgesSettings(result, changes)) throw new Error('Missing settings acknowledgement');
        for (const key of keys) {
          queue.delete(key);
          try { localStorage.removeItem(key); } catch { /* replay is idempotent */ }
        }
        const cloud = result.settings_v2;
        if (cloud.ts >= confirmed.current) {
          confirmed.current = cloud.ts;
          const merged = overlaySettings(cloud, [...queue.values()].flat());
          setSettings(merged);
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(merged)); } catch { /* quota */ }
        }
        if (queue.size) schedule(0);
      } catch {
        if (active) schedule(15000);
      }
    };
    if (queue.size) schedule(0);
    return () => {
      active = false;
      if (syncTimer.current) clearTimeout(syncTimer.current);
      flushRef.current = () => {};
      pending.current = new Map();
    };
  }, [owner, patchUserSettings, schedule]);

  const persist = useCallback((s: SettingsV2, prev?: SettingsV2) => {
    const changes = prev ? settingsChanges(s, prev) : [];
    if (owner && changes.length) {
      const key = 'lp_settings_edit:' + owner + ':' + changes[0]!.id;
      pending.current.set(key, changes);
      try { localStorage.setItem(key, JSON.stringify(changes)); } catch { /* keep in memory */ }
      schedule(s.languagePair !== prev?.languagePair ? 0 : SYNC_DEBOUNCE_MS);
    }
    if (owner && !hydratedFromSource.current && !changes.length) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch { /* quota */ }
  }, [owner, schedule]);

  // ── Migrate from legacy keys ──
  // Returns null when no legacy keys exist: an empty local store must NOT be
  // persisted/synced (that would overwrite the user's cloud copy with
  // defaults — `createSettingsV2()` now stamps an epoch ts precisely so the
  // cloud row wins the LWW comparison on the next hydrate).
  //
  // Values that are now PER-L2 (translation, phonetics, traditional, speech)
  // cannot be written here: the legacy keys carry no language, and the app does
  // not know which L2 will be opened first. They go into `legacySeedRef` and are
  // applied by `ensureL2` when it creates the first language entry. (Until
  // 2026-09-11 these were stashed as `__migrated*` fields that NOTHING read, so
  // every recovered phonetics/traditional/speech value was silently dropped and
  // the dead fields were persisted into the blob.)
  const migrateFromLegacy = useCallback((): SettingsV2 | null => {
    try {
      let migrated = false;
      const newSettings = createSettingsV2();
      const seed: LegacySettingsSeed = {};
      const oldTranslation = localStorage.getItem('lp_show_translation');
      if (oldTranslation !== null) {
        try { seed.translation = JSON.parse(oldTranslation) as boolean; migrated = true; } catch {}
      }
      const oldPhonetics = localStorage.getItem('lp_show_phonetics');
      if (oldPhonetics !== null) {
        try { seed.phonetics = JSON.parse(oldPhonetics) as boolean; migrated = true; } catch {}
      }
      const oldTraditional = localStorage.getItem('lp_use_traditional');
      if (oldTraditional !== null) {
        try { seed.traditional = JSON.parse(oldTraditional) as boolean; migrated = true; } catch {}
      }
      const oldSrs = localStorage.getItem('zthSrsProgress');
      if (oldSrs) {
        try {
          const parsed = JSON.parse(oldSrs);
          if (parsed?.settings?.dailyNewLimit != null) {
            newSettings.review.dailyNewLimit = parsed.settings.dailyNewLimit;
            migrated = true;
          }
        } catch {}
      }
      const oldSpeech = localStorage.getItem('zthSpeechSettings');
      if (oldSpeech) {
        try {
          const parsed = JSON.parse(oldSpeech);
          if (parsed.voiceURI || parsed.rate != null) {
            seed.speech = { voiceURI: parsed.voiceURI ?? null, rate: parsed.rate };
            migrated = true;
          }
        } catch {}
      }
      if (!migrated) return null;
      if (hasLegacySeedValues(seed)) legacySeedRef.current = seed;
      // A real migration is a real write — stamp a fresh ts so the migrated
      // values win the LWW comparison on other devices.
      newSettings.ts = new Date().toISOString();
      return newSettings;
    } catch {
      return null;
    }
  }, []);

  // ── Load from localStorage on mount (with legacy migration) ──
  useEffect(() => {
    if (loaded) return;
    if (status === 'loading') return;

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.v === 2) {
          hydratedFromSource.current = true;
          const restored = normalizeSettingsV2(parsed);
          log('[settings] loaded local blob — ts:', restored.ts, 'review:', JSON.stringify(restored.review));
          void pushSettingsDiag(diagStorage, 'loaded local blob', { ts: restored.ts, review: restored.review });
          setSettings(restored);
          setLoaded(true);
          return;
        }
      }
      const migrated = migrateFromLegacy();
      if (migrated) {
        // A real migration is a real write — safe to persist even before the
        // cloud hydrate (it carries the user's legacy values).
        hydratedFromSource.current = true;
        log('[settings] migrated legacy keys — ts:', migrated.ts);
        void pushSettingsDiag(diagStorage, 'migrated legacy keys', { ts: migrated.ts, review: migrated.review });
        setSettings(migrated);
        persist(migrated);
      } else {
        log('[settings] no local blob — starting from defaults');
        void pushSettingsDiag(diagStorage, 'no local blob — starting from defaults');
      }
    } catch {
      logwarn('[settings] local blob corrupted — starting from defaults');
      void pushSettingsDiag(diagStorage, 'local blob corrupted — starting from defaults');
    }
    setLoaded(true);
  }, [status, loaded, migrateFromLegacy, persist]);

  // ── Cross-tab settings (SPEC-143) ──
  // Another tab writes the newer blob; this tab adopts it. The writing tab
  // owns the cloud PUT, so this listener only applies local state. A stale
  // event (equal/older ts) is ignored, which also prevents two tabs from
  // bouncing the same blob back and forth.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY || event.newValue == null) return;
      const incoming = parseSettingsStorageValue(event.newValue);
      if (!incoming) return;
      hydratedFromSource.current = true;
      log('[settings] cross-tab settings event received', {
        ts: incoming.ts,
        theme: incoming.display.theme,
      });
      setSettings((prev) =>
        isNewerSettings(incoming, prev)
          ? {
              ...incoming,
              // A tab writing with a newer top-level ts may still hold a stale
              // dashboard map. Merge per widget so an unrelated change cannot
              // undo a switch made here.
              dashboard: mergeDashboardSettings(prev.dashboard, incoming.dashboard),
            }
          : prev,
      );
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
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
    // Expose an on-demand dump for DevTools: window.__settingsDiag()
    if (typeof window !== 'undefined') {
      (window as any).__settingsDiag = () =>
        readSettingsDiag(diagStorage).then((events) => {
          log('[settings] diag history (window.__settingsDiag):', JSON.stringify(events));
          return events;
        });
    }
  }, []);

  // ── Authenticated: hydrate from the row API (pending field overlay) ──
  useEffect(() => {
    if (status !== 'authenticated') {
      setCloudHydrated(status === 'unauthenticated');
      return;
    }
    if (!loaded) return;
    const userId = session?.user?.id;
    if (!userId) return;
    setCloudHydrated(false);
    let cancelled = false;
    (async () => {
      try {
        const res = await getUserSettings();
        if (cancelled) return;
        // A definitive answer — even "no row yet" — means the current
        // defaults are a legitimate baseline (nothing saved to destroy).
        hydratedFromSource.current = true;
        const cloud = res.settings_v2;
        if (!cloud || cloud.v !== 2) {
          void pushSettingsDiag(diagStorage, 'GET /user-settings ok — no settings_v2 row', {});
          setCloudHydrated(true);
          return;
        }
        setSettings((prev) => {
          if (cloud.ts < confirmed.current) return prev;
          confirmed.current = cloud.ts;
          const merged = overlaySettings({
            ...cloud,
            dashboard: mergeDashboardSettings(prev.dashboard, normalizeSettingsV2(cloud).dashboard),
          }, [...pending.current.values()].flat());
          log('[settings] hydrate APPLY cloud', {
            cloudTs: cloud.ts,
            localTs: prev.ts,
            dailyNewLimit: merged.review.dailyNewLimit,
            dayStartHour: merged.review.dayStartHour,
          });
          void pushSettingsDiag(diagStorage, 'hydrate APPLY cloud', {
            cloudTs: cloud.ts,
            localTs: prev.ts,
            review: merged.review,
          });
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(merged)); } catch {}
          return merged;
        });
        setCloudHydrated(true);
      } catch (err) {
        if (cancelled) return;
        logwarn('[settings] Could not load from server:', err);
        void pushSettingsDiag(diagStorage, 'GET /user-settings FAILED', { error: String(err) });
        setCloudHydrated(true);
      }
    })();
    return () => { cancelled = true; };
  }, [status, loaded, session?.user?.id, getUserSettings]);

  // ── Global setters ──

  const updateTokenizedText = useCallback((patch: Partial<TokenizedTextSettings>) => {
    setSettings((prev) => {
      const next: SettingsV2 = {
        ...prev,
        ts: new Date().toISOString(),
        tokenizedText: { ...prev.tokenizedText, ...patch },
      };
      persist(next, prev);
      return next;
    });
  }, [persist]);

  const updateDisplay = useCallback((patch: Partial<DisplaySettings>) => {
    setSettings((prev) => {
      const next: SettingsV2 = {
        ...prev,
        ts: new Date().toISOString(),
        display: { ...prev.display, ...patch },
      };
      persist(next, prev);
      return next;
    });
  }, [persist]);

  const updatePlayback = useCallback((patch: Partial<PlaybackSettings>) => {
    setSettings((prev) => {
      const next: SettingsV2 = {
        ...prev,
        ts: new Date().toISOString(),
        playback: { ...prev.playback, ...patch },
      };
      persist(next, prev);
      return next;
    });
  }, [persist]);

  const updateReview = useCallback((patch: Partial<ReviewSettings>) => {
    setSettings((prev) => {
      const next: SettingsV2 = {
        ...prev,
        ts: new Date().toISOString(),
        review: { ...prev.review, ...patch },
      };
      persist(next, prev);
      return next;
    });
  }, [persist]);

  /** SPEC-133 §9.5 — record a promo dismissal in the synced blob. */
  const updatePromoDismissals = useCallback((next: PromoDismissals) => {
    setSettings((prev) => {
      const updated: SettingsV2 = {
        ...prev,
        ts: new Date().toISOString(),
        promoDismissals: next,
      };
      persist(updated, prev);
      return updated;
    });
  }, [persist]);

  const updateSearch = useCallback((patch: Partial<SearchSettings>) => {
    setSettings((prev) => {
      const next: SettingsV2 = {
        ...prev,
        ts: new Date().toISOString(),
        search: { ...prev.search, ...patch },
      };
      persist(next, prev);
      return next;
    });
  }, [persist]);

  /** SPEC-146 — switch one dashboard widget. The map is global; its timestamp
   *  is per widget so a stale cross-device blob cannot erase a newer choice. */
  const updateDashboardWidget = useCallback((widgetId: string, enabled: boolean) => {
    setSettings((prev) => {
      const now = new Date().toISOString();
      const next: SettingsV2 = {
        ...prev,
        ts: now,
        dashboard: setDashboardWidgetPreference(prev.dashboard, widgetId, enabled, now),
      };
      persist(next, prev);
      return next;
    });
  }, [persist]);

  // ── Per-L2 setter ──

  const updateL2 = useCallback((l2Code: string, patch: Partial<L2Settings>) => {
    setSettings((prev) => {
      const current = prev.l2[l2Code] ?? L2_DEFAULTS;
      const next: SettingsV2 = {
        ...prev,
        ts: new Date().toISOString(),
        l2: {
          ...prev.l2,
          [l2Code]: {
            tokenSpan: { ...current.tokenSpan, ...(patch.tokenSpan ?? {}) },
            display: { ...current.display, ...(patch.display ?? {}) },
            speech: { ...current.speech, ...(patch.speech ?? {}) },
            content: { ...current.content, ...(patch.content ?? {}) },
          },
        },
      };
      persist(next, prev);
      return next;
    });
  }, [persist]);

  const ensureL2 = useCallback((l2Code: string) => {
    setSettings((prev) => {
      if (prev.l2[l2Code]) return prev;
      // Seed the first language entry with any recovered pre-V2 legacy values
      // (translation / phonetics / traditional / speech). Applied here rather
      // than at migration time because the legacy keys carry no language — the
      // first L2 the learner opens is the one they came from. The seed is then
      // cleared so a second language starts from the plain defaults.
      const seed = legacySeedRef.current;
      const entry = seed && hasLegacySeedValues(seed)
        ? applyLegacySeed({ ...L2_DEFAULTS }, seed)
        : L2_DEFAULTS;
      if (seed && hasLegacySeedValues(seed)) {
        legacySeedRef.current = null;
        log('[settings] applied legacy seed to first language entry:', l2Code, JSON.stringify(seed));
      }
      const next: SettingsV2 = {
        ...prev,
        ts: new Date().toISOString(),
        l2: { ...prev.l2, [l2Code]: entry },
      };
      persist(next);
      return next;
    });
  }, [persist]);

  /** Record the learner's last-used L1/L2 pair in the cloud settings blob so
   *  after login (on any device) they land back on it instead of a fresh
   *  /language-select. Last-write-wins by the stamped ts. Pushed immediately
   *  (not debounced) because a language change navigates away and the debounced
   *  PUT would be dropped by the page unload. */
  const setLanguagePair = useCallback((l1: string, l2: string) => {
    setSettings((prev) => {
      const next: SettingsV2 = {
        ...prev,
        ts: new Date().toISOString(),
        languagePair: { l1, l2, updatedAt: new Date().toISOString() },
      };
      persist(next, prev);
      return next;
    });
  }, [persist]);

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
    cloudHydrated,

    dashboard: settings.dashboard,
    updateDashboardWidget,

    promoDismissals: settings.promoDismissals ?? {},
    updatePromoDismissals,

    getL2: (code: string): L2Settings => settings.l2[code] ?? L2_DEFAULTS,
    updateL2,
    ensureL2,
    setLanguagePair,
  };
}
