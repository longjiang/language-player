'use client';

import { useState, useEffect, useRef } from 'react';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { useProgress } from '@/hooks/use-progress';
import { useExploreCache } from '@/providers/explore-cache-provider';
import { VideoGrid } from '@/components/video/video-grid';
import { LevelFilter } from '@/components/video/level-filter';
import { PromoCard } from '@/components/promo/promo-card';
import { PROMO_IDS, PLATFORM_LINKS } from '@langplayer/shared';
import { Puzzle } from 'lucide-react';
import { useVideos } from '@/hooks/use-videos';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { languageName, baseCode } from '@/lib/language-data';

export default function ExplorePage() {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const { level: savedLevel, loaded: progressLoaded } = useProgress(baseCode(l2.code));
  const [level, setLevel] = useState<number | undefined>(undefined);
  // Kids mode: shows recommended kids videos of ALL levels; mutually
  // exclusive with the level pills. When active, level is cleared.
  const [kidsMode, setKidsMode] = useState(false);
  // Default feed includes music & entertainment; the toggle below the pills
  // flips to the discovery feed (which excludes them).
  const [excludeMusic, setExcludeMusic] = useState(false);
  const exploreCache = useExploreCache();

  // Seed the filter from the user's saved level once on first load.
  // A ref tracks whether we've seeded so clicking "All" (undefined) isn't
  // overridden back to the saved level on re-render.
  const seededRef = useRef(false);

  useEffect(() => {
    if (!seededRef.current && progressLoaded && savedLevel !== undefined && !kidsMode) {
      seededRef.current = true;
      setLevel(savedLevel);
    }
  }, [progressLoaded, savedLevel, kidsMode]);

  // Defer the video fetch until progress is loaded AND the level filter
  // has been seeded, so we don't fire two requests (once without level,
  // once with the saved level).
  const deferFetch = !progressLoaded || (savedLevel !== undefined && !kidsMode && level === undefined);

  const { videos, loading, error, hasMore, loadMore, retry } = useVideos({
    l2: baseCode(l2.code),
    // Kids mode shows all levels, so drop the level when kids is active.
    level: kidsMode ? undefined : level,
    cache: exploreCache,
    defer: deferFetch,
    madeForKids: kidsMode,
    excludeMusic,
  });

  // ── Infinite scroll ─────────────────────────────────────────────
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && !loading) {
          loadMore();
        }
      },
      { rootMargin: '200px' },  // trigger 200px before the sentinel is visible
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loading, loadMore]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-3xl font-bold">
          {t('msg.explore_media_for', { l2: languageName(l2.code, l1.code) })}
        </h1>
        <p className="mt-1 text-muted-foreground">
          {t('msg.find_videos_matched')} •{' '}
          {l2.has.youtube ? t('msg.youtube_captions') : t('msg.translated_subtitles')}
          {l2.has.liveTV ? ` • ${t('msg.live_tv_available')}` : ''}
        </p>
      </div>

      {/* Level filter + Kids pill (kids & levels mutually exclusive) */}
      <div className="mb-3">
        <LevelFilter
          selected={level}
          onChange={setLevel}
          kidsSelected={kidsMode}
          onKidsChange={setKidsMode}
          l2Code={baseCode(l2.code)}
        />
      </div>

      {/* SPEC-133 A6 — streaming sites belong on the discovery surface: this is
          where the learner is choosing what to watch. Dismissible for good. */}
      <PromoCard
        promo={PROMO_IDS.webStreamingExtension}
        messageKey="promo.streaming_shows"
        actionLabelKey="platform.chrome_title"
        href={PLATFORM_LINKS.chrome}
        icon={Puzzle}
        className="mb-6"
      />

      {/* Exclude music & entertainment toggle (below the pills) — a shadcn/radix
          Switch, not a checkbox. */}
      <div className="mb-6 flex items-center gap-2">
        <Switch id="exclude-music-switch" checked={excludeMusic} onCheckedChange={setExcludeMusic} />
        <label
          htmlFor="exclude-music-switch"
          className="cursor-pointer select-none text-sm text-muted-foreground"
        >
          {t('filter.exclude_music_and_entertainment')}
        </label>
      </div>

      {/* Loading — first load */}
      {loading && videos.length === 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="overflow-hidden rounded-xl border border-border">
              <div className="aspect-video animate-pulse bg-muted" />
              <div className="space-y-2 p-3">
                <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Error state */}
      {error && videos.length === 0 && (
        <div className="flex flex-col items-center gap-4 rounded-2xl border-2 border-dashed border-destructive/30 p-12 text-center">
          <AlertCircle className="h-10 w-10 text-destructive" />
          <p className="text-muted-foreground">{error}</p>
          <Button variant="outline" onClick={retry}>{t('action.try_again')}</Button>
        </div>
      )}

      {/* Empty state */}
      {!loading && !error && videos.length === 0 && (
        <div className="rounded-2xl border-2 border-dashed border-border p-12 text-center">
          <p className="text-muted-foreground">
            {t('msg.no_videos_found')}
          </p>
        </div>
      )}

      {/* Video grid */}
      {videos.length > 0 && (
        <>
          <VideoGrid videos={videos} queueType="recommended" />

          {/* Infinite scroll sentinel + loading indicator */}
          <div ref={sentinelRef} className="mt-8 flex justify-center pb-8">
            {loading && hasMore && (
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            )}
            {!hasMore && (
              <p className="text-sm text-muted-foreground">
                {t('msg.end_of_list')}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
