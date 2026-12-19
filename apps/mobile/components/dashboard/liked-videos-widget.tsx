import React, { useEffect } from 'react';
import { View, Text, Pressable } from 'react-native';
import { router } from 'expo-router';
import { Heart } from 'lucide-react-native';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useUserLibraryContext } from '@/contexts/UserLibraryContext';
import { useT } from '@/hooks/use-t';
import { ICON_MUTED } from '@/lib/theme-colors';
import { likedPreviewImages, type LikedCard } from '@/lib/dashboard-library-preview';
import { videoCoverUrl } from '@/lib/video-thumbnail';
import { VideoDurationBadge } from './dashboard-badges';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import { OfflinePreviewMessage, PreviewCue, PreviewThumbnail, useRemotePreviewAction } from './preview-state';
import { useLibraryDashboardPreview } from './use-library-dashboard-preview';
import type { DashboardWidgetProps } from './widget-types';

export function LikedVideosWidget({ size, refreshToken = 0 }: DashboardWidgetProps) {
  const { l2Lang } = useLanguage();
  const t = useT();
  const { loading: authLoading } = useAuth();
  const { isSignedIn, likedPreview, refresh } = useUserLibraryContext();
  const wide = size?.cols === 2;
  const perPage = wide ? 2 : 1;
  const preview = useLibraryDashboardPreview('liked-videos', likedPreview, perPage, likedPreviewImages);
  const remoteAction = useRemotePreviewAction(preview.offline);

  useEffect(() => {
    if (refreshToken > 0) refresh();
  }, [refresh, refreshToken]);

  return (
    <DashboardWidgetShell
      id="liked-videos"
      title={t('title.liked_videos')}
      onTitlePress={() => remoteAction(() => router.push('/(tabs)/(me)/liked-videos' as any))}
      icon={Heart}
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
        <WidgetMessage compact icon={Heart} message={t('msg.no_liked_videos')}
          action={preview.offline ? undefined : {
            label: t('action.find_videos_to_like'), onPress: () => remoteAction(() => router.push('/(tabs)/(media)' as any)),
          }} />
      ) : (
        <WidgetCarousel
          items={preview.items}
          stateKey={`liked-videos:${l2Lang.code}`}
          ariaLabel={t('title.liked_videos')}
          itemsPerPage={perPage}
          renderPage={(pageItems) => (
            <View className={wide ? 'h-full flex-col gap-1 px-1 py-1' : 'h-full'}>
              {pageItems.map((item) => {
                const cover = item.youtube_id;
                const uri = (preview.saved ? preview.images[cover] : undefined)
                  ?? (preview.offline ? undefined : videoCoverUrl(cover));
                return <LikedCardView key={item.id} item={item} wide={wide} uri={uri}
                  onPress={() => remoteAction(() => router.push(`/(tabs)/(media)/watch/${cover}` as any))} />;
              })}
            </View>
          )}
        />
      )}
    </DashboardWidgetShell>
  );
}

function LikedCardView({ item, uri, wide, onPress }: {
  item: LikedCard; uri?: string; wide: boolean; onPress: () => void;
}) {
  const t = useT();
  const title = item.title ?? t('label.untitled_video');
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={title}
      className={wide ? 'min-h-0 flex-1 flex-row items-center gap-2 overflow-hidden rounded-lg px-1'
        : 'h-full w-full min-w-0 flex-col justify-center gap-1 rounded-lg px-1 pb-0.5'}
    >
      <View className={`relative aspect-video items-center justify-center overflow-hidden rounded-lg bg-muted ${wide ? 'h-full shrink-0' : 'w-full'}`}>
        <PreviewThumbnail uri={uri} label={title} fallback={<Heart size={26} color={ICON_MUTED} />} />
        <VideoDurationBadge duration={item.duration} />
      </View>
      <Text className={`min-w-0 text-xs font-medium leading-snug text-foreground ${wide ? 'flex-1' : 'px-0.5'}`} numberOfLines={1}>
        {title}
      </Text>
    </Pressable>
  );
}
