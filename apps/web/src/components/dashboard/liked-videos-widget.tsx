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

/** Liked Videos — one liked-video thumbnail per page, page order preserved. */
export function LikedVideosWidget({ refreshToken = 0 }: { refreshToken?: number; profileLevel?: number }) {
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

  useEffect(() => {
    if (refreshToken > 0) refresh();
  }, [refresh, refreshToken]);

  return (
    <DashboardWidgetShell
      id="liked-videos"
      title={t('title.liked_videos')}
      titleHref={listHref}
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
          itemsPerPage={1}
          renderPage={(pageItems) => (
            <LikedTile item={pageItems[0]!} l1Code={l1.code} l2Code={l2.code} />
          )}
        />
      )}
    </DashboardWidgetShell>
  );
}

function LikedTile({ item, l1Code, l2Code }: { item: LikedVideo; l1Code: string; l2Code: string }) {
  const t = useT();
  const title = item.title ?? t('label.untitled_video');
  return (
    <Link
      href={`/${l1Code}/${l2Code}/watch/${item.youtube_id}`}
      aria-label={title}
      className="group/tile relative block h-full w-full overflow-hidden rounded-lg bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={youtubeThumbnail(item.youtube_id)}
        alt={title}
        loading="lazy"
        className="h-full w-full object-cover transition-transform duration-300 group-hover/tile:scale-105"
      />
      <span className="absolute inset-0 flex items-center justify-center bg-foreground/0 transition-colors group-hover/tile:bg-foreground/20 group-focus-visible/tile:bg-foreground/20">
        <Play
          aria-hidden="true"
          className="h-8 w-8 fill-background text-background opacity-0 transition-opacity group-hover/tile:opacity-100 group-focus-visible/tile:opacity-100"
        />
      </span>
    </Link>
  );
}
