'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { Heart, Play } from 'lucide-react';
import type { LikedVideo } from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { useUserLibraryContext } from '@/providers/user-library-provider';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { youtubeThumbnail } from '@/lib/video-service';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';
import { VideoDurationBadge } from './video-badges';

/**
 * Liked Videos — 1×1 is one 16:9 thumbnail per page; the 2×1 variant pairs a
 * 16:9 thumbnail on the left with the title on the right, two videos at once.
 */
export function LikedVideosWidget({ size, refreshToken = 0 }: DashboardWidgetProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const { status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const { loaded, isSignedIn, getLikedVideos, likesError, refresh } = useUserLibraryContext();
  const l2Code = baseCode(l2.code);
  const liked = getLikedVideos(l2Code);
  const listHref = `/${l1.code}/${l2.code}/liked-videos`;
  const exploreHref = `/${l1.code}/${l2.code}/explore`;
  const wide = size?.cols === 2;

  useEffect(() => {
    if (refreshToken > 0) refresh();
  }, [refresh, refreshToken]);

  return (
    <DashboardWidgetShell
      id="liked-videos"
      title={t('title.liked_videos')}
      titleHref={listHref}
      icon={Heart}
      compact={!wide}
      bodyClassName="px-1.5 pb-1.5"
    >
      {status === 'loading' || (isSignedIn && !loaded) ? (
        <WidgetSkeleton variant="tile" />
      ) : status !== 'authenticated' || !isSignedIn ? (
        <WidgetSignInState
          compact
          onSignIn={() => router.push(`/login?callbackUrl=${encodeURIComponent(pathname)}`)}
        />
      ) : likesError ? (
        <WidgetErrorState compact onRetry={refresh} />
      ) : liked.length === 0 ? (
        <WidgetMessage
          compact
          icon={Heart}
          message={t('msg.no_liked_videos')}
          action={{ label: t('action.find_videos_to_like'), href: exploreHref }}
        />
      ) : (
        <WidgetCarousel
          items={liked}
          stateKey={`liked-videos:${l2Code}`}
          ariaLabel={t('title.liked_videos')}
          itemsPerPage={wide ? 2 : 1}
          renderPage={(pageItems) =>
            wide ? (
              <div className="flex h-full min-h-0 flex-col gap-1 px-1 py-1">
                {pageItems.map((item) => (
                  <LikedRow key={item.youtube_id} item={item} l1Code={l1.code} l2Code={l2.code} />
                ))}
              </div>
            ) : (
              <LikedTile item={pageItems[0]!} l1Code={l1.code} l2Code={l2.code} />
            )
          }
        />
      )}
    </DashboardWidgetShell>
  );
}

function LikedThumb({ item, title }: { item: LikedVideo; title: string }) {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={youtubeThumbnail(item.youtube_id)}
        alt={title}
        loading="lazy"
        className="h-full w-full object-cover motion-safe:transition-transform duration-200 group-hover/liked:scale-105"
      />
      <span className="absolute inset-0 flex items-center justify-center bg-foreground/0 transition-colors group-hover/liked:bg-foreground/20 group-focus-visible/liked:bg-foreground/20">
        <Play
          aria-hidden="true"
          className="h-7 w-7 fill-background text-background opacity-0 transition-opacity group-hover/liked:opacity-100 group-focus-visible/liked:opacity-100"
        />
      </span>
    </>
  );
}

function LikedTile({ item, l1Code, l2Code }: { item: LikedVideo; l1Code: string; l2Code: string }) {
  const t = useT();
  const title = item.title ?? t('label.untitled_video');
  return (
    <Link
      href={`/${l1Code}/${l2Code}/watch/${item.youtube_id}`}
      aria-label={title}
      className="group/liked flex h-full w-full min-w-0 flex-col justify-center gap-1 rounded-lg px-1 pb-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="relative block aspect-video w-full overflow-hidden rounded-lg bg-muted">
        <LikedThumb item={item} title={title} />
        <VideoDurationBadge duration={item.duration} />
      </span>
      <span className="line-clamp-1 min-w-0 px-0.5 text-xs font-medium leading-snug text-foreground">
        {title}
      </span>
    </Link>
  );
}

function LikedRow({ item, l1Code, l2Code }: { item: LikedVideo; l1Code: string; l2Code: string }) {
  const t = useT();
  const title = item.title ?? t('label.untitled_video');
  return (
    <Link
      href={`/${l1Code}/${l2Code}/watch/${item.youtube_id}`}
      aria-label={title}
      className="group/liked flex min-h-0 flex-1 items-center gap-2 overflow-hidden rounded-lg px-1 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="relative aspect-video h-full shrink-0 overflow-hidden rounded-lg bg-muted">
        <LikedThumb item={item} title={title} />
        <VideoDurationBadge duration={item.duration} />
      </span>
      <span className="min-w-0 flex-1 truncate text-xs font-medium leading-snug">{title}</span>
    </Link>
  );
}
