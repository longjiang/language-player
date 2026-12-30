'use client';

import { coverImage } from '@/components/ui/media-preview';

import { useMemo } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { ListVideo } from 'lucide-react';
import type { Playlist } from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { useUserLibraryContext } from '@/providers/user-library-provider';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { youtubeThumbnail } from '@/lib/video-service';
import { DashboardOfflineEmpty, DashboardPreviewImage, DashboardRemoteLink,
  DashboardSavedPreview, useDashboardLibraryFeed } from './offline-preview';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';
import { PlaylistCountBadge, VideoDurationBadge } from './video-badges';

interface PlaylistCard {
  id: Playlist['id'];
  title: string;
  videoCount: number;
  thumbnailId?: string;
  duration?: Playlist['videos'][number]['duration'];
}

/**
 * Playlists — 1×1 is one playlist tile per page; the 2×1 variant puts a 16:9
 * thumbnail to the left of each title and shows two playlists at a time.
 */
export function PlaylistsWidget({ size, refreshToken = 0 }: DashboardWidgetProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const { status, data: session } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const { loaded, isSignedIn, getPlaylists, playlistsError, refresh } = useUserLibraryContext();
  const l2Code = baseCode(l2.code);
  const cards = useMemo<PlaylistCard[]>(() => getPlaylists(l2Code).map(item => ({
    id: item.id, title: item.title, videoCount: item.videos.length,
    thumbnailId: item.videos[0]?.youtube_id, duration: item.videos[0]?.duration,
  })), [getPlaylists, l2Code]);
  const listHref = `/${l1.code}/${l2.code}/playlists`;
  const wide = size?.cols === 2;
  const signedIn = status === 'authenticated' && isSignedIn;
  const preview = useDashboardLibraryFeed({
    widget: 'playlists', feed: JSON.stringify([session?.user?.id, l1.code, l2.code]),
    items: cards, limit: wide ? 2 : 1, signedIn, loaded, failed: !!playlistsError, refreshToken, refresh,
  });

  return (
    <DashboardWidgetShell
      id="playlists"
      title={t('title.playlists')}
      titleHref={preview.online ? listHref : undefined}
      icon={ListVideo}
      compact={!wide}
      bodyClassName="px-1.5 pb-1.5"
    >
      {status === 'loading' || preview.loading ? (
        <WidgetSkeleton variant="tile" />
      ) : preview.offlineEmpty ? (
        <DashboardOfflineEmpty />
      ) : !signedIn ? (
        <WidgetSignInState
          compact
          onSignIn={() => router.push(`/login?callbackUrl=${encodeURIComponent(pathname)}`)}
        />
      ) : preview.error ? (
        <WidgetErrorState compact onRetry={refresh} />
      ) : preview.items.length === 0 ? (
        <WidgetMessage
          compact
          icon={ListVideo}
          message={t('msg.no_playlists')}
          action={preview.online ? { label: t('action.create_playlist'), href: listHref } : undefined}
        />
      ) : (
        <WidgetCarousel
          items={preview.items}
          stateKey={`playlists:${l2Code}`}
          ariaLabel={t('title.playlists')}
          itemsPerPage={wide ? 2 : 1}
          renderPage={(pageItems, pageIndex) => {
            const content = pageItems.map(playlist => (
              <PlaylistCardTile key={playlist.id} playlist={playlist} l1Code={l1.code} l2Code={l2.code} wide={wide}
                online={preview.online} persist={pageIndex === 0} preferSaved={preview.savedCue} />
            ));
            return wide ? <div className="flex h-full min-h-0 flex-col gap-1 px-1 py-1">{content}</div> : content;
          }}
        />
      )}
      <DashboardSavedPreview show={preview.savedCue} />
    </DashboardWidgetShell>
  );
}

function PlaylistCardTile({ playlist, l1Code, l2Code, wide, online, persist, preferSaved }: {
  playlist: PlaylistCard; l1Code: string; l2Code: string; wide: boolean;
  online: boolean; persist: boolean; preferSaved: boolean;
}) {
  return (
    <DashboardRemoteLink
      enabled={online}
      href={`/${l1Code}/${l2Code}/playlists/${playlist.id}`}
      label={playlist.title}
      className={wide
        ? 'group/tile flex min-h-0 flex-1 items-center gap-2 overflow-hidden rounded-lg px-1 motion-safe:transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight-foreground'
        : 'group/tile flex h-full w-full min-w-0 flex-col justify-center gap-1 rounded-lg px-1 pb-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight-foreground'}
    >
      <span className={wide
        ? 'relative flex aspect-video h-full shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted'
        : 'relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg bg-muted'}>
        <DashboardPreviewImage id={`yt:${playlist.thumbnailId ?? ''}`}
          src={playlist.thumbnailId ? youtubeThumbnail(playlist.thumbnailId) : null}
          persist={persist && !!playlist.thumbnailId} preferSaved={preferSaved}
          fallback={<ListVideo aria-hidden="true" className="h-7 w-7 text-muted-foreground/50" />}
          className={coverImage} />
        <PlaylistCountBadge count={playlist.videoCount} />
        <VideoDurationBadge duration={playlist.duration} />
      </span>
      <span className={wide
        ? 'min-w-0 flex-1 truncate text-xs font-medium leading-snug'
        : 'line-clamp-1 min-w-0 px-0.5 text-xs font-medium leading-snug text-foreground'}>{playlist.title}</span>
    </DashboardRemoteLink>
  );
}
