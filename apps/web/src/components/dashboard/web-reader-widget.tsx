'use client';

import { SearchField } from '@/components/ui/search-field';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Globe, Search } from 'lucide-react';
import { visitedSitesKey } from '@langplayer/shared';
import { readerInput } from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import {
  faviconUrlFor,
  readWebReaderWidgetData,
  recentSearchesKey,
  type WebReaderVisitedSite,
  type WebReaderWidgetData,
} from '@/lib/web-reader-widget-data';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetSkeleton } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';

/**
 * Web Reader — the latest visited page for this L2 plus up to two recent
 * searches. Both lists stay device-local (SPEC-145); side arrows page through
 * older visited pages while the chips stay fixed.
 */
export function WebReaderWidget({ refreshToken = 0 }: DashboardWidgetProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const l2Code = baseCode(l2.code);
  const [data, setData] = useState<{ l2: string; value: WebReaderWidgetData } | null>(null);

  useEffect(() => {
    const load = () => {
      setData({ l2: l2Code, value: readWebReaderWidgetData(l2Code) });
    };
    load();
    const onStorage = (event: StorageEvent) => {
      if (!event.key) return;
      if (
        event.key === visitedSitesKey(l2Code) ||
        event.key === recentSearchesKey(l2Code) ||
        event.key.startsWith('lp:web-reader:visited-sites:') ||
        event.key.startsWith('lp:web-reader:recent-searches:')
      ) {
        load();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [l2Code, refreshToken]);

  const current = data?.l2 === l2Code ? data.value : null;
  const readerHref = `/${l1.code}/${l2.code}/web-reader`;
  const inputHref = `${readerHref}?focus=1`;
  const sites = current?.sites ?? [];
  const searches = (current?.recentSearches ?? []).slice(0, 2);

  return (
    <DashboardWidgetShell
      id="web-reader"
      title={t('title.web_reader')}
      titleHref={readerHref}
      icon={Globe}
      bodyClassName="min-h-0 gap-1.5 pb-1.5"
    >
      {!!current && sites.length > 0 && <WebReaderSearchForm compact paged={sites.length > 1} />}
      {!current ? (
        <WidgetSkeleton variant="lines" />
      ) : sites.length === 0 && searches.length === 0 ? (
        <WebReaderSearchForm />
      ) : sites.length === 0 ? (
        <WebReaderBody
          sites={[]}
          searches={searches}
          readerHref={readerHref}
          inputHref={inputHref}
        />
      ) : (
        <WidgetCarousel
          items={sites}
          stateKey={`web-reader:${l2Code}`}
          ariaLabel={t('title.web_reader')}
          itemsPerPage={1}
          renderPage={(pageItems) => (
            <WebReaderBody
              sites={pageItems}
              paged={sites.length > 1}
              searches={searches}
              readerHref={readerHref}
              inputHref={inputHref}
            />
          )}
        />
      )}
    </DashboardWidgetShell>
  );
}

/** The empty widget is just the familiar URL/search field (SPEC-146 follow-up). */
function WebReaderSearchForm({ compact = false, paged = false }: { compact?: boolean; paged?: boolean } = {}) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const router = useRouter();
  const [value, setValue] = useState('');
  const readerHref = `/${l1.code}/${l2.code}/web-reader`;
  const placeholder = t('placeholder.paste_url', {
    l2: t(`lang.${l2.code}`),
  });
  // Suggestions are shown in the interface language (L1), matching the
  // placeholder and the rest of the dashboard; the same text is the query.
  const suggestions = [
    t('title.news'),
    t('dashboard.suggestion_weather'),
    t('dashboard.suggestion_food'),
    t('dashboard.suggestion_travel'),
  ];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = readerInput(value);
    if (parsed.kind === 'empty') return;
    if (parsed.kind === 'url') {
      router.push(`${readerHref}?url=${encodeURIComponent(parsed.url)}`);
      return;
    }
    if (parsed.kind === 'query') {
      router.push(`${readerHref}?q=${encodeURIComponent(parsed.query)}`);
      return;
    }
    router.push(`${readerHref}?focus=1`);
  }

  return (
    <form
      onSubmit={submit}
      className={compact ? `shrink-0 ${paged ? 'px-7' : 'px-3'}` : 'flex h-full min-h-0 flex-1 flex-col justify-center gap-1.5 px-3'}
      role="search"
    >
      <SearchField
        onClear={() => setValue('')}
        clearLabel={t('action.clear')}
        wrapperClassName="w-full"
        type="text"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        aria-label={t('action.enter_url_or_search')}
        placeholder={placeholder}
        autoComplete="off"
        className={`${compact ? 'h-7' : 'h-8'} w-full rounded-lg border border-border bg-background text-xs outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-1 focus:ring-primary`}
      />
      {!compact && (<div
        className="flex min-w-0 flex-wrap items-center gap-1.5 overflow-hidden"
        aria-label={t('label.suggested')}
      >
        {suggestions.map((query) => (
          <Link
            key={query}
            href={`${readerHref}?q=${encodeURIComponent(query)}`}
            title={query}
            className="flex min-h-5 min-w-0 max-w-full items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground motion-safe:transition-colors motion-safe:ease-out hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight-foreground"
          >
            <Search aria-hidden="true" className="h-2.5 w-2.5 shrink-0" />
            <span className="truncate">{query}</span>
          </Link>
        ))}
      </div>)}
    </form>
  );
}

function WebReaderBody({
  paged = false,
  sites,
  searches,
  readerHref,
  inputHref,
}: {
  paged?: boolean;
  sites: readonly WebReaderVisitedSite[];
  searches: string[];
  readerHref: string;
  inputHref: string;
}) {
  const t = useT();
  const site = sites[0];
  return (
    <div className={`flex h-full min-h-0 flex-col justify-start gap-1.5 ${paged ? 'px-7' : 'px-3'}`}>
      <div className="flex shrink-0 items-center">
        {site ? (
          <VisitedSiteTile site={site} readerHref={readerHref} />
        ) : (
          <Link
            href={inputHref}
            className="flex min-h-11 w-full items-center gap-2 rounded-lg border border-dashed border-border px-2 text-xs text-muted-foreground motion-safe:transition-colors motion-safe:ease-out hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight-foreground"
          >
            <Search aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span className="line-clamp-2">{t('action.enter_url_or_search')}</span>
          </Link>
        )}
      </div>
      {searches.length > 0 && (
        <div className="flex min-w-0 shrink-0 items-center gap-1.5 overflow-hidden">
          {searches.map((query) => (
            <Link
              key={query}
              href={`${readerHref}?q=${encodeURIComponent(query)}`}
              title={query}
              className="flex min-h-5 min-w-0 max-w-full items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground motion-safe:transition-colors motion-safe:ease-out hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight-foreground"
            >
              <Search aria-hidden="true" className="h-3 w-3 shrink-0" />
              <span className="truncate">{query}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function VisitedSiteTile({
  site,
  readerHref,
}: {
  site: WebReaderVisitedSite;
  readerHref: string;
}) {
  const [iconFailed, setIconFailed] = useState(false);
  const icon = faviconUrlFor(site.url);
  return (
    <Link
      href={`${readerHref}?url=${encodeURIComponent(site.url)}`}
      title={site.title}
      className="group/site flex h-8 w-full min-w-0 items-center overflow-hidden gap-2 rounded-lg border border-border bg-muted/30 px-2 py-0.5 motion-safe:transition-colors motion-safe:ease-out hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight-foreground"
    >
      {icon && !iconFailed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={icon}
          alt=""
          loading="lazy"
          onError={() => setIconFailed(true)}
          className="h-4 w-4 shrink-0 rounded-sm object-contain"
        />
      ) : (
        <Globe aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
      )}
      <span className="line-clamp-2 min-w-0 flex-1 text-xs font-medium leading-[14px] text-foreground">
        {site.title}
      </span>
    </Link>
  );
}
