'use client';

import { useEffect, useRef, useState } from 'react';
import { PYTHON_API_URL } from '@/lib/api-url';
import { ArrowRight, Compass, Play } from 'lucide-react';
import { exploreFeedFilters, resolveExploreSelection } from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { dashboardCaption, type YouTubeVideo } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { useVideos } from '@/hooks/use-videos';
import { baseCode } from '@/lib/language-data';
import { youtubeThumbnail } from '@/lib/video-service';
import { DashboardOfflineEmpty, DashboardPreviewImage, DashboardRemoteLink, DashboardSavedPreview,
  useDashboardOnline, useDashboardStoredPage } from './offline-preview';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSkeleton } from './widget-state';
import { DashboardLevelBadge } from './level-badge';
import { cn } from '@/lib/utils';
import type { DashboardWidgetProps } from './widget-types';
import { VideoDurationBadge } from './video-badges';

/**
 * Explore Media — four recommendation thumbnails per page from the exact same
 * feed and saved filters as Explore (SPEC-146). The current profile level is
 * shown as an optional title badge.
 */
export function ExploreMediaWidget({
  refreshToken = 0,
  profileLevel,
  size,
}: DashboardWidgetProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const online = useDashboardOnline();
  const { getL2, loaded: settingsLoaded } = useSettingsContext();
  const l2Code = baseCode(l2.code);
  const [library, setLibrary] = useState<{ code: string; total: number }>();
  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    void fetch(`${PYTHON_API_URL}/videos/count?l2=${encodeURIComponent(l2Code)}`, { signal: controller.signal })
      .then(async response => {
        const total = response.ok ? Number(await response.text()) : 0;
        if (!controller.signal.aborted) setLibrary({ code: l2Code, total });
      })
      .catch(() => { /* Explore remains available without a count. */ });
    return () => controller.abort();
  }, [l2Code, refreshToken, online]);
  const count = library?.code === l2Code && Number.isSafeInteger(library.total) && library.total > 0
    ? library.total.toLocaleString(l1.code) : null;
  const wide = size?.cols === 4;
  const explore = getL2(l2Code).content.explore;
  const { level, kids } = resolveExploreSelection(explore.selection, profileLevel);
  const feedFilters = exploreFeedFilters(explore);

  const firstPageSize = wide ? 5 : 4;
  type VideoPreview = Pick<YouTubeVideo, 'youtube_id' | 'title' | 'duration'>;
  const feed = JSON.stringify([l1.code, l2.code, level, kids, feedFilters]);
  const { key, items: saved, lookingUp, scoped, pending, write } = useDashboardStoredPage<VideoPreview>('explore-media', feed);
  const { videos, loading, error, retry, successfulTag } = useVideos({
    l2: l2Code,
    level,
    pageSize: 12,
    defer: !settingsLoaded || !online || pending,
    requestTag: key,
    madeForKids: kids,
    excludeMusic: feedFilters.excludeMusic,
    category: feedFilters.category,
    locale: feedFilters.locale,
  });

  const freshFeed = !pending && (successfulTag === key || !scoped);
  const items = online && freshFeed && !error && !loading ? videos
    : saved ?? (freshFeed && !error ? videos.slice(0, firstPageSize) : []);
  const savedCue = items.length > 0 && (!online || !freshFeed || !!error || loading);
  useEffect(() => {
    if (!online || !settingsLoaded || loading || error || successfulTag !== key) return;
    write(videos.slice(0, firstPageSize).map(video => ({
      youtube_id: video.youtube_id, title: video.title, duration: video.duration,
    })));
  }, [online, settingsLoaded, loading, error, successfulTag, key, write, videos, firstPageSize]);

  const refreshRef = useRef(refreshToken);
  useEffect(() => {
    if (refreshRef.current === refreshToken) return;
    refreshRef.current = refreshToken;
    if (settingsLoaded && online) retry();
  }, [refreshToken, retry, settingsLoaded, online]);

  const exploreHref = `/${l1.code}/${l2.code}/explore`;

  return (
    <DashboardWidgetShell
      id="explore-media"
      title={t('title.explore_media')}
      titleHref={online ? exploreHref : undefined}
      icon={Compass}
      badge={<DashboardLevelBadge level={profileLevel} l2Code={l2Code} />}
      badgeInline
      bodyClassName="px-1.5 pb-1.5"
    >
      {pending || lookingUp || (online && (!settingsLoaded || (loading && items.length === 0)) && !error) ? (
        <WidgetSkeleton variant="grid" />
      ) : !online && items.length === 0 && saved === null ? (
        <DashboardOfflineEmpty />
      ) : error && !saved ? (
        <WidgetErrorState onRetry={retry} />
      ) : items.length === 0 ? (
        <WidgetMessage
          icon={Compass}
          message={t('msg.no_videos_found')}
        />
      ) : (
        <WidgetCarousel
          items={items}
          stateKey={`explore-media:${l2Code}`}
          ariaLabel={t('title.explore_media')}
          itemsPerPage={firstPageSize}
          renderPage={(pageItems, pageIndex) => (
            <div className="@container flex h-full min-h-0 items-center justify-center p-1.5">
              <div
                className={cn(
                  'grid w-full gap-2',
                  wide ? 'grid-cols-4' : 'grid-cols-2',
                )}
              >
              {pageItems.map((video, index) => {
                const title = video.title ?? t('label.untitled_video');
                return (
                  <DashboardRemoteLink
                    key={video.youtube_id}
                    enabled={online}
                    href={`/${l1.code}/${l2.code}/watch/${video.youtube_id}`}
                    label={title}
                    title={title}
                    className={cn('group/tile flex min-h-0 min-w-0 flex-col justify-center gap-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      wide && index === 0 && 'col-span-2 row-span-2 text-sm')}
                  >
                    <span className="relative block aspect-video w-full overflow-hidden rounded-lg bg-muted">
                      <DashboardPreviewImage
                        id={`yt:${video.youtube_id}`}
                        src={youtubeThumbnail(video.youtube_id)}
                        persist={pageIndex === 0}
                        preferSaved={savedCue}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover/tile:scale-105"
                      />
                      <span className="absolute inset-0 flex items-center justify-center bg-foreground/0 transition-colors group-hover/tile:bg-foreground/20 group-focus-visible/tile:bg-foreground/20">
                        <Play
                          aria-hidden="true"
                          className="h-7 w-7 fill-background text-background opacity-0 transition-opacity group-hover/tile:opacity-100 group-focus-visible/tile:opacity-100"
                        />
                      </span>
                      <VideoDurationBadge duration={video.duration} />
                    </span>
                    <span lang={l2.code} dir="auto" className={cn('min-w-0 font-medium leading-snug text-foreground transition-colors group-hover/tile:text-primary',
                      wide && index === 0 ? 'line-clamp-2 text-base' : ['line-clamp-1 @min-[320px]:line-clamp-2', dashboardCaption(title)])}>
                      {title}
                    </span>
                  </DashboardRemoteLink>
                );
              })}
              </div>
            </div>
          )}
        />
      )}
      {online && <DashboardRemoteLink
        enabled
        href={exploreHref}
        className="mx-1 mt-1 flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="truncate">{t('action.explore_videos')}</span>
        {count && <bdi className="rounded-full bg-primary-foreground/20 px-2 py-0.5 text-xs">{count}</bdi>}
        <ArrowRight aria-hidden className="size-4 shrink-0 rtl:rotate-180" />
      </DashboardRemoteLink>}
      <DashboardSavedPreview show={savedCue} />
    </DashboardWidgetShell>
  );
}
