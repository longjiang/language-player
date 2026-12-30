'use client';

import { PageLoading, PageError } from '@/components/ui/page-state';
import { PageHeading } from '@/components/ui/page-heading';
import { VideoGridSkeleton } from '@/components/video/video-grid-skeleton';
import { feedback, chip, focusRing, panel } from '@/components/ui/presentation';
import { SearchField } from '@/components/ui/search-field';

import { useState, useCallback, useEffect, useEffectEvent, useRef, type FormEvent } from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams, useRouter } from 'next/navigation';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { useVideos } from '@langplayer/api-client';
import { apiClient } from '@langplayer/api-client';
import type { YouTubeVideo } from '@langplayer/shared';
import { formatTagSearchQuery, isTagSearchQuery, parseTagSearchQuery } from '@langplayer/shared';
import { languageName, baseCode } from '@/lib/language-data';
import { dropUnavailableVideos } from '@/lib/video-availability';
import { Search, Loader2, Film, Tag, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';

// Lazy-load VideoGrid — only needed after search results come back.
// This shaves ~170 lines of VideoCard + its sub-imports off the initial bundle.
const VideoGrid = dynamic(
  () => import('@/components/video/video-grid').then((mod) => ({ default: mod.VideoGrid })),
  { ssr: false, loading: () => <VideoGridSkeleton /> },
);

interface VideoTag {
  tag: string;
  video_count: number;
}

const YOUTUBE_URL_RE = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/;

export default function SearchPage() {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const router = useRouter();
  const searchParams = useSearchParams();
  const videosApi = useVideos();

  const [query, setQuery] = useState('');
  // The input is an editable draft. The visible results keep their submitted term.
  const [results, setResults] = useState<{ term: string; videos: YouTubeVideo[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tags, setTags] = useState<VideoTag[]>([]);
  const [tagsLoading, setTagsLoading] = useState(true);
  const [tagsExpanded, setTagsExpanded] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const loadingRef = useRef(false);
  const requestId = useRef(0);
  const handledQuery = useRef<string | null>(null);
  const urlQuery = searchParams.get('q')?.trim() ?? '';

  const INITIAL_TAG_COUNT = 15;
  const visibleTags = tagsExpanded ? tags : tags.slice(0, INITIAL_TAG_COUNT);

  // Fetch popular tags on mount
  useEffect(() => {
    let cancelled = false;
    setTagsLoading(true);
    apiClient.get<VideoTag[]>('/video-tags', {
      params: { l2: baseCode(l2.code), limit: 50, min_count: 2 },
    }).then((data) => {
      if (!cancelled) { setTags(data); setTagsLoading(false); }
    }).catch(() => {
      if (!cancelled) setTagsLoading(false);
    });
    return () => { cancelled = true; };
  }, [l2.code]);

  const extractYouTubeID = useCallback((url: string): string | null => {
    const match = url.match(YOUTUBE_URL_RE);
    return (match && match[2]?.length === 11) ? match[2] : null;
  }, []);

  const doSearch = useCallback(async (term: string, fromUrl = false) => {
    const trimmed = term.trim();
    if (!trimmed || (!fromUrl && loadingRef.current)) return;

    // `#news` means "search videos tagged news" (not a title search):
    // the user-facing query keeps the `#`, the API gets the bare tag.
    const byTag = isTagSearchQuery(trimmed);
    const searchTerm = parseTagSearchQuery(trimmed);
    if (!searchTerm) return;

    // If it's a YouTube URL, navigate directly to the watch page. A `#` query
    // is always a tag search, even if the tag text happens to look like a URL.
    if (!byTag) {
      const youtubeId = extractYouTubeID(searchTerm);
      if (youtubeId) {
        router.push(`/${l1.code}/${l2.code}/watch/${youtubeId}`);
        return;
      }
    }

    const id = ++requestId.current;
    loadingRef.current = true;
    setLoading(true);
    setError(null);
    setResults(null);

    // An explicit search owns the next URL update. Its echo must not fetch again.
    handledQuery.current = trimmed;
    if (!fromUrl && searchParams.get('q') !== trimmed) {
      const params = new URLSearchParams(searchParams.toString());
      params.set('q', trimmed);
      router.replace(`/${l1.code}/${l2.code}/search?${params.toString()}`, { scroll: false });
    }

    try {
      const data = await videosApi.searchByTitle({
        ...(byTag ? { tag: searchTerm } : { q: searchTerm }),
        l2: baseCode(l2.code),
        limit: 50,
      });
      // SPEC-138: hide results whose YouTube cover no longer exists.
      if (id !== requestId.current) return;
      const available = await dropUnavailableVideos(data);
      if (id === requestId.current) setResults({ term: trimmed, videos: available });
    } catch (err: any) {
      if (id === requestId.current) setError(err?.message ?? t('error.something_went_wrong'));
    } finally {
      if (id === requestId.current) {
        loadingRef.current = false;
        setLoading(false);
      }
    }
  }, [videosApi, l2.code, l1.code, t, searchParams, router, extractYouTubeID]);

  // Read the latest API/router without re-running when their identities change.
  // Start immediately so effect replay cannot cancel a marked-but-pending timer.
  const followLink = useEffectEvent((term: string) => {
    if (handledQuery.current === term) return;
    handledQuery.current = term;
    setQuery(term);
    if (term) {
      void doSearch(term, true);
    } else {
      ++requestId.current;
      loadingRef.current = false;
      setLoading(false);
      setResults(null);
      setError(null);
    }
  });

  useEffect(() => {
    followLink(urlQuery);
  }, [urlQuery]);

  const handleSubmit = useCallback((e?: FormEvent) => {
    e?.preventDefault();
    doSearch(query.trim());
  }, [query, doSearch]);

  const handleInputChange = useCallback((value: string) => {
    setQuery(value);
    // Note: importing is button-driven, not auto — typing a YouTube URL only
    // flips the submit action to "Import"; the user confirms via Enter/tap so
    // the button (and its label) is actually visible.
  }, []);

  const handleTagClick = useCallback((tag: string) => {
    // A tag click is a *tag* search (`#news`), not a keyword/title search.
    const tagQuery = formatTagSearchQuery(tag);
    setQuery(tagQuery);
    doSearch(tagQuery);
  }, [doSearch]);

  const hasResults = results !== null && results.videos.length > 0;
  const hasSearched = loading || results !== null || error !== null;
  // When the field holds a YouTube URL, the submit action becomes "Import"
  // (navigate straight to the video) instead of a text search.
  const isImport = !isTagSearchQuery(query) && !!extractYouTubeID(query.trim());

  return (
    <div className={hasSearched ? 'lp-workspace mx-auto max-w-7xl px-4 py-6' : 'lp-workspace mx-auto max-w-3xl px-4 py-6 sm:py-12'}>
      {/* Header */}
      {hasSearched ? <h1 className="sr-only">{t('title.search')}</h1> : (
        <PageHeading icon={Search} description={t('msg.search_videos_desc', { l2: languageName(l2.code, l1.code) })}>
          {t('title.search')}
        </PageHeading>
      )}

      {/* Search bar */}
      <form role="search" onSubmit={handleSubmit} className={`mb-4 flex flex-wrap gap-2 p-2 sm:gap-3 sm:p-3 ${panel}`}>
        <SearchField
          onClear={() => handleInputChange('')}
          clearLabel={t('action.clear')}
          wrapperClassName="min-w-0 flex-1 basis-36"
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => handleInputChange(e.target.value)}
          placeholder={t('placeholder.search_all_content', { language: languageName(l2.code, l1.code) })}
          className="h-11 text-base"
          autoFocus
        />
        <Button type="submit" size="lg" className="shrink-0 px-3 sm:px-6" aria-busy={loading} disabled={loading || !query.trim()}>
          {loading ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" /> : isImport ? <Download className="h-4 w-4" /> : <Search className="h-4 w-4" />}
          {isImport ? t('action.import') : <span className="max-sm:sr-only">{t('action.search')}</span>}
        </Button>
      </form>

      {/* YouTube URL hint */}
      {!hasSearched && (
        <p className="px-1 text-sm text-muted-foreground">{t('msg.paste_youtube_url')}</p>
      )}

      {/* Tag cloud */}
      {!hasSearched && (
        <div className="mt-8">
          {tagsLoading ? (
            <div role="status" className="flex items-center gap-2">
              <Loader2 aria-hidden className="h-4 w-4 motion-safe:animate-spin text-muted-foreground" />
              <span className="sr-only">{t('msg.loading')}</span>
            </div>
          ) : tags.length > 0 ? (
            <>
              <div className="flex items-center gap-1.5 mb-3">
                <Tag className="h-4 w-4 text-muted-foreground" />
                <span className="text-base font-semibold">{t('title.tags')}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {visibleTags.map((item) => (
                  <button
                    key={item.tag}
                    onClick={() => handleTagClick(item.tag)}
                    className={`inline-flex max-w-full items-center gap-1 px-3.5 py-2 text-sm font-medium [overflow-wrap:anywhere] ${chip} ${feedback} ${focusRing}`}
                  >
                    #{item.tag}
                  </button>
                ))}
              </div>
              {tags.length > INITIAL_TAG_COUNT && (
                <button
                  onClick={() => setTagsExpanded(!tagsExpanded)}
                  className="mt-4 text-sm font-semibold text-highlight-foreground hover:underline focus-visible:outline-highlight-foreground"
                >
                  {tagsExpanded ? t('action.show_less') : t('action.show_more')}
                </button>
              )}
            </>
          ) : null}
        </div>
      )}

      {/* Loading */}
      {loading && <PageLoading />}

      {/* Error */}
      {error && <PageError>{error}</PageError>}

      {/* No results */}
      {results && !hasResults && (
        <div role="status" className="mt-12 rounded-2xl border-2 border-dashed border-border p-12 text-center">
          <Film className="mx-auto h-12 w-12 text-muted-foreground/50" />
          <p className="mt-4 text-muted-foreground">{t('msg.no_videos_found')}</p>
        </div>
      )}

      {/* Results */}
      {hasResults && (
        <div>
          <p role="status" className="mb-4 mt-6 text-sm text-muted-foreground [overflow-wrap:anywhere]">
            {t('msg.result_count', { count: results.videos.length })} {t('msg.for_term', { term: results.term })}
          </p>
          <VideoGrid videos={results.videos} />
        </div>
      )}
    </div>
  );
}
