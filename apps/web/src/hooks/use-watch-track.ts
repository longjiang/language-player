import { useEffect, useMemo, useState } from 'react';
import { loadWatchTrack, type WatchTrack } from '@langplayer/utils';
import type { SubtitleSyncedLine } from '@langplayer/shared';
import { authenticatedFetch, authenticatedTranslationFetch } from '@/lib/authenticated-fetch';
import { PYTHON_API_URL } from '@/lib/api-url';
import { useSession } from 'next-auth/react';
import { useSubscriptionContext } from '@/providers/subscription-provider';

const empty: SubtitleSyncedLine[] = [];

export function useWatchTrack(video: string, language: string) {
  const { data, status } = useSession();
  const owner = status === 'authenticated' ? data?.user?.id : undefined;
  const guest = status === 'unauthenticated';
  const { isPro, confirmed } = useSubscriptionContext();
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
    const request=(url:string,init:RequestInit)=>url.endsWith('/watch/translate')?authenticatedTranslationFetch(ticket.owner?String(ticket.owner):null,url,{...init,headers:{...(init.headers as Record<string,string>),'X-LP-Surface':'watch'}}):(ticket.full?authenticatedFetch:fetch)(url,init);
    void loadWatchTrack(request, PYTHON_API_URL,
      ticket.video, ticket.language, ticket.full ? String(ticket.owner) : undefined, 'web', signal).then(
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
