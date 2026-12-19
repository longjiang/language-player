import React, { useEffect } from 'react';
import { View, Text, Pressable } from 'react-native';
import { router } from 'expo-router';
import { ListVideo } from 'lucide-react-native';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useUserLibraryContext } from '@/contexts/UserLibraryContext';
import { useT } from '@/hooks/use-t';
import { ICON_MUTED } from '@/lib/theme-colors';
import { playlistPreviewImages, type PlaylistCard } from '@/lib/dashboard-library-preview';
import { videoCoverUrl } from '@/lib/video-thumbnail';
import { VideoDurationBadge, PlaylistCountBadge } from './dashboard-badges';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import { OfflinePreviewMessage, PreviewCue, PreviewThumbnail, useRemotePreviewAction } from './preview-state';
import { useLibraryDashboardPreview } from './use-library-dashboard-preview';
import type { DashboardWidgetProps } from './widget-types';

export function PlaylistsWidget({ size, refreshToken = 0 }: DashboardWidgetProps) {
  const { l2Lang } = useLanguage();
  const t = useT();
  const { loading: authLoading } = useAuth();
  const { isSignedIn, playlistPreview, refresh } = useUserLibraryContext();
  const wide = size?.cols === 2;
  const perPage = wide ? 2 : 1;
  const preview = useLibraryDashboardPreview('playlists', playlistPreview, perPage, playlistPreviewImages);
  const remoteAction = useRemotePreviewAction(preview.offline);
  const openShelf = () => remoteAction(() => router.push('/(tabs)/(me)/playlists' as any));

  useEffect(() => {
    if (refreshToken > 0) refresh();
  }, [refresh, refreshToken]);

  return (
    <DashboardWidgetShell
      id="playlists"
      title={t('title.playlists')}
      onTitlePress={openShelf}
      icon={ListVideo}
      compact={!wide}
      bodyClassName="px-1.5 pb-1.5"
    >
      <PreviewCue saved={preview.saved} offline={preview.offline} />
      {authLoading ? <WidgetSkeleton variant="tile" />
      : !isSignedIn ? <WidgetSignInState compact onSignIn={() => router.push('/login' as any)} />
      : preview.loading ? <WidgetSkeleton variant="tile" />
      : preview.offlineEmpty ? <OfflinePreviewMessage />
      : preview.error ? <WidgetErrorState compact onRetry={refresh} />
      : !preview.items?.length ? (
        <WidgetMessage compact icon={ListVideo} message={t('msg.no_playlists')}
          action={preview.offline ? undefined : { label: t('action.create_playlist'), onPress: openShelf }} />
      ) : (
        <WidgetCarousel
          items={preview.items}
          stateKey={`playlists:${l2Lang.code}`}
          ariaLabel={t('title.playlists')}
          itemsPerPage={perPage}
          renderPage={(pageItems) => (
            <View className={wide ? 'h-full flex-col gap-1 px-1 py-1' : 'h-full'}>
              {pageItems.map((playlist) => {
                const cover = playlist.coverVideo;
                const uri = cover ? (preview.saved ? preview.images[cover] : undefined)
                  ?? (preview.offline ? undefined : videoCoverUrl(cover)) : undefined;
                return (
                  <PlaylistCardView key={playlist.id} playlist={playlist} wide={wide} uri={uri}
                    onPress={() => remoteAction(() => router.push(`/(tabs)/(me)/playlists/${playlist.id}` as any))} />
                );
              })}
            </View>
          )}
        />
      )}
    </DashboardWidgetShell>
  );
}

function PlaylistCardView({ playlist, uri, wide, onPress }: {
  playlist: PlaylistCard; uri?: string; wide: boolean; onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={playlist.title}
      className={wide ? 'min-h-0 flex-1 flex-row items-center gap-2 overflow-hidden rounded-lg px-1'
        : 'h-full w-full min-w-0 flex-col justify-center gap-1 rounded-lg px-1 pb-0.5'}
    >
      <View className={`relative aspect-video items-center justify-center overflow-hidden rounded-lg bg-muted ${wide ? 'h-full shrink-0' : 'w-full'}`}>
        <PreviewThumbnail uri={uri} label={playlist.title} fallback={<ListVideo size={26} color={ICON_MUTED} />} />
        <PlaylistCountBadge count={playlist.count} />
        <VideoDurationBadge duration={playlist.duration} />
      </View>
      <Text className={`min-w-0 text-xs font-medium leading-snug text-foreground ${wide ? 'flex-1' : 'px-0.5'}`} numberOfLines={1}>
        {playlist.title}
      </Text>
    </Pressable>
  );
}
