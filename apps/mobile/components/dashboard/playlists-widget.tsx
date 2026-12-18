import React, { useEffect } from 'react';
import { View, Text, Pressable } from 'react-native';
import { router } from 'expo-router';
import { ListVideo } from 'lucide-react-native';
import type { Playlist } from '@langplayer/shared';
import { baseCode } from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useUserLibraryContext } from '@/contexts/UserLibraryContext';
import { useT } from '@/hooks/use-t';
import { ICON_MUTED } from '@/lib/theme-colors';
import { videoCoverUrl } from '@/lib/video-thumbnail';
import { VideoDurationBadge, PlaylistCountBadge, DashboardImage } from './dashboard-badges';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';

/**
 * Playlists — 1×1 is one playlist tile per page; the 2×1 variant puts a 16:9
 * thumbnail to the left of each title and shows two playlists at a time.
 */
export function PlaylistsWidget({ size, refreshToken = 0 }: DashboardWidgetProps) {
  const { l2Lang } = useLanguage();
  const t = useT();
  const { loading: authLoading } = useAuth();
  const { loaded, isSignedIn, getPlaylists, playlistsError, refresh } = useUserLibraryContext();
  const l2Code = baseCode(l2Lang.code);
  const playlists = getPlaylists(l2Code);
  const wide = size?.cols === 2;

  useEffect(() => {
    if (refreshToken > 0) refresh();
  }, [refresh, refreshToken]);

  return (
    <DashboardWidgetShell
      id="playlists"
      title={t('title.playlists')}
      onTitlePress={() => router.push('/(tabs)/(me)/playlists' as any)}
      icon={ListVideo}
      compact={!wide}
      bodyClassName="px-1.5 pb-1.5"
    >
      {authLoading || (isSignedIn && !loaded) ? (
        <WidgetSkeleton variant="tile" />
      ) : !isSignedIn ? (
        <WidgetSignInState compact onSignIn={() => router.push('/login' as any)} />
      ) : playlistsError ? (
        <WidgetErrorState compact onRetry={refresh} />
      ) : playlists.length === 0 ? (
        <WidgetMessage
          compact
          icon={ListVideo}
          message={t('msg.no_playlists')}
          action={{ label: t('action.create_playlist'), onPress: () => router.push('/(tabs)/(me)/playlists' as any) }}
        />
      ) : (
        <WidgetCarousel
          items={playlists}
          stateKey={`playlists:${l2Code}`}
          ariaLabel={t('title.playlists')}
          itemsPerPage={wide ? 2 : 1}
          renderPage={(pageItems) =>
            wide ? (
              <View className="h-full flex-col gap-1 px-1 py-1">
                {pageItems.map((playlist) => (
                  <PlaylistRow key={playlist.id} playlist={playlist} />
                ))}
              </View>
            ) : (
              <PlaylistTile playlist={pageItems[0]!} />
            )
          }
        />
      )}
    </DashboardWidgetShell>
  );
}

function goToPlaylist(id: Playlist['id']) {
  router.push(`/(tabs)/(me)/playlists/${id}` as any);
}

function PlaylistThumb({ playlist }: { playlist: Playlist }) {
  const first = playlist.videos[0];
  return first?.youtube_id ? (
    <DashboardImage uri={videoCoverUrl(first.youtube_id)} style={{ width: '100%', height: '100%' }} />
  ) : (
    <View className="h-full w-full items-center justify-center bg-muted">
      <ListVideo size={26} color={ICON_MUTED} />
    </View>
  );
}

function PlaylistTile({ playlist }: { playlist: Playlist }) {
  return (
    <Pressable
      onPress={() => goToPlaylist(playlist.id)}
      accessibilityRole="link"
      accessibilityLabel={playlist.title}
      className="h-full w-full min-w-0 flex-col justify-center gap-1 rounded-lg px-1 pb-0.5"
    >
      <View className="relative aspect-video w-full overflow-hidden rounded-lg bg-muted">
        <PlaylistThumb playlist={playlist} />
        <PlaylistCountBadge count={playlist.videos.length} />
        <VideoDurationBadge duration={playlist.videos[0]?.duration} />
      </View>
      <Text className="min-w-0 px-0.5 text-[10px] font-medium leading-tight text-foreground" numberOfLines={1}>
        {playlist.title}
      </Text>
    </Pressable>
  );
}

function PlaylistRow({ playlist }: { playlist: Playlist }) {
  return (
    <Pressable
      onPress={() => goToPlaylist(playlist.id)}
      accessibilityRole="link"
      accessibilityLabel={playlist.title}
      className="min-h-0 flex-1 flex-row items-center gap-2 overflow-hidden rounded-lg px-1"
    >
      <View className="relative aspect-video h-full shrink-0 overflow-hidden rounded-md bg-muted">
        <PlaylistThumb playlist={playlist} />
        <PlaylistCountBadge count={playlist.videos.length} />
        <VideoDurationBadge duration={playlist.videos[0]?.duration} />
      </View>
      <Text className="min-w-0 flex-1 text-xs font-medium leading-snug text-foreground" numberOfLines={1}>
        {playlist.title}
      </Text>
    </Pressable>
  );
}
