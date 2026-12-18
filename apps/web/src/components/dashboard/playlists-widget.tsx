'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { ListVideo } from 'lucide-react';
import type { Playlist } from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { useUserLibraryContext } from '@/providers/user-library-provider';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { youtubeThumbnail } from '@/lib/video-service';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';
import { PlaylistCountBadge, VideoDurationBadge } from './video-badges';

/**
 * Playlists — 1×1 is one playlist tile per page; the 2×1 variant puts a 16:9
 * thumbnail to the left of each title and shows two playlists at a time.
 */
export function PlaylistsWidget({ size, refreshToken = 0 }: DashboardWidgetProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const { status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const { loaded, isSignedIn, getPlaylists, playlistsError, refresh } = useUserLibraryContext();
  const l2Code = baseCode(l2.code);
  const playlists = getPlaylists(l2Code);
  const listHref = `/${l1.code}/${l2.code}/playlists`;
  const wide = size?.cols === 2;

  useEffect(() => {
    if (refreshToken > 0) refresh();
  }, [refresh, refreshToken]);

  return (
    <DashboardWidgetShell
      id="playlists"
      title={t('title.playlists')}
      titleHref={listHref}
      icon={ListVideo}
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
          itemsPerPage={wide ? 2 : 1}
          renderPage={(pageItems) =>
            wide ? (
              <div className="flex h-full min-h-0 flex-col gap-1 px-1 py-1">
                {pageItems.map((playlist) => (
                  <PlaylistRow key={playlist.id} playlist={playlist} l1Code={l1.code} l2Code={l2.code} />
                ))}
              </div>
            ) : (
              <PlaylistTile playlist={pageItems[0]!} l1Code={l1.code} l2Code={l2.code} />
            )
          }
        />
      )}
    </DashboardWidgetShell>
  );
}

function PlaylistThumb({ playlist }: { playlist: Playlist }) {
  const first = playlist.videos[0];
  return first?.youtube_id ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={youtubeThumbnail(first.youtube_id)}
      alt=""
      loading="lazy"
      className="h-full w-full object-cover motion-safe:transition-transform duration-200 group-hover/playlist:scale-105"
    />
  ) : (
    <span className="flex h-full w-full items-center justify-center">
      <ListVideo aria-hidden="true" className="h-7 w-7 text-muted-foreground/50" />
    </span>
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
  return (
    <Link
      href={`/${l1Code}/${l2Code}/playlists/${playlist.id}`}
      aria-label={playlist.title}
      className="group/playlist flex h-full w-full min-w-0 flex-col justify-center gap-1 rounded-lg px-1 pb-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="relative block aspect-video w-full overflow-hidden rounded-lg bg-muted">
        <PlaylistThumb playlist={playlist} />
        <PlaylistCountBadge count={playlist.videos.length} />
        <VideoDurationBadge duration={playlist.videos[0]?.duration} />
      </span>
      <span className="line-clamp-1 min-w-0 px-0.5 text-xs font-medium leading-snug text-foreground">
        {playlist.title}
      </span>
    </Link>
  );
}

function PlaylistRow({
  playlist,
  l1Code,
  l2Code,
}: {
  playlist: Playlist;
  l1Code: string;
  l2Code: string;
}) {
  return (
    <Link
      href={`/${l1Code}/${l2Code}/playlists/${playlist.id}`}
      aria-label={playlist.title}
      className="group/playlist flex min-h-0 flex-1 items-center gap-2 overflow-hidden rounded-lg px-1 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="relative aspect-video h-full shrink-0 overflow-hidden rounded-lg bg-muted">
        <PlaylistThumb playlist={playlist} />
        <PlaylistCountBadge count={playlist.videos.length} />
        <VideoDurationBadge duration={playlist.videos[0]?.duration} />
      </span>
      <span className="min-w-0 flex-1 truncate text-xs font-medium leading-snug">
        {playlist.title}
      </span>
    </Link>
  );
}
