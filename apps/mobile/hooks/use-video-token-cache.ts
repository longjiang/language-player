import { useEffect, useState, useMemo } from 'react';
import { useVideos } from '@langplayer/api-client';
import { logwarn } from '@/lib/logger';

class TokenCache {
  private _cache = new Map<string, any>();

  load(data: Record<string, any>) {
    for (const [key, value] of Object.entries(data)) {
      this._cache.set(key, value);
    }
  }

  get(text: string) { return this._cache.get(text); }
  has(text: string) { return this._cache.has(text); }
}

/**
 * Fetches pre-computed token cache for a video to avoid per-line API calls.
 * Ported from apps/web/src/hooks/use-video-token-cache.ts.
 *
 * @param videoId — Directus video ID (NOT the YouTube ID). Pass an empty string
 *   to skip the fetch (e.g., while the video metadata is still loading).
 */
export function useVideoTokenCache(videoId: string, l2Code: string) {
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
