import { panel } from '@/components/ui/presentation';
import { usePalette } from '@/hooks/use-palette';
import { cn } from '@/lib/utils';
import React, { useEffect, useState } from 'react';
import { View, Text, Image, type ImageErrorEvent } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { router } from 'expo-router';
import { Film } from 'lucide-react-native';
import type { YouTubeVideo } from '@langplayer/shared';
import {
  getLevelFromDifficulty,
  formatNumericLevel,
  primaryScale,
  youTubeCategoryLabel,
  localeDisplayName,
} from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { useVideoPlayer } from '@/contexts/VideoPlayerContext';
import { useDifficultyProfile } from '@/hooks/use-difficulty-profile';
import { e2e } from '@/lib/e2e';
import { levelBgClass } from '@/lib/level-colors';
import { videoCoverUrl } from '@/lib/video-thumbnail';
import { ChannelActionsMenu } from './ChannelActionsMenu';
import { baseCode, type QueueType } from '@langplayer/utils';
import { PYTHON_API_URL } from '@/lib/api-url';
import { apiClient, createChannelTitleLookup } from '@langplayer/api-client';

const lookupTitle = createChannelTitleLookup((l2) =>
  apiClient.get('/channels', { params: { l2 } }),
);

interface VideoCardProps {
  video: YouTubeVideo;
  layout?: 'card' | 'list';
  /** When provided, tapping the card starts the video in this queue. */
  videos?: YouTubeVideo[];
  onQueueSelect?: (youtubeId: string) => void;
  queueType?: QueueType;
  isActive?: boolean;
  /** Optional testID override. When set, this replaces the auto-generated video-card-{youtube_id}. */
  testID?: string;
  /** Hide the "..." actions menu (e.g. clean tv-show queue rows). Default: true. */
  showActionsMenu?: boolean;
}

function formatDuration(seconds: number | string | undefined): string {
  if (seconds == null || seconds === '') return '';
  let num: number;
  if (typeof seconds === 'string') {
    // Support ISO 8601 durations (PT1H23M45S) as well as plain seconds.
    const m = seconds.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?/);
    if (m) {
      num = parseInt(m[1] ?? '0', 10) * 3600 + parseInt(m[2] ?? '0', 10) * 60 + parseFloat(m[3] ?? '0');
    } else {
      num = parseFloat(seconds);
    }
  } else {
    num = seconds;
  }
  if (isNaN(num) || num <= 0) return '';
  const mins = Math.floor(num / 60);
  const secs = Math.floor(num % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

const viewFormats = new Map<string, Intl.NumberFormat>();

function formatViews(views: number | undefined, locale: string): string {
  if (!views) return '';
  let format = viewFormats.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
    viewFormats.set(locale, format);
  }
  return format.format(views);
}

export function VideoCard({ video, layout = 'card', videos, onQueueSelect, queueType = 'recommended', isActive = false, testID: testIDOverride, showActionsMenu = true }: VideoCardProps) {
  const t = useT();
  const colors = usePalette();
  const { l1Lang, l2Lang } = useLanguage();
  const { playVideo } = useVideoPlayer();
  const profiles = useDifficultyProfile();
  const channelId = layout === 'card' ? video.channel_id : undefined;
  const language = baseCode(l2Lang.code);
  const [channel, setChannel] = useState<{ id: string; language: string; title: string }>();
  const [failedAvatar, setFailedAvatar] = useState<string>();
  useEffect(() => {
    if (!channelId) return;
    let cancelled = false;
    void lookupTitle(language, channelId).then((title) => {
      if (!cancelled && title) setChannel({ id: channelId, language, title });
    });
    return () => { cancelled = true; };
  }, [channelId, language]);
  const channelTitle = channel && channel.id === channelId && channel.language === language
    ? channel.title : undefined;
  const avatar = channelId && failedAvatar !== channelId
    ? `${PYTHON_API_URL}/channel-thumbnail?channel_id=${encodeURIComponent(channelId)}`
    : undefined;
  const duration = formatDuration(video.duration);
  const views = formatViews(video.views, l1Lang.code);
  const level = getLevelFromDifficulty(video.difficulty, profiles?.[l2Lang.code]);
  const levelLabel = level != null ? formatNumericLevel(level, primaryScale(l2Lang.code)).short : null;
  const thumbnail = videoCoverUrl(video.youtube_id);
  const testID = testIDOverride ?? `video-card-${video.youtube_id}`;
  // SPEC-140: category and locale are named as plain text next to the views,
  // resolved at render time so they follow the interface language; a missing
  // value renders nothing.
  const categoryLabel =
    video.category != null
      ? youTubeCategoryLabel(Number(video.category), t, (id) =>
          t('label.category_n', { n: id }),
        )
      : null;
  const localeLabel = video.locale
    ? localeDisplayName(video.locale, l1Lang.code, t)
    : null;

  // SPEC-138: a cover that will not load renders a muted tile instead of a
  // blank box (iOS rejects any non-200 thumbnail, so a deleted video used to
  // show nothing at all). Tracked by id so a recycled card never inherits the
  // previous video's failure; the response code tells a deleted video (404)
  // apart from an offline/blocked request, which must not be labelled.
  const [failedCoverId, setFailedCoverId] = useState<string | null>(null);
  const [failedCoverStatus, setFailedCoverStatus] = useState<number | null>(null);
  const coverFailed = failedCoverId === video.youtube_id;
  const coverUnavailable = coverFailed && failedCoverStatus === 404;

  const handleCoverError = (event: ImageErrorEvent) => {
    // iOS reports the HTTP status through RCTImageView's error payload; the
    // React Native type does not model it, and Android may omit it entirely.
    const { responseCode } = event.nativeEvent as { responseCode?: number | null };
    setFailedCoverStatus(typeof responseCode === 'number' ? responseCode : null);
    setFailedCoverId(video.youtube_id);
  };

  const handlePress = () => {
    if (onQueueSelect) return onQueueSelect(video.youtube_id);
    if (videos && videos.length > 0) {
      playVideo(video, videos, queueType);
      return;
    }
    router.push(`/(tabs)/(media)/watch/${video.youtube_id}` as any);
  };

  const actions = showActionsMenu && <ChannelActionsMenu channelId={video.channel_id} video={video} />;
  if (layout === 'list') {
    return (
      <View style={{ direction: l1Lang.direction }} className="flex-row items-center">
        <Pressable
          onPress={handlePress}
          accessibilityRole="button"
          accessibilityState={{ selected: isActive }}
          className={`min-w-0 flex-1 flex-row items-center gap-3 rounded-xl border px-3 py-2 active:bg-muted ${isActive ? 'border-highlight-foreground/60 bg-highlight/50' : 'border-transparent'}`}
          {...e2e(testID)}
        >
          <View className="relative h-12 w-20">
            {coverFailed ? (
              <View className="h-12 w-20 items-center justify-center rounded-md bg-muted">
                <Film size={16} color={colors.mutedForeground} />
              </View>
            ) : (
              <Image
                source={{ uri: thumbnail }}
                className="h-12 w-20 rounded-md"
                onError={handleCoverError}
              />
            )}
            {levelLabel && level != null && (
              <View className={`absolute left-1 top-1 rounded px-1 py-0 ${levelBgClass(level)}`}>
                <Text className="text-[10px] font-bold text-primary-foreground">{levelLabel}</Text>
              </View>
            )}
          </View>
          <View className="flex-1">
            <Text className={`text-xs font-medium ${isActive ? 'font-bold text-highlight-foreground' : 'text-foreground'}`} numberOfLines={1}>
              {video.title ?? ''}
            </Text>
            <View className="mt-0.5 flex-row items-center gap-1.5 overflow-hidden">
              {duration ? <Text className="shrink-0 text-xs text-muted-foreground">{duration}</Text> : null}
              {views ? <Text className="shrink-0 text-xs text-muted-foreground">{views}</Text> : null}
              {categoryLabel ? (
                <>
                  <Text className="shrink-0 text-xs text-muted-foreground">·</Text>
                  <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                    {categoryLabel}
                  </Text>
                </>
              ) : null}
              {localeLabel ? (
                <>
                  <Text className="shrink-0 text-xs text-muted-foreground">·</Text>
                  <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                    {localeLabel}
                  </Text>
                </>
              ) : null}
            </View>
          </View>
        </Pressable>
        {actions}
      </View>
    );
  }

  return (
    <View style={{ direction: l1Lang.direction }} className={panel + ' overflow-hidden'}>
      <Pressable
        onPress={handlePress}
        accessibilityRole="button"
        accessibilityState={{ selected: isActive }}
        className={cn("active:bg-muted", isActive && "bg-highlight/50")}
        {...e2e(testID)}
      >
        <View className="relative">
          {coverFailed ? (
            <View className="aspect-video w-full items-center justify-center bg-muted">
              <Film size={28} color={colors.mutedForeground} />
              {coverUnavailable ? (
                <Text className="mt-1 text-xs text-muted-foreground">{t('label.unavailable')}</Text>
              ) : null}
            </View>
          ) : (
            <Image
              source={{ uri: thumbnail }}
              className="aspect-video w-full"
              onError={handleCoverError}
            />
          )}
          {levelLabel && level != null && (
            <View className={`absolute start-2.5 top-2.5 rounded-md px-2 py-0.5 ${levelBgClass(level)}`}>
              <Text className="text-xs font-bold text-primary-foreground">{levelLabel}</Text>
            </View>
          )}
          {duration ? (
            <View className="absolute bottom-2.5 end-2.5 rounded-md bg-foreground/90 px-1.5 py-0.5 dark:bg-background/90">
              <Text className="text-xs font-semibold tabular-nums text-primary-foreground">{duration}</Text>
            </View>
          ) : null}
        </View>
        <View className="min-h-[56px] p-3 sm:p-4">
          <Text style={{ writingDirection: 'auto' }} className={cn('text-base font-semibold text-foreground', showActionsMenu && 'me-9')} numberOfLines={2}>
            {video.title || t('label.untitled_video')}
          </Text>
          <View className="mt-3 flex-row items-center gap-2.5">
            {avatar ? (
              <Image source={{ uri: avatar }} className="h-8 w-8 rounded-full bg-muted"
                onError={() => setFailedAvatar(channelId)} />
            ) : null}
            <View className="min-w-0 flex-1 gap-0.5">
              {channelTitle || views ? (
                <View className="flex-row items-center">
                  {channelTitle ? (
                    <Text className="shrink text-xs font-semibold text-foreground" numberOfLines={1}>
                      {channelTitle}
                    </Text>
                  ) : null}
                  {views ? (
                    <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                      {channelTitle ? ' · ' : ''}{t('label.views_count', { count: views })}
                    </Text>
                  ) : null}
                </View>
              ) : null}
              {categoryLabel || localeLabel ? (
                <Text className="self-start text-xs text-muted-foreground" numberOfLines={1}>
                  {[categoryLabel, localeLabel].filter(Boolean).join(' · ')}
                </Text>
              ) : null}
            </View>
          </View>
        </View>
      </Pressable>
      {actions && (
        <View pointerEvents="box-none" className="absolute inset-0">
          {/* Follow the thumbnail edge even when the title wraps. Keep playback and menu separate. */}
          <View pointerEvents="none" className="aspect-video w-full" />
          <View className="mt-1 self-end">{actions}</View>
        </View>
      )}
    </View>
  );
}
