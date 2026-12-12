'use client';

import { useEffect, useRef, useCallback, useState } from 'react';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { useProgress } from '@/hooks/use-progress';
import { useExploreCache } from '@/providers/explore-cache-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { VideoGrid } from '@/components/video/video-grid';
import { LevelFilter } from '@/components/video/level-filter';
import { ContentFilterBar } from '@/components/video/content-filter-bar';
import { StreamingExtensionBanner } from '@/components/promo/streaming-extension-banner';
import { useVideos } from '@/hooks/use-videos';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { languageName, baseCode } from '@/lib/language-data';
import { log } from '@/lib/logger';
import {
  EMPTY_CONTENT_FACETS,
  exploreFeedFilters,
  isExcludeMusicOverridden,
  needsProfileLevelResync,
  resolveExploreSelection,
  selectionForLevel,
  withExploreSelection,
  type ContentFacets,
  type ExploreFilterSettings,
  type ExplorePillSelection,
} from '@langplayer/shared';

export default function ExplorePage() {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const l2Code = baseCode(l2.code);
  const { level: profileLevel, loaded: progressLoaded } = useProgress(l2Code);
  const { getL2, updateL2, loaded: settingsLoaded, cloudHydrated } = useSettingsContext();
  const exploreCache = useExploreCache();

  // ── Filters are a per-L2 preference (SPEC-004) ─────────────────
  // One persisted value backs the mutually-exclusive pill group, so All /
  // level / Kids can never be saved in an inconsistent combination. `null`
  // means the learner never chose → follow the profile level.
  const explore = getL2(l2Code).content.explore;
  const { level, kids } = resolveExploreSelection(explore.selection, profileLevel);
  const selection: ExplorePillSelection = kids ? 'kids' : selectionForLevel(level);

  const writeExplore = useCallback(
    (patch: Partial<ExploreFilterSettings>) => {
      const current = getL2(l2Code).content;
      updateL2(l2Code, {
        content: { ...current, explore: { ...current.explore, ...patch } },
      });
    },
    [getL2, l2Code, updateL2],
  );

  const handleSelection = useCallback(
    (next: ExplorePillSelection) => {
      log('[LP Web] explore: filter selection', {
        l2: l2Code,
        selection: next,
        profileLevel: profileLevel ?? null,
      });
      writeExplore(withExploreSelection(getL2(l2Code).content.explore, next, profileLevel));
    },
    [getL2, l2Code, profileLevel, writeExplore],
  );

  const handleExcludeMusic = useCallback(
    (excludeMusic: boolean) => {
      log('[LP Web] explore: exclude music', { l2: l2Code, excludeMusic });
      writeExplore({ excludeMusic });
    },
    [l2Code, writeExplore],
  );

  // ── SPEC-140 category / locale filters ─────────────────────────
  const handleCategory = useCallback(
    (category: number | null) => {
      log('[LP Web] explore: category filter', { l2: l2Code, category });
      writeExplore({ category });
    },
    [l2Code, writeExplore],
  );

  const handleLocale = useCallback(
    (locale: string | null) => {
      log('[LP Web] explore: locale filter', { l2: l2Code, locale });
      writeExplore({ locale });
    },
    [l2Code, writeExplore],
  );

  // The menus are populated from the catalog, not from a static YouTube list:
  // offering a category (or locale) this language has no videos for would
  // always produce an empty feed. A failed request leaves them at "All".
  const [facets, setFacets] = useState<ContentFacets>(EMPTY_CONTENT_FACETS);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/videos/facets?l2=${encodeURIComponent(l2Code)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        const next: ContentFacets = {
          categories: Array.isArray(data.categories) ? data.categories : [],
          locales: Array.isArray(data.locales) ? data.locales : [],
        };
        log('[LP Web] explore: facets loaded', {
          l2: l2Code,
          categories: next.categories.length,
          locales: next.locales,
        });
        setFacets(next);
      })
      .catch(() => {
        // Menus stay at "All"; the feed itself is unaffected.
      });
    return () => {
      cancelled = true;
    };
  }, [l2Code]);

  // A selected category is authoritative: `exploreFeedFilters` suppresses the
  // coarse exclude-music mode for the request without erasing the stored
  // preference.
  const feedFilters = exploreFeedFilters(explore);
  const excludeMusicOverridden = isExcludeMusicOverridden(explore);

  // The profile level changed elsewhere (Settings, level test, another
  // device): keep the chosen level filter in sync. Before the filter was
  // persisted the page re-seeded from the saved level on every mount, which is
  // the behavior this preserves. Gated on `cloudHydrated` so the re-sync never
  // races (and clobbers) a settings hydrate.
  useEffect(() => {
    if (!settingsLoaded || !progressLoaded || !cloudHydrated) return;
    if (!needsProfileLevelResync(explore, profileLevel)) return;
    log('[LP Web] explore: profile level changed — resyncing filter', {
      l2: l2Code,
      from: explore.selection,
      to: profileLevel,
    });
    writeExplore(withExploreSelection(explore, selectionForLevel(profileLevel), profileLevel));
  }, [cloudHydrated, explore, l2Code, profileLevel, progressLoaded, settingsLoaded, writeExplore]);

  // Defer the video fetch until progress AND settings are loaded, so we don't
  // fire two requests (once without the filter, once with the saved one).
  const deferFetch = !progressLoaded || !settingsLoaded;

  const { videos, loading, error, hasMore, loadMore, retry } = useVideos({
    l2: l2Code,
    // Kids shows all levels, so `level` is already undefined there.
    level,
    cache: exploreCache,
    defer: deferFetch,
    madeForKids: kids,
    excludeMusic: feedFilters.excludeMusic,
    category: feedFilters.category,
    locale: feedFilters.locale,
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
      {/* Header — title only. The former subtitle line restated what the
          filter bar below already does (SPEC-140). */}
      <div className="mb-6">
        <h1 className="text-3xl font-bold">
          {t('msg.explore_media_for', { l2: languageName(l2.code, l1.code) })}
        </h1>
      </div>

      {/* Level filter + Kids pill (kids & levels mutually exclusive) */}
      <div className="mb-3">
        <LevelFilter selection={selection} onChange={handleSelection} l2Code={l2Code} />
      </div>

      {/* SPEC-133 A6 — streaming sites belong on the discovery surface: this is
          where the learner is choosing what to watch. Dismissible for good. */}
      <StreamingExtensionBanner />

      {/* Exclude music & entertainment toggle + Filters (SPEC-140), below the
          pills. The toggle is a shadcn/radix Switch, not a checkbox. */}
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <Switch
          id="exclude-music-switch"
          checked={explore.excludeMusic}
          onCheckedChange={handleExcludeMusic}
          disabled={excludeMusicOverridden}
        />
        <label
          htmlFor="exclude-music-switch"
          className={`select-none text-sm ${
            excludeMusicOverridden
              ? 'cursor-not-allowed text-muted-foreground/50'
              : 'cursor-pointer text-muted-foreground'
          }`}
        >
          {t('filter.exclude_music_and_entertainment')}
        </label>
        <ContentFilterBar
          category={explore.category}
          locale={explore.locale}
          facets={facets}
          onCategoryChange={handleCategory}
          onLocaleChange={handleLocale}
        />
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
