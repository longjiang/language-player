'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import type { YouTubeVideo } from '@langplayer/shared';
import type { VideoListResult } from '@/lib/video-service';
import { dropUnavailableVideos } from '@/lib/video-availability';

interface UseVideosOptions {
  l2: string;
  level?: number;
  pageSize?: number;
  /** Optional cache provider — preserves results across page navigations. */
  cache?: {
    get: (key: string) => { videos: YouTubeVideo[]; hasMore: boolean; error: string | null } | null;
    set: (key: string, entry: { videos: YouTubeVideo[]; hasMore: boolean; error: string | null }) => void;
  };
  /** When true, skip the fetch — wait until this becomes false. */
  defer?: boolean;
  /** An optional owner/feed identity for rejecting late dashboard responses. */
  requestTag?: string;
  /** API endpoint path (default: /api/videos/recommend). */
  endpoint?: string;
  /** When true, request kids-only videos (made_for_kids) and ignore level. */
  madeForKids?: boolean;
  /** When true, exclude music & entertainment (category_mode=discovery). */
  excludeMusic?: boolean;
  /** SPEC-140: only this YouTube category id (`categories` on the wire). */
  category?: number;
  /** SPEC-140: only this locale tag (matched exactly against `locale`). */
  locale?: string;
}

interface UseVideosResult {
  videos: YouTubeVideo[];
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  loadMore: () => void;
  retry: () => void;
  /** Identity of the last successful response (including an empty result). */
  successfulTag: string | null;
}

function cacheKey(
  l2: string,
  level: number | undefined,
  endpoint: string,
  madeForKids?: boolean,
  excludeMusic?: boolean,
  category?: number,
  locale?: string,
): string {
  // SPEC-140: the category/locale filters are part of the identity of a feed,
  // so restoring a cached page can never show a different filter's videos.
  const filters = `${category ?? 'allCats'}:${locale ?? 'allLocales'}`;
  const base = `${l2}:${level ?? 'all'}:${madeForKids ? 'kids' : 'allAges'}:${excludeMusic ? 'noMusic' : 'mixed'}:${filters}`;
  return endpoint === '/api/videos/recommend' ? base : `${endpoint}:${base}`;
}

export function useVideos({ l2, level, pageSize = 12, cache, defer, requestTag, endpoint = '/api/videos/recommend', madeForKids, excludeMusic, category, locale }: UseVideosOptions): UseVideosResult {
  const key = cacheKey(l2, level, endpoint, madeForKids, excludeMusic, category, locale);

  const identity = requestTag ?? key;
  const activeIdentity = useRef(identity);
  activeIdentity.current = identity;
  const request = useRef<AbortController | null>(null);
  const [successfulTag, setSuccessfulTag] = useState<string | null>(null);
  useEffect(() => () => request.current?.abort(), [identity, defer]);

  // Restore from cache on mount / level change if available
  const [videos, setVideos] = useState<YouTubeVideo[]>(() => {
    if (cache) {
      const entry = cache.get(key);
      if (entry) return entry.videos;
    }
    return [];
  });
  const [loading, setLoading] = useState(() => {
    // If we restored from cache, we're not loading
    if (cache && cache.get(key)) return false;
    return true;
  });
  const [error, setError] = useState<string | null>(() => {
    if (cache) return cache.get(key)?.error ?? null;
    return null;
  });
  const [hasMore, setHasMore] = useState(() => {
    if (cache) return cache.get(key)?.hasMore ?? true;
    return true;
  });
  const [page, setPage] = useState(1);

  const fetchVideos = useCallback(
    async (pageNum: number, append = false) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      const current = () => !controller.signal.aborted && activeIdentity.current === identity;
      setLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams();
        params.set('l2', l2);
        if (level) params.set('level', String(level));
        params.set('page', String(pageNum));
        params.set('page_size', String(pageSize));
        // Category-mode contract: mixed (default) includes music & entertainment;
        // the exclude-music toggle flips to discovery. The default feed excludes
        // made_for_kids videos (made_for_kids=0); only the Kids pill requests
        // kids videos (made_for_kids=1) and drops the level to show all levels.
        params.set('category_mode', excludeMusic ? 'discovery' : 'mixed');
        params.set('made_for_kids', madeForKids ? '1' : '0');
        // SPEC-140 content filters — hard filters on the recommendation call.
        if (category != null) params.set('categories', String(category));
        if (locale) params.set('locale', locale);

        const res = await fetch(`${endpoint}?${params}`, { signal: controller.signal });
        if (!res.ok) throw new Error(`Failed to load videos (${res.status})`);

        const data: VideoListResult = await res.json();
        // SPEC-138: a video whose YouTube cover no longer exists is dropped
        // here, while the grid is still showing its loading skeleton.
        const newVideos = await dropUnavailableVideos(data.videos ?? []);
        if (!current()) return;

        setVideos((prev) => {
          const combined = append ? [...prev, ...newVideos] : newVideos;
          // Deduplicate by youtube_id — API pagination may return overlapping
          // results, and race conditions between StrictMode double-invoke and
          // cache restoration can produce duplicate entries.
          const seen = new Set<string>();
          const updated = combined.filter((v) => {
            const id = v.youtube_id;
            if (!id || seen.has(id)) return false;
            seen.add(id);
            return true;
          });
          // Update cache so navigating back restores instantly
          if (cache) {
            cache.set(key, { videos: updated, hasMore: data.hasMore, error: null });
          }
          return updated;
        });
        setHasMore(data.hasMore);
        setSuccessfulTag(identity);
      } catch (err: any) {
        if (current()) setError(err.message ?? 'Failed to load videos');
      } finally {
        if (current()) setLoading(false);
      }
    },
    [l2, level, pageSize, cache, key, identity, endpoint, madeForKids, excludeMusic, category, locale],
  );

  // Need to track the current key for the fetchEffect
  const fetchVideosRef = useRef(fetchVideos);
  fetchVideosRef.current = fetchVideos;

  // When the cache key changes (e.g. user clicks a different level filter),
  // immediately clear videos to show suspense skeletons. The main effect
  // below will then restore from cache or fetch fresh data.
  useEffect(() => {
    if (defer) return;
    // Only clear if we don't have a cache hit for the new key
    if (!cache?.get(key)) {
      setVideos([]);
      setLoading(true);
      setError(null);
      setHasMore(true);
      setPage(1);
    }
  }, [key, cache, defer, identity]);

  // Fetch on mount and when filter changes — restore from cache if available,
  // otherwise fetch. Cache restoration is idempotent so StrictMode double-invoke
  // is harmless — both invocations hit the cache and skip the fetch.
  useEffect(() => {
    // Deferred — don't fetch or restore until ready
    if (defer) return;

    // If cache has data for this key, restore it now. This handles the case
    // where the key changed (e.g. level filter) and useState initializers
    // already ran for the previous key — they don't re-run on key change.
    if (cache) {
      const entry = cache.get(key);
      if (entry) {
        setVideos(entry.videos);
        setHasMore(entry.hasMore);
        setError(entry.error);
        setLoading(false);
        // Restore page so "Load More" continues from the right position
        setPage(Math.floor(entry.videos.length / pageSize) + 1);
        return;
      }
    }
    setPage(1);
    fetchVideosRef.current(1, false);
  }, [key, cache, defer, identity, pageSize]);

  const loadMore = useCallback(() => {
    if (loading || !hasMore) return;
    const nextPage = page + 1;
    setPage(nextPage);
    fetchVideos(nextPage, true);
  }, [loading, hasMore, page, fetchVideos]);

  const retry = useCallback(() => {
    fetchVideos(page, page > 1);
  }, [fetchVideos, page]);

  return { videos, loading, error, hasMore, loadMore, retry, successfulTag };
}
