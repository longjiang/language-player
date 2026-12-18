'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { PYTHON_API_URL } from '@/lib/api-url';
import { ArrowRight, Compass, Play } from 'lucide-react';
import { exploreFeedFilters, resolveExploreSelection } from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { dashboardCaption } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { useVideos } from '@/hooks/use-videos';
import { baseCode } from '@/lib/language-data';
import { youtubeThumbnail } from '@/lib/video-service';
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
  const { getL2, loaded: settingsLoaded } = useSettingsContext();
  const l2Code = baseCode(l2.code);
  const [library, setLibrary] = useState<{ code: string; total: number }>();
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`${PYTHON_API_URL}/videos/count?l2=${encodeURIComponent(l2Code)}`, { signal: controller.signal })
      .then(async response => {
        const total = response.ok ? Number(await response.text()) : 0;
        if (!controller.signal.aborted) setLibrary({ code: l2Code, total });
      })
      .catch(() => { /* Explore remains available without a count. */ });
    return () => controller.abort();
  }, [l2Code, refreshToken]);
  const count = library?.code === l2Code && Number.isSafeInteger(library.total) && library.total > 0
    ? library.total.toLocaleString(l1.code) : null;
  const wide = size?.cols === 4;
  const explore = getL2(l2Code).content.explore;
  const { level, kids } = resolveExploreSelection(explore.selection, profileLevel);
  const feedFilters = exploreFeedFilters(explore);

  const { videos, loading, error, retry } = useVideos({
    l2: l2Code,
    level,
    pageSize: 12,
    defer: !settingsLoaded,
    madeForKids: kids,
    excludeMusic: feedFilters.excludeMusic,
    category: feedFilters.category,
    locale: feedFilters.locale,
  });

  const refreshRef = useRef(refreshToken);
  useEffect(() => {
    if (refreshRef.current === refreshToken) return;
    refreshRef.current = refreshToken;
    if (settingsLoaded) retry();
  }, [refreshToken, retry, settingsLoaded]);

  const exploreHref = `/${l1.code}/${l2.code}/explore`;

  return (
    <DashboardWidgetShell
      id="explore-media"
      title={t('title.explore_media')}
      titleHref={exploreHref}
      icon={Compass}
      badge={<DashboardLevelBadge level={profileLevel} l2Code={l2Code} />}
      badgeInline
      bodyClassName="px-1.5 pb-1.5"
    >
      {(!settingsLoaded || (loading && videos.length === 0)) && !error ? (
        <WidgetSkeleton variant="grid" />
      ) : error ? (
        <WidgetErrorState onRetry={retry} />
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
          renderPage={(pageItems) => (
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
                  <Link
                    key={video.youtube_id}
                    href={`/${l1.code}/${l2.code}/watch/${video.youtube_id}`}
                    aria-label={title}
                    title={title}
                    className={cn('group/tile flex min-h-0 min-w-0 flex-col justify-center gap-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      wide && index === 0 && 'col-span-2 row-span-2 text-sm')}
                  >
                    <span className="relative block aspect-video w-full overflow-hidden rounded-lg bg-muted">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={youtubeThumbnail(video.youtube_id)}
                        alt=""
                        loading="lazy"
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
                  </Link>
                );
              })}
              </div>
            </div>
          )}
        />
      )}
      <Link
        href={exploreHref}
        className="mx-1 mt-1 flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="truncate">{t('action.explore_videos')}</span>
        {count && <bdi className="rounded-full bg-primary-foreground/20 px-2 py-0.5 text-xs">{count}</bdi>}
        <ArrowRight aria-hidden className="size-4 shrink-0 rtl:rotate-180" />
      </Link>
    </DashboardWidgetShell>
  );
}
