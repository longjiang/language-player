import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { router } from 'expo-router';
import { PYTHON_API_URL } from '@/lib/api-url';
import { ICON_ON_PRIMARY } from '@/lib/theme-colors';
import { ArrowRight, Compass } from 'lucide-react-native';
import { useVideos } from '@langplayer/api-client';
import {
  exploreFeedFilters,
  resolveExploreSelection,
  type YouTubeVideo,
} from '@langplayer/shared';
import { baseCode } from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useEffectiveOffline } from '@/contexts/SyncStatusContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { dashboardCaption } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { videoCoverUrl } from '@/lib/video-thumbnail';
import { dropUnavailableVideos } from '@/lib/video-availability';
import { log } from '@/lib/logger';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSkeleton } from './widget-state';
import { DashboardLevelBadge, VideoDurationBadge } from './dashboard-badges';
import type { DashboardWidgetProps } from './widget-types';
import { useDashboardPreview } from './use-dashboard-preview';
import { OfflinePreviewMessage, PreviewCue, PreviewThumbnail, useRemotePreviewAction } from './preview-state';

/**
 * Explore Media — four recommendation thumbnails per page from the exact same
 * feed and saved filters as Explore (SPEC-146). 4×2 shows five per page. The
 * current profile level is shown as an optional title badge.
 */
export function ExploreMediaWidget({
  refreshToken = 0,
  profileLevel,
  size,
}: DashboardWidgetProps) {
  const { l1Lang, l2Lang } = useLanguage();
  const { user } = useAuth();
  const offline = useEffectiveOffline();
  const remoteAction = useRemotePreviewAction(offline);
  const t = useT();
  const { getL2, loaded: settingsLoaded, cloudHydrated } = useSettingsContext();
  const { getRecommendations } = useVideos();
  const l2Code = baseCode(l2Lang.code);
  const [library, setLibrary] = useState<{ code: string; total: number }>();
  useEffect(() => {
    if (offline) return;
    const controller = new AbortController();
    void fetch(`${PYTHON_API_URL}/videos/count?l2=${encodeURIComponent(l2Code)}`, { signal: controller.signal })
      .then(async response => {
        const total = response.ok ? Number(await response.text()) : 0;
        if (!controller.signal.aborted) setLibrary({ code: l2Code, total });
      })
      .catch(() => { /* Explore remains available without a count. */ });
    return () => controller.abort();
  }, [l2Code, offline, refreshToken]);
  const count = library?.code === l2Code && Number.isSafeInteger(library.total) && library.total > 0
    ? library.total.toLocaleString(l1Lang.code) : null;
  const [compact, setCompact] = useState(true);
  const rtl = l1Lang.direction === 'rtl';
  const openExplore = () => remoteAction(() => router.push('/(tabs)/(media)' as any));
  const wide = size?.cols === 4;
  const explore = getL2(l2Code).content.explore;
  const { level, kids } = resolveExploreSelection(explore.selection, profileLevel);
  const feedFilters = exploreFeedFilters(explore);
  const feed = JSON.stringify(['explore-media', level, kids, feedFilters.excludeMusic, feedFilters.category, feedFilters.locale, wide]);
  const load = useCallback(async (signal: AbortSignal): Promise<YouTubeVideo[]> => {
    const res = await getRecommendations({
      l2: l2Code,
      level,
      limit: 12,
      page: 1,
      userId: user?.id,
      categoryMode: feedFilters.category != null ? undefined : feedFilters.excludeMusic ? 'discovery' : 'mixed',
      madeForKids: kids,
      category: feedFilters.category,
      locale: feedFilters.locale,
    });
    const list: YouTubeVideo[] = Array.isArray(res)
      ? res
      : ((res as unknown as { videos?: YouTubeVideo[]; data?: YouTubeVideo[] })?.videos
        ?? (res as unknown as { data?: YouTubeVideo[] })?.data
        ?? []);
    if (signal.aborted) return [];
    const seen = new Set<string>();
    const unique = list.filter((video) => {
      if (!video.youtube_id || seen.has(video.youtube_id)) return false;
      seen.add(video.youtube_id);
      return true;
    });
    const available = await dropUnavailableVideos(unique);
    log('[LP Mobile] dashboard explore-media loaded', {
      l2: l2Code, level: level ?? null, kids, fetched: list.length, available: available.length,
    });
    return available;
  }, [
    getRecommendations, l2Code, level, kids, user?.id, feedFilters.category,
    feedFilters.excludeMusic, feedFilters.locale,
  ]); // eslint-disable-line react-hooks/exhaustive-deps

  const preview = useDashboardPreview({
    feed, refreshToken, enabled: settingsLoaded && (cloudHydrated || offline), load,
    prepare: (rows) => {
      const items = rows.slice(0, wide ? 5 : 4).map((video) => ({
        youtube_id: video.youtube_id, title: video.title, duration: video.duration,
      } as YouTubeVideo));
      return { items, previews: items.map((video) => ({ id: video.youtube_id, url: videoCoverUrl(video.youtube_id) })) };
    },
  });
  const { loading, error, items: videos } = preview;

  return (
    <DashboardWidgetShell
      id="explore-media"
      title={t('title.explore_media')}
      onTitlePress={openExplore}
      icon={Compass}
      badge={<DashboardLevelBadge level={profileLevel} l2Code={l2Code} />}
      badgeInline
      bodyClassName="px-1.5 pb-1.5"
    >
      <PreviewCue saved={preview.saved} offline={offline} />
      {preview.offlineEmpty && !loading ? <OfflinePreviewMessage /> : loading && !error ? (
        <WidgetSkeleton variant="grid" />
      ) : error ? (
        <WidgetErrorState onRetry={preview.retry} />
      ) : videos.length === 0 ? (
        <WidgetMessage
          icon={Compass}
          message={t('msg.no_videos_found')}
        />
      ) : (
        <WidgetCarousel
          items={videos}
          stateKey={`explore-media:${l2Code}`}
          ariaLabel={t('title.explore_media')}
          itemsPerPage={wide ? 5 : 4}
          renderPage={(pageItems) => {
            const tile = (video: YouTubeVideo, lead = false) => {
              const image = offline ? preview.images[video.youtube_id] : videoCoverUrl(video.youtube_id);
              const title = video.title ?? t('label.untitled_video');
              return (
                <Pressable
                  key={video.youtube_id}
                  onPress={() => remoteAction(() => router.push(`/(tabs)/(media)/watch/${video.youtube_id}` as any))}
                  accessibilityRole="link"
                  accessibilityLabel={title}
                  style={{ width: lead ? '49%' : '48%' }}
                  className="min-w-0 flex-col justify-center gap-1 rounded-lg"
                >
                  <View className="relative aspect-video w-full items-center justify-center overflow-hidden rounded-lg bg-muted">
                    <PreviewThumbnail uri={image} label={title} fallback={<Compass size={24} color={ICON_ON_PRIMARY} />} />
                    <VideoDurationBadge duration={video.duration} />
                  </View>
                  <Text className={lead ? 'text-base font-semibold text-foreground' : `font-medium text-foreground ${dashboardCaption(title)}`} numberOfLines={lead || !compact ? 2 : 1}>
                    {title}
                  </Text>
                </Pressable>
              );
            };
            return (
              <View onLayout={event => setCompact(event.nativeEvent.layout.height < 270)} className="h-full flex-row items-center justify-between px-2">
                {wide && pageItems[0] && tile(pageItems[0], true)}
                <View className="flex-row flex-wrap items-start justify-between gap-y-2" style={{ width: wide ? '49%' : '100%' }}>
                  {pageItems.slice(wide ? 1 : 0).map(video => tile(video))}
                </View>
              </View>
            );
          }}
        />
      )}
      <Pressable
        accessibilityRole="link"
        onPress={openExplore}
        hitSlop={4}
        className={`mx-1 mt-1 h-9 items-center justify-center gap-2 rounded-lg bg-primary px-2 active:opacity-80 ${rtl ? 'flex-row-reverse' : 'flex-row'}`}
      >
        <Text numberOfLines={1} className="shrink text-sm font-semibold text-primary-foreground">{t('action.explore_videos')}</Text>
        {count && <Text className="rounded-full bg-primary-foreground/20 px-2 py-0.5 text-xs font-semibold text-primary-foreground">{count}</Text>}
        <ArrowRight size={16} color={ICON_ON_PRIMARY} style={{ transform: [{ scaleX: rtl ? -1 : 1 }] }} />
      </Pressable>
    </DashboardWidgetShell>
  );
}
