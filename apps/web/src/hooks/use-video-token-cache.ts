'use client';

import { useEffect, useState, useMemo } from 'react';
import { useVideos } from '@langplayer/api-client';
import { TokenCache } from '@langplayer/utils';
import { logwarn } from '@/lib/logger';

/**
 * Fetches the pre-computed token cache for a video and makes it available
 * to subtitle components to avoid per-line /lemmatize-normalized API calls.
 *
 * @param videoId — Directus video ID (NOT the YouTube ID). Pass undefined
 *   to skip the fetch (e.g., while the video metadata is still loading).
 */
export function useVideoTokenCache(videoId: string | undefined, l2Code: string) {
  const { getVideoTokenCache } = useVideos();
  // A new video or a transition to preview must immediately drop the old cache.
  const source = useMemo(() => ({ videoId, l2Code, cache: new TokenCache() }), [videoId, l2Code]);
  const [ready, setReady] = useState<TokenCache | null>(null);

  useEffect(() => {
    if (!source.videoId || !source.l2Code) return;
    let cancelled = false;
    void getVideoTokenCache(source.videoId, source.l2Code)
      .then(data => {
        if (cancelled) return;
        if (data && typeof data === 'object') source.cache.load(data);
        setReady(source.cache);
      })
      .catch(err => {
        if (cancelled) return;
        logwarn('[VideoTokenCache] Failed to load:', err);
        setReady(source.cache);
      });
    return () => { cancelled = true; };
  }, [source, getVideoTokenCache]);

  return { cache: source.cache, loaded: !videoId || ready === source.cache };
}
