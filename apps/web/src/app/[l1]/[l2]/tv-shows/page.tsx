'use client';

import { interactivePanel, focusRing } from '@/components/ui/presentation';
import { coverImage } from '@/components/ui/media-preview';
import { videoGrid } from '@/components/video/video-grid-skeleton';

import { PageHeading } from '@/components/ui/page-heading';

import { PageLoading, PageError } from '@/components/ui/page-state';

import { SearchField } from '@/components/ui/search-field';

import { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { languageName, baseCode } from '@/lib/language-data';
import { PYTHON_API_URL } from '@/lib/api-url';
import type { TVShow } from '@langplayer/shared';
import { Tv, Clapperboard, Globe } from 'lucide-react';
import { youtubeThumbnail } from '@/lib/video-service';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

interface ShowWithMeta extends TVShow {
  year?: number;
  avg_views?: number;
  description?: string;
  poster?: string;
  youtube_id?: string | null;
}

type SortKey = 'views' | 'title';

export default function TVShowsPage() {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const [shows, setShows] = useState<ShowWithMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('views');
  const [localeFilter, setLocaleFilter] = useState('all');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch(`${PYTHON_API_URL}/tv-shows?l2=${baseCode(l2.code)}&limit=200`)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(data => {
        if (!cancelled) {
          setShows(Array.isArray(data) ? data : []);
          setLoading(false);
        }
      })
      .catch(err => {
        if (!cancelled) {
          setError(err?.message ?? t('error.loading_failed'));
          setLoading(false);
        }
      });

    return () => { cancelled = true; };
  }, [l2.code, t]);

  // Unique locales for filter
  const locales = useMemo(() => {
    const set = new Set<string>();
    shows.forEach(s => { if (s.locale) set.add(s.locale); });
    return ['all', ...Array.from(set).sort()];
  }, [shows]);

  // Filter + sort
  const filtered = useMemo(() => {
    let result = [...shows];

    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter(s => s.title.toLowerCase().includes(q));
    }

    if (localeFilter !== 'all') {
      result = result.filter(s => s.locale === localeFilter);
    }

    result.sort((a, b) => {
      switch (sortKey) {
        case 'title': return a.title.localeCompare(b.title);
        case 'views':
        default: return (b.avg_views ?? 0) - (a.avg_views ?? 0);
      }
    });

    return result;
  }, [shows, search, sortKey, localeFilter]);

  return (
    <div className="lp-workspace mx-auto max-w-7xl px-4 py-5 sm:py-8">
      <PageHeading icon={Clapperboard} description={t('msg.tv_shows_desc', { l2: languageName(l2.code, l1.code) })}>
        {t('title.tv_shows')}
      </PageHeading>

      {/* Toolbar: search + sort + locale filter */}
      <div className="mb-6 flex flex-wrap gap-3">
        {/* Search */}
        <SearchField
          onClear={() => setSearch('')}
          clearLabel={t('action.clear')}
          wrapperClassName="min-w-[200px] flex-1 max-md:min-w-full"
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder={t('placeholder.search')}
          className="h-10"
        />

        {/* Sort + Locale filter — max-md: their own full-width row; md+: inline with search */}
        <div className="flex min-w-0 gap-2 sm:gap-3 max-md:w-full">
          {/* Sort */}
          <Select dir={l1.direction} value={sortKey} onValueChange={(v) => setSortKey(v as SortKey)}>
            <SelectTrigger aria-label={t('title.sort_by')} className="h-10 flex-1 px-2 md:w-[180px] md:flex-none md:px-3">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="views">{t('sort.by_views')}</SelectItem>
              <SelectItem value="title">{t('sort.by_title')}</SelectItem>
            </SelectContent>
          </Select>

          {/* Locale filter */}
          {locales.length > 2 && (
            <Select dir={l1.direction} value={localeFilter} onValueChange={setLocaleFilter}>
              <SelectTrigger aria-label={t('label.locale')} className="h-10 flex-1 px-2 md:w-[180px] md:flex-none md:px-3">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {locales.map(loc => (
                  <SelectItem key={loc} value={loc}>
                    {loc === 'all' ? t('title.filter_by_locale') : loc.toUpperCase()}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      {/* Loading */}
      {loading && <PageLoading />}

      {/* Error */}
      {error && <PageError>{error}</PageError>}

      {/* Empty */}
      {!loading && !error && filtered.length === 0 && (
        <div className="rounded-2xl border-2 border-dashed border-border p-12 text-center">
          <Tv className="mx-auto h-12 w-12 text-muted-foreground/50" />
          <p className="mt-4 text-muted-foreground">{t('msg.no_shows_found')}</p>
        </div>
      )}

      {/* Grid */}
      {!loading && filtered.length > 0 && (
        <div className={videoGrid}>
          {filtered.map(show => (
            <ShowCard key={show.id} show={show} l1Code={l1.code} l2Code={l2.code} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Individual show card — poster (or YouTube thumbnail fallback) + title + year + views. */
function ShowCard({ show, l1Code, l2Code }: { show: ShowWithMeta; l1Code: string; l2Code: string }) {
  const t = useT();
  const [failedCover, setFailedCover] = useState<string>();
  const coverUrl = show.poster
    ?? (show.youtube_id ? youtubeThumbnail(show.youtube_id, 'hqdefault') : null);

  return (
    <Link
      href={`/${l1Code}/${l2Code}/tv-shows/${show.id}`}
      className={`group/tile flex min-w-0 flex-col overflow-hidden ${interactivePanel} ${focusRing}`}
    >
      {/* Poster / YouTube thumbnail */}
      <div className="relative aspect-video overflow-hidden bg-muted">
        {coverUrl && coverUrl !== failedCover ? (
          <img
            src={coverUrl}
            alt=""
            onError={() => setFailedCover(coverUrl)}
            className={coverImage}
            loading="lazy"
          />
        ) : (
          <div className="flex h-full items-center justify-center">
            <Tv className="h-12 w-12 text-muted-foreground/30" />
          </div>
        )}
        {/* Views badge */}
        {show.avg_views != null && show.avg_views > 0 && (
          <span className="absolute bottom-2.5 end-2.5 rounded-md bg-surface-dark/90 px-2 py-0.5 text-xs font-semibold tabular-nums text-primary-foreground">
            {t('label.views_count', { count: show.avg_views.toLocaleString(l1Code) })}
          </span>
        )}
      </div>

      {/* Info */}
      <div className="flex flex-1 flex-col gap-2 p-4">
        <h2 lang={l2Code} dir="auto" className="line-clamp-2 font-semibold leading-snug [overflow-wrap:anywhere] group-hover/tile:text-highlight-foreground motion-safe:transition-colors">{show.title}</h2>
        <div className="mt-auto flex items-center gap-2 text-xs text-muted-foreground">
          {show.year && <span>{show.year}</span>}
          {show.locale && (
            <span className="flex items-center gap-0.5">
              <Globe className="h-3 w-3" />
              {show.locale.toUpperCase()}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
