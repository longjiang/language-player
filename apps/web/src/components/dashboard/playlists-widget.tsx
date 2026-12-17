'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { ListVideo, Play } from 'lucide-react';
import type { Playlist } from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { useUserLibraryContext } from '@/providers/user-library-provider';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { youtubeThumbnail } from '@/lib/video-service';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';

/** Playlists — one playlist tile per page, in the Playlists page's order. */
export function PlaylistsWidget({ refreshToken = 0 }: { refreshToken?: number; profileLevel?: number }) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const { status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const { loaded, isSignedIn, getPlaylists, playlistsError, refresh } = useUserLibraryContext();
  const l2Code = baseCode(l2.code);
  const playlists = getPlaylists(l2Code);
  const listHref = `/${l1.code}/${l2.code}/playlists`;

  useEffect(() => {
    if (refreshToken > 0) refresh();
  }, [refresh, refreshToken]);

  return (
    <DashboardWidgetShell
      id="playlists"
      title={t('title.playlists')}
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
      ) : playlistsError ? (
        <WidgetErrorState compact onRetry={refresh} />
      ) : playlists.length === 0 ? (
        <WidgetMessage
          compact
          icon={ListVideo}
          message={t('msg.no_playlists')}
          action={{ label: t('action.create_playlist'), href: listHref }}
        />
      ) : (
        <WidgetCarousel
          items={playlists}
          stateKey={`playlists:${l2Code}`}
          ariaLabel={t('title.playlists')}
          itemsPerPage={1}
          renderPage={(pageItems) => (
            <PlaylistTile playlist={pageItems[0]!} l1Code={l1.code} l2Code={l2.code} />
          )}
        />
      )}
    </DashboardWidgetShell>
  );
}

function PlaylistTile({
  playlist,
  l1Code,
  l2Code,
}: {
  playlist: Playlist;
  l1Code: string;
  l2Code: string;
}) {
  const t = useT();
  const first = playlist.videos[0];
  return (
    <Link
      href={`/${l1Code}/${l2Code}/playlists/${playlist.id}`}
      aria-label={playlist.title}
      className="group/tile relative flex h-full w-full min-w-0 items-end overflow-hidden rounded-lg bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {first?.youtube_id ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={youtubeThumbnail(first.youtube_id)}
          alt=""
          loading="lazy"
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover/tile:scale-105"
        />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center">
          <ListVideo aria-hidden="true" className="h-8 w-8 text-muted-foreground/50" />
        </span>
      )}
      <span className="relative z-10 w-full bg-gradient-to-t from-foreground/75 via-foreground/30 to-transparent px-2 pb-1.5 pt-6">
        <span className="line-clamp-2 text-xs font-medium leading-snug text-background">
          {playlist.title}
        </span>
        <span className="mt-0.5 flex items-center gap-1 text-[10px] text-background/80">
          <Play aria-hidden="true" className="h-2.5 w-2.5 fill-current" />
          {t('msg.playlist_video_count', { count: playlist.videos.length })}
        </span>
      </span>
    </Link>
  );
}
