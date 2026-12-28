'use client';

import React, { createContext, useContext, useEffect, type ReactNode } from 'react';
import { useSession } from 'next-auth/react';
import { activateGiggyReaderOwner, applyGiggyReaderSettings } from '@/lib/giggy-reader';
import { useSettings } from '@/hooks/use-settings';
import type { SettingsV2, TokenizedTextSettings, DisplaySettings, PlaybackSettings, ReviewSettings, SearchSettings, L2Settings, DashboardSettings } from '@langplayer/shared';

interface SettingsContextValue extends Pick<ReturnType<typeof useSettings>, 'promoDismissals' | 'updatePromoDismissals'> {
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

  dashboard: DashboardSettings;
  updateDashboardWidget: (widgetId: string, enabled: boolean) => void;

  getL2: (code: string) => L2Settings;
  updateL2: (code: string, patch: Partial<L2Settings>) => void;
  ensureL2: (code: string) => void;

  /** Record the last-used L1/L2 pair in the cloud settings (cross-device login restore). */
  setLanguagePair: (l1: string, l2: string) => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function useOptionalSettingsContext(): SettingsContextValue | null { return useContext(SettingsContext); }

export function useSettingsContext(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error('useSettingsContext must be used within <SettingsProvider>');
  }
  return ctx;
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const value = useSettings();
  const {data: session, status} = useSession();
  const owner = session?.user?.id ?? null;
  useEffect(() => {
    if (status === 'loading') return;
    if (activateGiggyReaderOwner(owner) || !owner) return;
    if (!value.loaded || !value.cloudHydrated) return;
    const preferences: Record<string, string | null> = {};
    for (const [code, entry] of Object.entries(value.settings.l2)) {
      if (entry.speech.readerVoiceId !== undefined) preferences[code] = entry.speech.readerVoiceId;
    }
    applyGiggyReaderSettings(owner, preferences);
  }, [owner, status, value.loaded, value.cloudHydrated, value.settings.l2]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}
