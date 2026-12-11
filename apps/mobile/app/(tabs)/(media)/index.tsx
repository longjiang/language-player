import React, { useState, useEffect, useRef } from 'react';
import { View, Text } from 'react-native';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useT } from '@/hooks/use-t';
import { e2e } from '@/lib/e2e';
import { useVideos } from '@langplayer/api-client';
import { useProgress } from '@/hooks/use-progress';
import { VideoGrid } from '@/components/video/VideoGrid';
import { LevelFilter } from '@/components/video/LevelFilter';
import { Root as Switch } from '@/components/ui/switch';
import { PageContainer } from '@/components/layout/PageContainer';
import { OfflineFeatureNotice } from '@/components/OfflineFeatureNotice';
import type { YouTubeVideo } from '@langplayer/shared';
import { baseCode } from '@langplayer/utils';
import { dropUnavailableVideos } from '@/lib/video-availability';
import { logwarn } from '@/lib/logger';

export default function ExploreScreen() {
  const { l2Lang } = useLanguage();
  const { user } = useAuth();
  const t = useT();
  const { level: savedLevel, loaded: progressLoaded } = useProgress(l2Lang.code);
  const { getRecommendations } = useVideos();

  const [videos, setVideos] = useState<YouTubeVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [level, setLevel] = useState<number | undefined>(undefined);
  // Kids mode: shows recommended kids videos of ALL levels; mutually
  // exclusive with the level pills. When active, level is cleared.
  const [kidsMode, setKidsMode] = useState(false);
  // Default feed includes music & entertainment; the toggle below the pills
  // flips to the discovery feed (which excludes them).
  const [excludeMusic, setExcludeMusic] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [page, setPage] = useState(1);
  const seededRef = useRef(false);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    if (!seededRef.current && progressLoaded && savedLevel !== undefined && !kidsMode) {
      seededRef.current = true;
      setLevel(savedLevel);
    }
  }, [progressLoaded, savedLevel, kidsMode]);

  const fetchVideos = async (append: boolean, pageNum: number) => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    try {
      const res = await getRecommendations({
        l2: baseCode(l2Lang.code),
        // Kids mode shows all levels, so drop the level when kids is active.
        level: kidsMode ? undefined : level,
        limit: 24,
        page: pageNum,
        userId: user?.id,
        categoryMode: excludeMusic ? 'discovery' : 'mixed',
        madeForKids: kidsMode,
      });
      if (seq !== requestSeqRef.current) return;
      const newVideos: YouTubeVideo[] = Array.isArray(res) ? res : (res as any)?.videos ?? (res as any)?.data ?? [];
      // SPEC-138: drop videos whose YouTube cover no longer exists while the
      // grid still shows its loading state, so no card is painted then removed.
      const available = await dropUnavailableVideos(newVideos);
      if (seq !== requestSeqRef.current) return;
      setVideos((prev) => {
        const combined = append ? [...prev, ...available] : available;
        // Deduplicate — paginated responses can overlap between pages.
        const seen = new Set<string>();
        return combined.filter((v: YouTubeVideo) => {
          if (!v.youtube_id || seen.has(v.youtube_id)) return false;
          seen.add(v.youtube_id);
          return true;
        });
      });
      // Raw page length: a hidden video must not end pagination early.
      setHasMore(newVideos.length >= 24);
      setError(null);
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      logwarn('[explore] Fetch failed:', err);
      if (videos.length === 0) setError('msg.no_videos_found');
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  };

  useEffect(() => {
    if (!progressLoaded) return;
    setPage(1);
    fetchVideos(false, 1);
  }, [l2Lang.code, level, kidsMode, excludeMusic, progressLoaded]);

  const handleLoadMore = () => {
    if (loading || !hasMore) return;
    const nextPage = page + 1;
    setPage(nextPage);
    fetchVideos(true, nextPage);
  };

  const handleRefresh = () => {
    setRefreshing(true);
    fetchVideos(false, 1);
  };

  return (
    <PageContainer maxWidth="7xl" {...e2e('explore-screen')}>
      <View className="px-4 pt-4 pb-1">
        <Text className="text-3xl font-bold text-foreground">
          {t('msg.explore_media_for', { l2: l2Lang.name })}
        </Text>
        <Text className="mt-1 text-base text-muted-foreground">
          {t('msg.find_videos_matched')}
        </Text>
      </View>
      <OfflineFeatureNotice />
      <LevelFilter level={level} onSelect={setLevel} kidsSelected={kidsMode} onKidsChange={setKidsMode} l2Code={l2Lang.code} />
        {/* Exclude music & entertainment toggle (below the pills) */}
        <View className="flex-row items-center px-4 py-2">
          <Switch checked={excludeMusic} onCheckedChange={setExcludeMusic} />
          <Text className="ml-3 text-sm text-muted-foreground">{t('filter.exclude_music_and_entertainment')}</Text>
        </View>
        {error && videos.length === 0 && (
          <View className="mx-4 mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3">
            <Text className="text-base text-destructive">{t(error as any)}</Text>
          </View>
        )}
        <VideoGrid
          videos={videos}
          loading={loading}
          hasMore={hasMore}
          onLoadMore={handleLoadMore}
          onRefresh={handleRefresh}
          refreshing={refreshing}
          queueType="recommended"
        />
    </PageContainer>
  );
}
