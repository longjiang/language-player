import React, { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { applyReaderVoiceSettings } from '@/lib/giggy-reader';
import { useSettings } from '@/hooks/use-settings';
import { useLanguage } from '@/contexts/LanguageContext';
import type {
  SettingsV2,
  TokenizedTextSettings,
  DisplaySettings,
  PlaybackSettings,
  ReviewSettings,
  SearchSettings,
  L2Settings,
  DashboardSettings,
} from '@langplayer/shared';

interface SettingsContextValue {
  settings: SettingsV2;
  loaded: boolean;
  cloudHydrated: boolean;

  tokenizedText: TokenizedTextSettings;
  updateTokenizedText: (patch: Partial<TokenizedTextSettings>) => void;
  display: DisplaySettings;
  updateDisplay: (patch: Partial<DisplaySettings>) => void;
  playback: PlaybackSettings;
  updatePlayback: (patch: Partial<PlaybackSettings>) => void;
  review: ReviewSettings;
  updateReview: (patch: Partial<ReviewSettings>) => void;
  search: SearchSettings;
  updateSearch: (patch: Partial<SearchSettings>) => void;
  /** Dashboard widget visibility (SPEC-146): one global id→boolean map. */
  dashboard: DashboardSettings;
  updateDashboardWidget: (widgetId: string, enabled: boolean) => void;

  /** Local-only network kill switch (never synced to the account). */
  offlineMode: boolean;
  setOfflineMode: (value: boolean) => Promise<void>;

  getL2: (code: string) => L2Settings;
  updateL2: (code: string, patch: Partial<L2Settings>) => void;
  ensureL2: (code: string) => void;
  /** Convenience: toggle Chinese script variant for the given L2 code. */
  setUseTraditional: (l2Code: string, value: boolean) => void;
  /** Record the last-used L1/L2 pair in the cloud settings (cross-device login restore). */
  setLanguagePair: (l1: string, l2: string) => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function useSettingsContext(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettingsContext must be used within <SettingsProvider>');
  return ctx;
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const settings = useSettings();
  const {user} = useAuth();
  const priorOwner = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const owner = user?.id ?? null;
    if (priorOwner.current !== owner) { priorOwner.current = owner; return; }
    if (!user?.id || !settings.loaded || !settings.cloudHydrated) return;
    const preferences: Record<string, string | null> = {};
    for (const [code, entry] of Object.entries(settings.settings.l2)) {
      if (entry.speech.readerVoiceId !== undefined) preferences[code] = entry.speech.readerVoiceId;
    }
    applyReaderVoiceSettings(user.id, preferences);
  }, [user?.id, settings.loaded, settings.cloudHydrated, settings.settings.l2]);
  const { l1Lang, l2Lang } = useLanguage();

  // Record the last-used pair in the cloud settings whenever the learner's
  // language changes. LanguageContext writes the pair to SecureStore; this
  // mirrors it into the synced settings blob so a future login on another
  // device restores it. Re-runs after cloud hydration so an early (pre-
  // hydration) mount still syncs once the row is applied.
  const l1Code = l1Lang?.code;
  const l2Code = l2Lang?.code;
  useEffect(() => {
    // A failed or pending GET must never turn defaults into a newer write.
    if (!settings.canMirrorPair || !l1Code || !l2Code) return;
    settings.setLanguagePair(l1Code, l2Code);
  }, [l1Code, l2Code, settings.canMirrorPair]); // eslint-disable-line react-hooks/exhaustive-deps

  const value: SettingsContextValue = {
    ...settings,
    setUseTraditional: (l2Code: string, value: boolean) => {
      const current = settings.getL2(l2Code);
      settings.updateL2(l2Code, {
        display: { ...current.display, traditional: value },
      });
    },
  };
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}
