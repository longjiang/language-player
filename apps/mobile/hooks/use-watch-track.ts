import { translationFetcher } from '@/lib/translation-fetch';
import { Platform } from 'react-native';
import { useEffect, useMemo, useState } from 'react';
import { loadWatchTrack, type WatchTrack } from '@langplayer/utils';
import type { SubtitleSyncedLine } from '@langplayer/shared';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { PYTHON_API_URL } from '@/lib/api-url';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscription } from '@/contexts/SubscriptionContext';

const platform = Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'mobile';
const empty: SubtitleSyncedLine[] = [];

export function useWatchTrack(video: string, language: string) {
  const { user, loading, token } = useAuth();
  const owner = loading || !token ? undefined : user?.id;
  const guest = !loading && !owner;
  const { isPro, confirmed } = useSubscription();
  const full = !!owner && isPro;
  // Object identity also disambiguates A → B → A and preview → full → preview.
  const ticket = useMemo(() => ({ video, language, owner, full }), [video, language, owner, full]);
  const [result, setResult] = useState<{ ticket: typeof ticket; track?: WatchTrack }>();
  useEffect(() => {
    if (!ticket.video || !ticket.language) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timeout = setTimeout(() => {
      controller.abort();
      setResult({ ticket });
    }, 60_000);
    const translate = translationFetcher(ticket.owner ?? null, 'watch');
    const request = (url: string, init: RequestInit) => url.endsWith('/watch/translate')
      ? translate(url, init)
      : (ticket.full ? authenticatedFetch : fetch)(url, init);
    void loadWatchTrack(request, PYTHON_API_URL,
      ticket.video, ticket.language, ticket.full ? String(ticket.owner) : undefined, platform, signal).then(
      track => { if (!signal.aborted) setResult({ ticket, track }); },
      () => { if (!signal.aborted) setResult({ ticket }); },
    ).finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [ticket]);
  const current = result?.ticket === ticket ? result : undefined;
  const track = current?.track;
  return {
    track, lines: track?.lines ?? empty, failed: !!current && !track,
    showLimit: !!track?.limited && (guest || (!!owner && confirmed && !isPro)),
  };
}
