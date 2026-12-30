import { PageHeading } from '@/components/ui/page-heading';
import { chip, panel } from '@/components/ui/presentation';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, ScrollView, ActivityIndicator } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { Button, buttonTextClass } from '@/components/ui/button';
import { SearchBar } from '@/components/ui/search-bar';
import { router, useLocalSearchParams } from 'expo-router';
import { useLanguage } from '@/contexts/LanguageContext';
import { useT } from '@/hooks/use-t';
import { localizedError } from '@/lib/errors';
import { e2e } from '@/lib/e2e';
import { useVideos, apiClient } from '@langplayer/api-client';
import { VideoGrid } from '@/components/video/VideoGrid';
import { baseCode } from '@langplayer/utils';
import { dropUnavailableVideos } from '@/lib/video-availability';
import {
  formatTagSearchQuery,
  isTagSearchQuery,
  parseTagSearchQuery,
} from '@langplayer/shared';
import { AlertCircle, Film, Search, Tag } from 'lucide-react-native';
import { usePalette } from '@/hooks/use-palette';
import type { YouTubeVideo } from '@langplayer/shared';
import { PageContainer } from '@/components/layout/PageContainer';
import { OfflineFeatureNotice } from '@/components/OfflineFeatureNotice';

interface VideoTag {
  tag: string;
  video_count: number;
}

const YOUTUBE_URL_RE = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;

export default function SearchScreen() {
  const { l2Lang } = useLanguage();
  const colors = usePalette();
  const t = useT();
  const videosApi = useVideos();
  const { q: qParam } = useLocalSearchParams<{ q?: string }>();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ term: string; videos: YouTubeVideo[] } | null>(null);
  const requestId = useRef(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [tags, setTags] = useState<VideoTag[]>([]);
  const [tagsLoading, setTagsLoading] = useState(true);
  const [tagsExpanded, setTagsExpanded] = useState(false);
  /** Last `q` param this screen auto-searched, so re-renders don't repeat it. */
  const autoSearchedRef = useRef<string | null>(null);

  const INITIAL_TAG_COUNT = 15;

  // Fetch popular tags
  useEffect(() => {
    let cancelled = false;
    setTagsLoading(true);
    apiClient.get<VideoTag[]>('/video-tags', {
      params: { l2: baseCode(l2Lang.code), limit: 50, min_count: 2 },
    }).then((data) => {
      if (!cancelled) { setTags(data); setTagsLoading(false); }
    }).catch(() => {
      if (!cancelled) setTagsLoading(false);
    });
    return () => { cancelled = true; };
  }, [l2Lang.code]);

  const extractYouTubeID = (url: string): string | null => {
    const match = url.match(YOUTUBE_URL_RE);
    return (match && match[2]?.length === 11) ? match[2] : null;
  };

  const doSearch = useCallback(async (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;

    // `#news` means "search videos tagged news" (not a title search):
    // the field keeps the `#`, the API gets the bare tag.
    const byTag = isTagSearchQuery(trimmed);
    const searchTerm = parseTagSearchQuery(trimmed);
    if (!searchTerm) return;

    // A `#` query is always a tag search, even if the tag looks like a URL.
    if (!byTag) {
      const youtubeId = extractYouTubeID(searchTerm);
      if (youtubeId) {
        router.push(`/(tabs)/(media)/watch/${youtubeId}` as any);
        return;
      }
    }

    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    setResults(null);
    setHasSearched(true);

    try {
      const res = byTag
        ? await videosApi.searchByTitle({ tag: searchTerm, l2: baseCode(l2Lang.code), limit: 50 })
        : await videosApi.searchByTitle({ q: searchTerm, l2: baseCode(l2Lang.code), limit: 50 });
      // SPEC-138: hide results whose YouTube cover no longer exists.
      if (id !== requestId.current) return;
      const videos = await dropUnavailableVideos(Array.isArray(res) ? res : []);
      if (id === requestId.current) setResults({ term: trimmed, videos });
    } catch (err: any) {
      if (id === requestId.current) setError(localizedError(t, err, 'error.something_went_wrong'));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [videosApi, l2Lang.code, t]);

  // Auto-search from a `?q=` param (e.g. a tag pill on the watch page pushes
  // `?q=%23news`). Guarded by autoSearchedRef so re-renders don't repeat it.
  useEffect(() => {
    const q = typeof qParam === 'string' ? qParam.trim() : '';
    if (!q || q === autoSearchedRef.current) return;
    autoSearchedRef.current = q;
    setQuery(q);
    void doSearch(q);
  }, [qParam, doSearch]);

  const handleTagClick = (tag: string) => {
    // A tag click is a *tag* search (`#news`), not a keyword/title search.
    const tagQuery = formatTagSearchQuery(tag);
    setQuery(tagQuery);
    doSearch(tagQuery);
  };

  const visibleTags = tagsExpanded ? tags : tags.slice(0, INITIAL_TAG_COUNT);
  const hasResults = results !== null && results.videos.length > 0;
  // When the field holds a YouTube URL, the submit action becomes "Import"
  // (navigate straight to the video) instead of a text search.
  const isImport = !isTagSearchQuery(query) && !!extractYouTubeID(query.trim());

  return (
    <PageContainer maxWidth={hasResults ? '7xl' : '2xl'}>
      <PageHeading icon={Search} title={t('title.search')} compact={hasSearched} className="px-4 py-4" />
      <OfflineFeatureNotice />

      {/* Search bar */}
      <View className={panel + " mx-4 flex-row flex-wrap items-center gap-2 p-2"}>
        <View className="min-w-[128px] flex-1">
          <SearchBar
            size="large"
            value={query}
            onChangeText={setQuery}
            onSubmit={() => doSearch(query)}
            placeholder={t('placeholder.search_dots')}
            inputProps={{ autoFocus: true, ...e2e('search-input') }}
          />
        </View>
        <Button
          onPress={() => doSearch(query)}
          size="lg"
          className="h-auto min-h-11 shrink px-3"
          accessibilityState={{ busy: loading, disabled: loading || !query.trim() }}
          disabled={loading || !query.trim()}
          {...e2e('search-button')}
        >
          <Text className={buttonTextClass('default')}>{isImport ? t('action.import') : t('action.search')}</Text>
        </Button>
      </View>

      {!hasSearched && (
        <ScrollView className="mt-4 px-4" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 32 }}>
          <Text className="mb-4 text-sm text-muted-foreground">{t('msg.paste_youtube_url')}</Text>
          {tagsLoading ? (
            <ActivityIndicator size="small" className="text-primary" />
          ) : tags.length > 0 ? (
            <>
              <View className="mb-2 flex-row items-center gap-1">
                <Tag size={16} color={colors.mutedForeground} />
                <Text className="text-sm text-muted-foreground">{t('title.tags')}</Text>
              </View>
              <View className="flex-row flex-wrap gap-1.5">
                {visibleTags.map((item) => (
                  <Pressable
                    key={item.tag}
                    onPress={() => handleTagClick(item.tag)}
                    accessibilityRole="button"
                    className={chip + " min-h-10 justify-center px-3 py-1"}
                    {...e2e(`search-tag-${item.tag}`)}
                  >
                    <Text className="text-sm font-medium text-foreground">#{item.tag}</Text>
                  </Pressable>
                ))}
              </View>
              {tags.length > INITIAL_TAG_COUNT && (
                <Button
                  variant="ghost"
                  size="sm"
                  onPress={() => setTagsExpanded(!tagsExpanded)}
                  className="mt-2"
                >
                  <Text className={buttonTextClass('ghost') + ' text-xs'}>
                    {tagsExpanded ? t('action.show_less') : t('action.show_more')}
                  </Text>
                </Button>
              )}
            </>
          ) : null}
        </ScrollView>
      )}

      {/* Loading */}
      {loading && <ActivityIndicator size="large" accessibilityLabel={t('msg.loading')} className="mt-8 text-primary" />}

      {/* Error */}
      {error && (
        <View className="mx-4 mt-4 flex-row items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3">
          <AlertCircle size={16} color={colors.destructive} />
          <Text accessibilityRole="alert" className="shrink text-sm text-destructive">{error}</Text>
        </View>
      )}

      {/* No results */}
      {hasSearched && !hasResults && !loading && !error && (
        <View className="mt-12 items-center gap-4 px-8">
          <Film size={48} color={colors.mutedForeground} />
          <Text className="text-center text-base text-muted-foreground">{t('msg.no_videos_found')}</Text>
        </View>
      )}

      {/* Results */}
      {hasResults && (
        <>
          <Text accessibilityLiveRegion="polite" className="px-4 pt-4 text-sm font-medium text-muted-foreground">
            {t('msg.result_count', { count: results.videos.length })} {t('msg.for_term', { term: results.term })}
          </Text>
          <VideoGrid videos={results.videos} queueType="search" />
        </>
      )}
    </PageContainer>
  );
}
