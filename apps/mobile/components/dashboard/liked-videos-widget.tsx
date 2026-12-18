import React, { useEffect } from 'react';
import { View, Text, Pressable } from 'react-native';
import { router } from 'expo-router';
import { Heart } from 'lucide-react-native';
import type { LikedVideo } from '@langplayer/shared';
import { baseCode } from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useUserLibraryContext } from '@/contexts/UserLibraryContext';
import { useT } from '@/hooks/use-t';
import { ICON_MUTED } from '@/lib/theme-colors';
import { videoCoverUrl } from '@/lib/video-thumbnail';
import { VideoDurationBadge, DashboardImage } from './dashboard-badges';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';

/**
 * Liked Videos — 1×1 is one 16:9 thumbnail per page; the 2×1 variant pairs a
 * 16:9 thumbnail on the left with the title on the right, two videos at once.
 */
export function LikedVideosWidget({ size, refreshToken = 0 }: DashboardWidgetProps) {
  const { l2Lang } = useLanguage();
  const t = useT();
  const { loading: authLoading } = useAuth();
  const { loaded, isSignedIn, getLikedVideos, likesError, refresh } = useUserLibraryContext();
  const l2Code = baseCode(l2Lang.code);
  const liked = getLikedVideos(l2Code);
  const wide = size?.cols === 2;

  useEffect(() => {
    if (refreshToken > 0) refresh();
  }, [refresh, refreshToken]);

  return (
    <DashboardWidgetShell
      id="liked-videos"
      title={t('title.liked_videos')}
      onTitlePress={() => router.push('/(tabs)/(me)/liked-videos' as any)}
      icon={Heart}
      compact={!wide}
      bodyClassName="px-1.5 pb-1.5"
    >
      {authLoading || (isSignedIn && !loaded) ? (
        <WidgetSkeleton variant="tile" />
      ) : !isSignedIn ? (
        <WidgetSignInState compact onSignIn={() => router.push('/login' as any)} />
      ) : likesError ? (
        <WidgetErrorState compact onRetry={refresh} />
      ) : liked.length === 0 ? (
        <WidgetMessage
          compact
          icon={Heart}
          message={t('msg.no_liked_videos')}
          action={{ label: t('action.find_videos_to_like'), onPress: () => router.push('/(tabs)/(media)' as any) }}
        />
      ) : (
        <WidgetCarousel
          items={liked}
          stateKey={`liked-videos:${l2Code}`}
          ariaLabel={t('title.liked_videos')}
          itemsPerPage={wide ? 2 : 1}
          renderPage={(pageItems) =>
            wide ? (
              <View className="h-full flex-col gap-1 px-1 py-1">
                {pageItems.map((item) => (
                  <LikedRow key={item.youtube_id} item={item} />
                ))}
              </View>
            ) : (
              <LikedTile item={pageItems[0]!} />
            )
          }
        />
      )}
    </DashboardWidgetShell>
  );
}

function goToWatch(item: LikedVideo) {
  router.push(`/(tabs)/(media)/watch/${item.youtube_id}` as any);
}

function LikedThumb({ item }: { item: LikedVideo }) {
  return (
    <DashboardImage
      uri={videoCoverUrl(item.youtube_id)}
      style={{ width: '100%', height: '100%' }}
      fallback={<Heart size={26} color={ICON_MUTED} />}
    />
  );
}

function LikedTile({ item }: { item: LikedVideo }) {
  const t = useT();
  const title = item.title ?? t('label.untitled_video');
  return (
    <Pressable
      onPress={() => goToWatch(item)}
      accessibilityRole="link"
      accessibilityLabel={title}
      className="h-full w-full min-w-0 flex-col justify-center gap-1 rounded-lg px-1 pb-0.5"
    >
      <View className="relative block aspect-video w-full overflow-hidden rounded-lg bg-muted">
        <LikedThumb item={item} />
        <VideoDurationBadge duration={item.duration} />
      </View>
      <Text className="min-w-0 px-0.5 text-[10px] font-medium leading-tight text-foreground" numberOfLines={1}>
        {title}
      </Text>
    </Pressable>
  );
}

function LikedRow({ item }: { item: LikedVideo }) {
  const t = useT();
  const title = item.title ?? t('label.untitled_video');
  return (
    <Pressable
      onPress={() => goToWatch(item)}
      accessibilityRole="link"
      accessibilityLabel={title}
      className="min-h-0 flex-1 flex-row items-center gap-2 overflow-hidden rounded-lg px-1"
    >
      <View className="relative aspect-video h-full shrink-0 overflow-hidden rounded-md bg-muted">
        <LikedThumb item={item} />
        <VideoDurationBadge duration={item.duration} />
      </View>
      <Text className="min-w-0 flex-1 text-xs font-medium leading-snug text-foreground" numberOfLines={1}>
        {title}
      </Text>
    </Pressable>
  );
}
