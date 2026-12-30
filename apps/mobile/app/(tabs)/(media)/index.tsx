import { Compass } from 'lucide-react-native';
import { PageHeading } from '@/components/ui/page-heading';
import React, { useState, useLayoutEffect, useEffect, useRef, useCallback } from 'react';
import { Pressable, View, Text } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useT } from '@/hooks/use-t';
import { e2e } from '@/lib/e2e';
import { useVideos, apiClient } from '@langplayer/api-client';
import { useProgress } from '@/hooks/use-progress';
import { VideoGrid } from '@/components/video/VideoGrid';
import { LevelFilter } from '@/components/video/LevelFilter';
import { ContentFilterBar } from '@/components/video/ContentFilterBar';
import { Root as Switch } from '@/components/ui/switch';
import { PageContainer } from '@/components/layout/PageContainer';
import { OfflineFeatureNotice } from '@/components/OfflineFeatureNotice';
import type { YouTubeVideo } from '@langplayer/shared';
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
import { baseCode } from '@langplayer/utils';
import { dropUnavailableVideos } from '@/lib/video-availability';
import { log, logwarn } from '@/lib/logger';

export default function ExploreScreen() {
  const { l1Lang, l2Lang } = useLanguage();
  const { user } = useAuth();
  const t = useT();
  const l2Code = l2Lang.code;
  const {
    level: profileLevel,
    loaded: progressLoaded,
    reload: reloadProgress,
  } = useProgress(l2Code);
  const { getL2, updateL2, loaded: settingsLoaded, cloudHydrated } = useSettingsContext();
  const { getRecommendations } = useVideos();

  const [videos, setVideos] = useState<YouTubeVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [page, setPage] = useState(1);
  const requestSeqRef = useRef(0);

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
      log('[LP Mobile] explore: filter selection', {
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
      log('[LP Mobile] explore: exclude music', { l2: l2Code, excludeMusic });
      writeExplore({ excludeMusic });
    },
    [l2Code, writeExplore],
  );

  // ── SPEC-140 category / locale filters ─────────────────────────
  const handleCategory = useCallback(
    (category: number | null) => {
      log('[LP Mobile] explore: category filter', { l2: l2Code, category });
      writeExplore({ category });
    },
    [l2Code, writeExplore],
  );

  const handleLocale = useCallback(
    (locale: string | null) => {
      log('[LP Mobile] explore: locale filter', { l2: l2Code, locale });
      writeExplore({ locale });
    },
    [l2Code, writeExplore],
  );

  // The menus are populated from the catalog so a filter that matches nothing
  // in this language is never offered; a failed request leaves them at "All".
  const [facets, setFacets] = useState<ContentFacets>(EMPTY_CONTENT_FACETS);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .get<ContentFacets>('/videos/facets', { params: { l2: baseCode(l2Code) } })
      .then((data) => {
        if (cancelled || !data) return;
        const next: ContentFacets = {
          categories: Array.isArray(data.categories) ? data.categories : [],
          locales: Array.isArray(data.locales) ? data.locales : [],
        };
        log('[LP Mobile] explore: facets loaded', {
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

  // A selected category is authoritative: it suppresses the coarse
  // exclude-music mode for the request without erasing the stored preference.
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
    log('[LP Mobile] explore: profile level changed — resyncing filter', {
      l2: l2Code,
      from: explore.selection,
      to: profileLevel,
    });
    writeExplore(withExploreSelection(explore, selectionForLevel(profileLevel), profileLevel));
  }, [cloudHydrated, explore, l2Code, profileLevel, progressLoaded, settingsLoaded, writeExplore]);

  // The Profile screen is pushed on top of this one, so this screen stays
  // mounted while the profile level is edited through a different useProgress
  // instance. Re-read the level when focus returns so the re-sync above sees
  // the change (SPEC-004). The first focus is skipped — the mount load covers it.
  const firstFocusRef = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocusRef.current) {
        firstFocusRef.current = false;
        return;
      }
      void reloadProgress();
    }, [reloadProgress]),
  );

  const fetchVideos = async (append: boolean, pageNum: number) => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setFailed(false);
    try {
      const res = await getRecommendations({
        l2: baseCode(l2Code),
        // Kids mode shows all levels, so `level` is already undefined there.
        level,
        limit: 24,
        page: pageNum,
        userId: user?.id,
        categoryMode: feedFilters.category != null ? undefined : feedFilters.excludeMusic ? 'discovery' : 'mixed',
        madeForKids: kids,
        // SPEC-140 hard filters (category is authoritative over the mode).
        category: feedFilters.category,
        locale: feedFilters.locale,
      });
      if (seq !== requestSeqRef.current) return;
      const newVideos: YouTubeVideo[] = Array.isArray(res)
        ? res
        : ((res as any)?.videos ?? (res as any)?.data ?? []);
      // SPEC-138: drop videos whose YouTube cover no longer exists while the
      // grid still shows its loading state, so no card is painted then removed.
      const available = await dropUnavailableVideos(newVideos);
      if (seq !== requestSeqRef.current) return;
      setVideos((prev) => {
        const combined = append ? [...prev, ...available] : available;
        // Deduplicate — paginated responses can overlap between pages.
        const seen = new Set<string>();
        return combined.filter((v: YouTubeVideo) => {
          if (!v.youtube_id || seen.has(v.youtube_id)) return false;
          seen.add(v.youtube_id);
          return true;
        });
      });
      // Raw page length: a hidden video must not end pagination early.
      setHasMore(newVideos.length >= 24);
      setPage(pageNum);
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      logwarn('[explore] Fetch failed:', err);
      if (!append) setFailed(true);
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  };

  // Clear the old feed before painting a new filter. Pagination and pull-to-refresh keep their cards.
  useLayoutEffect(() => {
    if (!progressLoaded || !settingsLoaded) return;
    setVideos([]);
    fetchVideos(false, 1);
  }, [
    l2Code,
    level,
    kids,
    feedFilters.excludeMusic,
    feedFilters.category,
    feedFilters.locale,
    progressLoaded,
    settingsLoaded,
  ]);

  const handleLoadMore = () => {
    if (loading || !hasMore) return;
    const nextPage = page + 1;
    fetchVideos(true, nextPage);
  };

  const handleRefresh = () => {
    setRefreshing(true);
    fetchVideos(false, 1);
  };

  return (
    <PageContainer maxWidth="7xl" {...e2e('explore-screen')}>
      {/* Title only — the former subtitle restated what the filters do
          (SPEC-140). */}
      <View className="px-4 pb-3 pt-5 sm:pb-5 sm:pt-8">
        <PageHeading icon={Compass} title={t('msg.explore_media_for', { l2: l2Lang.name })} />
      </View>
      <OfflineFeatureNotice />
      <LevelFilter selection={selection} onChange={handleSelection} l2Code={l2Code} />
      {/* Exclude music & entertainment toggle + Filters (SPEC-140), below the
            pills. The switch is disabled — but not cleared — while an explicit
            category is selected. */}
      <View style={{ direction: l1Lang.direction }} className="flex-row flex-wrap items-center gap-2 px-4 py-2">
        <Switch
          accessibilityLabel={t('filter.exclude_music_and_entertainment')}
          checked={explore.excludeMusic}
          onCheckedChange={handleExcludeMusic}
          disabled={excludeMusicOverridden}
        />
        <Text
          className={`text-sm ${
            excludeMusicOverridden ? 'text-muted-foreground' : 'text-foreground'
          }`}
        >
          {t('filter.exclude_music_and_entertainment')}
        </Text>
        <ContentFilterBar
          category={explore.category}
          locale={explore.locale}
          facets={facets}
          onCategoryChange={handleCategory}
          onLocaleChange={handleLocale}
        />
      </View>
      {failed && videos.length === 0 ? (
        <View className="mx-4 mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3">
          <Text className="text-base text-destructive">{t('error.something_went_wrong')}</Text>
          <Pressable accessibilityRole="button" onPress={handleRefresh} className="py-3">
            <Text className="text-highlight-foreground">{t('action.retry')}</Text>
          </Pressable>
        </View>
      ) : (
        <VideoGrid
          videos={videos}
          loading={loading}
          hasMore={hasMore}
          onLoadMore={handleLoadMore}
          onRefresh={handleRefresh}
          refreshing={refreshing}
          queueType="recommended"
        />
      )}
    </PageContainer>
  );
}
