import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { baseCode } from '@langplayer/utils';
import { PYTHON_API_URL } from '@/lib/api-url';
import { authenticatedFetch } from '@/lib/authenticated-fetch';

type ChannelStatus = 'subscribed' | 'not_interested' | 'neutral';

interface ChannelPreference {
  channelId: string;
  l2: string;
  status: ChannelStatus;
}

/**
 * All channel preferences for the current user + L2, plus bulk reset actions
 * (SPEC-072). Per-channel subscribe/unsubscribe stays on
 * `useChannelPreference`.
 */
const EMPTY_CHANNEL_IDS: string[] = [];

export function useChannelPreferences(enabled = true) {
  const { user } = useAuth();
  const { l2Lang } = useLanguage();
  const userId = user?.id;
  const l2Code = baseCode(l2Lang.code);

  const scope = JSON.stringify([userId ?? null, l2Code]);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const sequence = useRef(0);
  const [state, setState] = useState<{ scope: string; subscribed: string[]; notInterested: string[]; loaded: boolean; valid: boolean } | null>(null);
  const subscribed = state?.scope === scope ? state.subscribed : EMPTY_CHANNEL_IDS;
  const notInterested = state?.scope === scope ? state.notInterested : EMPTY_CHANNEL_IDS;

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const request = ++sequence.current;
    const isCurrent = () => request === sequence.current && currentScope.current === scope;
    const empty = { scope, subscribed: EMPTY_CHANNEL_IDS, notInterested: EMPTY_CHANNEL_IDS, loaded: true, valid: true };
    if (!userId) {
      setState(empty);
      return;
    }
    try {
      const res = await authenticatedFetch(
        `${PYTHON_API_URL}/channel-preferences?l2=${encodeURIComponent(l2Code)}`,
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!isCurrent()) return;
      const prefs: ChannelPreference[] = data?.preferences ?? [];
      const l2Prefs = prefs.filter((p) => p.l2 === l2Code);
      setState({
        ...empty,
        subscribed: l2Prefs.filter((p) => p.status === 'subscribed').map((p) => p.channelId),
        notInterested: l2Prefs.filter((p) => p.status === 'not_interested').map((p) => p.channelId),
      });
    } catch {
      if (isCurrent()) setState((previous) => ({ ...(previous?.scope === scope ? previous : empty), loaded: true, valid: false }));
    }
  }, [enabled, l2Code, scope, userId]);

  useEffect(() => {
    void refresh();
    return () => { sequence.current++; };
  }, [refresh]);

  const reset = useCallback(
    async (channelIds: string[]) => {
      await Promise.all(
        channelIds.map((channelId) =>
          authenticatedFetch(`${PYTHON_API_URL}/channel-preferences`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ channelId, l2: l2Code, status: 'neutral' }),
          }),
        ),
      );
      await refresh();
    },
    [l2Code, refresh],
  );

  const resetSubscribed = useCallback(
    () => reset(subscribed),
    [reset, subscribed],
  );
  const resetNotInterested = useCallback(
    () => reset(notInterested),
    [reset, notInterested],
  );

  return {
    subscribed,
    notInterested,
    loaded: state?.scope === scope && state.loaded,
    valid: state?.scope === scope && state.valid,
    refresh,
    resetSubscribed,
    resetNotInterested,
  };
}
