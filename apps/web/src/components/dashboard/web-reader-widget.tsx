'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Globe, Search } from 'lucide-react';
import { visitedSitesKey } from '@langplayer/shared';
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
import { WidgetMessage, WidgetSkeleton } from './widget-state';

/**
 * Web Reader — the latest visited page for this L2 plus up to two recent
 * searches. Both lists stay device-local (SPEC-145); side arrows page through
 * older visited pages while the chips stay fixed.
 */
export function WebReaderWidget({ refreshToken = 0 }: { refreshToken?: number; profileLevel?: number }) {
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
      bodyClassName="min-h-0"
    >
      {!current ? (
        <WidgetSkeleton variant="lines" />
      ) : sites.length === 0 && searches.length === 0 ? (
        <WidgetMessage
          icon={Globe}
          message={t('msg.no_visited_sites')}
          action={{ label: t('action.enter_url_or_search'), href: inputHref }}
        />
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
          renderPage={(pageItems, pageIndex) => (
            <WebReaderBody
              sites={pageItems}
              searches={searches}
              readerHref={readerHref}
              inputHref={inputHref}
              pageIndex={pageIndex}
            />
          )}
        />
      )}
    </DashboardWidgetShell>
  );
}

function WebReaderBody({
  sites,
  searches,
  readerHref,
  inputHref,
  pageIndex = 0,
}: {
  sites: readonly WebReaderVisitedSite[];
  searches: string[];
  readerHref: string;
  inputHref: string;
  pageIndex?: number;
}) {
  const t = useT();
  const site = sites[pageIndex];
  return (
    <div className="flex h-full min-h-0 gap-2 px-2 pb-2 pt-0.5">
      <div className={`flex min-h-0 ${searches.length > 0 ? 'w-3/5' : 'w-full'} flex-col justify-center`}>
        {site ? (
          <VisitedSiteTile site={site} readerHref={readerHref} />
        ) : (
          <Link
            href={inputHref}
            className="flex min-h-11 items-center gap-2 rounded-lg border border-dashed border-border px-2 text-xs text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Search aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span className="line-clamp-2">{t('action.enter_url_or_search')}</span>
          </Link>
        )}
      </div>
      {searches.length > 0 && (
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5">
          {searches.map((query) => (
            <Link
              key={query}
              href={`${readerHref}?q=${encodeURIComponent(query)}`}
              title={query}
              className="flex min-h-8 min-w-0 items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
      className="group/site flex min-h-11 min-w-0 items-center gap-2 rounded-lg border border-border bg-muted/30 px-2 py-1.5 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
      <span className="line-clamp-2 min-w-0 flex-1 text-xs font-medium leading-snug text-foreground">
        {site.title}
      </span>
    </Link>
  );
}
