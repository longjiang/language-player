'use client';

import { SearchField } from '@/components/ui/search-field';

import { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { languageName, baseCode } from '@/lib/language-data';
import { ChannelCard, type Channel } from '@/components/video/channel-card';
import { ContentFilterBar } from '@/components/video/content-filter-bar';
import { Loader2, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { filterChannels, type ContentFacets } from '@langplayer/shared';

/** Options ordered by how many channels carry each value, most first. */
function facetOptions<T extends number | string>(
  values: (T | null | undefined)[],
): T[] {
  const counts = new Map<T, number>();
  for (const value of values) {
    if (value == null) continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
    .map(([value]) => value);
}

export default function ChannelsPage() {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  // SPEC-140: the directory is returned whole, so its filters are page-local
  // (like the TV-shows locale filter) rather than a persisted preference.
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<number | null>(null);
  const [locale, setLocale] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    fetch(`/api/channels?l2=${encodeURIComponent(baseCode(l2.code))}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        setChannels(data?.channels ?? []);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [l2.code]);

  // The menus are built from the channels' dominant category/locale, so a
  // filter can never be offered that matches no channel.
  const facets: ContentFacets = useMemo(
    () => ({
      categories: facetOptions(channels.map((channel) => channel.category)),
      locales: facetOptions(channels.map((channel) => channel.locale)),
    }),
    [channels],
  );

  const filtered = useMemo(
    () => filterChannels(channels, title, category, locale),
    [channels, title, category, locale],
  );

  // A filter whose value the new language's directory does not carry would
  // silently empty the page; reset when the language changes.
  useEffect(() => {
    setTitle('');
    setCategory(null);
    setLocale(null);
  }, [l2.code]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <div className="mb-6">
        <h1 className="text-3xl font-bold">
          {t('msg.channels_for_l2', { l2: languageName(l2.code, l1.code) })}
        </h1>
        <p className="mt-1 text-muted-foreground">{t('title.channels')}</p>
      </div>

      {/* Filters (SPEC-140) — same control as the explore page, above the list */}
      {!loading && !error && channels.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <SearchField
            onClear={() => setTitle('')}
            clearLabel={t('action.clear')}
            wrapperClassName="flex-1"
            type="search"
            className="h-9 rounded-md border border-border bg-background px-3 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={t('placeholder.filter_by_title')}
            placeholder={t('placeholder.filter_by_title')}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <ContentFilterBar
            category={category}
            locale={locale}
            facets={facets}
            onCategoryChange={setCategory}
            onLocaleChange={setLocale}
          />
        </div>
      )}

      {loading && (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      )}

      {error && (
        <div className="flex flex-col items-center gap-4 rounded-2xl border-2 border-dashed border-destructive/30 p-12 text-center">
          <AlertCircle className="h-10 w-10 text-destructive" />
          <p className="text-muted-foreground">{t('error.failed_to_load')}</p>
          <Button variant="outline" onClick={() => window.location.reload()}>
            {t('action.try_again')}
          </Button>
        </div>
      )}

      {!loading && !error && filtered.length === 0 && (
        <div className="rounded-2xl border-2 border-dashed border-border p-12 text-center">
          <p className="text-muted-foreground">{t(channels.length ? 'msg.no_results' : 'msg.no_channels_found')}</p>
        </div>
      )}

      {!loading && !error && filtered.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((channel) => (
            <ChannelCard key={channel.channel_id} channel={channel} />
          ))}
        </div>
      )}
    </div>
  );
}
