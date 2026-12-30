import { useLanguage } from '@/contexts/LanguageContext';
import { MediaGridCell, mediaGridInsets } from '@/components/ui/media-grid-cell';
import { panel } from '@/components/ui/presentation';
import React from 'react';
import { FlatList, View, Text, ActivityIndicator } from 'react-native';
import type { YouTubeVideo } from '@langplayer/shared';
import { e2e } from '@/lib/e2e';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { gridColumnCount } from '@/lib/constants';
import { VideoCard } from './VideoCard';
import type { QueueType } from '@langplayer/utils';

interface VideoGridProps {
  videos: YouTubeVideo[];
  loading?: boolean;
  hasMore?: boolean;
  onLoadMore?: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  queueType?: QueueType;
}

export function VideoGrid({ videos, loading, hasMore, onLoadMore, onRefresh, refreshing, queueType = 'recommended' }: VideoGridProps) {
  const t = useT();
  const { width } = useResponsive();
  const { l1Lang } = useLanguage();
  const row = { direction: l1Lang.direction };
  const numColumns = gridColumnCount(width);

  if (loading && videos.length === 0) {
    return (
      <View
        className="flex-1 flex-row flex-wrap overflow-hidden pt-3"
        style={[mediaGridInsets, row]}
        accessible accessibilityRole="progressbar" accessibilityLabel={t('msg.loading')}
        {...e2e('video-grid-loading')}
      >
        {Array.from({ length: numColumns * 2 }, (_, i) => (
          <MediaGridCell key={i} columns={numColumns}>
            <View className={panel + ' overflow-hidden'}>
              <View className="aspect-video w-full bg-muted" />
              <View className="gap-3 p-3">
                <View className="h-4 w-4/5 rounded bg-muted" />
                <View className="h-3 w-1/2 rounded bg-muted" />
              </View>
            </View>
          </MediaGridCell>
        ))}
      </View>
    );
  }

  if (!loading && videos.length === 0) {
    return (
      <View className="flex-1 items-center justify-center py-16 px-4" {...e2e('video-grid-empty')}>
        <Text className="text-center text-base text-muted-foreground">{t('msg.no_videos_found')}</Text>
      </View>
    );
  }

  return (
    <View className="flex-1">
      <FlatList
        data={videos}
        keyExtractor={(item) => item.youtube_id}
        renderItem={({ item, index }) => (
          <MediaGridCell columns={numColumns}>
            <VideoCard
              video={item}
              videos={videos}
              queueType={queueType}
              testID={index === 0 ? 'video-card-first' : undefined}
            />
          </MediaGridCell>
        )}
        key={`grid-${numColumns}`}
        numColumns={numColumns}
        columnWrapperStyle={numColumns > 1 ? row : undefined}
        contentContainerStyle={{ ...mediaGridInsets, paddingTop: 12, paddingBottom: 16 }}
        onEndReached={hasMore ? onLoadMore : undefined}
        onEndReachedThreshold={0.5}
        onRefresh={onRefresh}
        refreshing={refreshing}
        ListFooterComponent={
          loading ? (
            <View className="py-4">
              <ActivityIndicator accessibilityLabel={t('msg.loading')} size="small" className="text-muted-foreground" />
            </View>
          ) : !hasMore && videos.length > 0 ? (
            <View className="py-4">
              <Text className="text-center text-sm text-muted-foreground">
                {t('msg.end_of_list')}
              </Text>
            </View>
          ) : null
        }
      />
    </View>
  );
}
