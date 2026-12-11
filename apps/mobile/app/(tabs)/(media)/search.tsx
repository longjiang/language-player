import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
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
import { AlertCircle, Film, Tag } from 'lucide-react-native';
import { ICON_MUTED, ICON_DESTRUCTIVE } from '@/lib/theme-colors';
import type { YouTubeVideo } from '@langplayer/shared';
import { PageContainer } from '@/components/layout/PageContainer';
import { OfflineFeatureNotice } from '@/components/OfflineFeatureNotice';

interface VideoTag {
  tag: string;
  video_count: number;
}

const YOUTUBE_URL_RE = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;

export default function SearchScreen() {
  const { l1Lang, l2Lang } = useLanguage();
  const t = useT();
  const videosApi = useVideos();
  const { q: qParam } = useLocalSearchParams<{ q?: string }>();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<YouTubeVideo[] | null>(null);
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

    setLoading(true);
    setError(null);
    setResults(null);
    setHasSearched(true);

    try {
      const res = byTag
        ? await videosApi.searchByTitle({ tag: searchTerm, l2: baseCode(l2Lang.code), limit: 50 })
        : await videosApi.searchByTitle({ q: searchTerm, l2: baseCode(l2Lang.code), limit: 50 });
      // SPEC-138: hide results whose YouTube cover no longer exists.
      setResults(await dropUnavailableVideos(Array.isArray(res) ? res : []));
    } catch (err: any) {
      setError(localizedError(t, err, 'error.something_went_wrong'));
    } finally {
      setLoading(false);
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
  const hasResults = results && results.length > 0;
  // When the field holds a YouTube URL, the submit action becomes "Import"
  // (navigate straight to the video) instead of a text search.
  const isImport = !isTagSearchQuery(query) && !!extractYouTubeID(query.trim());

  return (
    <PageContainer maxWidth={hasResults ? '7xl' : '2xl'}>
      <View className="px-4 py-5">
        <Text className="text-3xl font-bold text-foreground">{t('title.search')}</Text>
      </View>
      <OfflineFeatureNotice />

      {/* Search bar */}
      <View className="flex-row items-center gap-2 border-b border-border px-4 pb-2">
        <View className="flex-1">
          <SearchBar
            value={query}
            onChangeText={setQuery}
            onSubmit={() => doSearch(query)}
            placeholder={t('placeholder.search_dots')}
            inputProps={{ autoFocus: true, ...e2e('search-input') }}
          />
        </View>
        <Button
          onPress={() => doSearch(query)}
          disabled={loading || !query.trim()}
          {...e2e('search-button')}
        >
          <Text className={buttonTextClass('default')}>{isImport ? t('action.import') : t('action.search')}</Text>
        </Button>
      </View>

      {/* YouTube URL hint */}
      {!hasSearched && !hasResults && (
        <Text className="mt-4 px-4 text-sm text-muted-foreground">{t('msg.paste_youtube_url')}</Text>
      )}

      {/* Tag cloud */}
      {!hasSearched && !hasResults && (
        <View className="mt-4 px-4">
          {tagsLoading ? (
            <ActivityIndicator size="small" className="text-primary" />
          ) : tags.length > 0 ? (
            <>
              <View className="mb-2 flex-row items-center gap-1">
                <Tag size={16} color={ICON_MUTED} className="text-muted-foreground" />
                <Text className="text-sm text-muted-foreground">{t('title.tags')}</Text>
              </View>
              <View className="flex-row flex-wrap gap-1.5">
                {visibleTags.map((item) => (
                  <Pressable
                    key={item.tag}
                    onPress={() => handleTagClick(item.tag)}
                    className="rounded-full border border-border bg-muted/50 px-3 py-1 active:bg-primary/10"
                    {...e2e(`search-tag-${item.tag}`)}
                  >
                    <Text className="text-xs text-muted-foreground">#{item.tag}</Text>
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
        </View>
      )}

      {/* Loading */}
      {loading && <ActivityIndicator size="large" className="text-primary mt-8" />}

      {/* Error */}
      {error && (
        <View className="mx-4 mt-4 flex-row items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3">
          <AlertCircle size={16} color={ICON_DESTRUCTIVE} className="text-destructive" />
          <Text className="text-sm text-destructive">{error}</Text>
        </View>
      )}

      {/* No results */}
      {hasSearched && !hasResults && !loading && !error && (
        <View className="mt-12 items-center px-8">
          <Film size={48} color={ICON_MUTED} className="mb-4 text-muted-foreground/40" />
          <Text className="text-center text-base text-muted-foreground">{t('msg.no_videos_found')}</Text>
        </View>
      )}

      {/* Results */}
      {hasResults && (
        <>
          <Text className="mb-2 px-4 pt-2 text-sm text-muted-foreground">
            {t('msg.result_count', { count: results!.length })} {t('msg.for_term', { term: query })}
          </Text>
          <VideoGrid videos={results!} queueType="search" />
        </>
      )}
    </PageContainer>
  );
}
