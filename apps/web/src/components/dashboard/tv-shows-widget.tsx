'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Tv } from 'lucide-react';
import type { TVShow } from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { dashboardCaption } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { PYTHON_API_URL } from '@/lib/api-url';
import { youtubeThumbnail } from '@/lib/video-service';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSkeleton } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';

interface ShowWithMeta extends TVShow {
  year?: number;
  avg_views?: number;
  description?: string;
  poster?: string;
  youtube_id?: string | null;
}

interface ShowState {
  l2: string;
  status: 'loading' | 'ready' | 'error';
  items: ShowWithMeta[];
}

/**
 * TV Shows — a captioned 16:9 strip in the directory's default order.
 * Shows with no usable poster/YouTube thumbnail are hidden from the widget.
 */
export function TvShowsWidget({ refreshToken = 0 }: DashboardWidgetProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const l2Code = baseCode(l2.code);
  const [state, setState] = useState<ShowState | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [failedIds, setFailedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    setFailedIds(new Set());
  }, [l2Code]);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    setState((prev) =>
      prev?.l2 === l2Code && prev.status === 'ready'
        ? prev
        : { l2: l2Code, status: 'loading', items: [] },
    );

    fetch(`${PYTHON_API_URL}/tv-shows?l2=${encodeURIComponent(l2Code)}&limit=200`, {
      signal: controller.signal,
    })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: ShowWithMeta[] | { shows?: ShowWithMeta[] }) => {
        if (cancelled) return;
        const list = Array.isArray(data) ? data : (data?.shows ?? []);
        // Match the TV Shows page's default ordering (most viewed first).
        const sorted = [...list]
          .filter((show) => !!show.poster || !!show.youtube_id)
          .sort((a, b) => (b.avg_views ?? 0) - (a.avg_views ?? 0));
        setState({ l2: l2Code, status: 'ready', items: sorted.slice(0, 40) });
      })
      .catch((err) => {
        if (cancelled || (err as { name?: string })?.name === 'AbortError') return;
        setState((prev) =>
          prev?.l2 === l2Code ? { ...prev, status: 'error' } : { l2: l2Code, status: 'error', items: [] },
        );
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [l2Code, refreshToken, retryKey]);

  const current = state?.l2 === l2Code ? state : null;
  const visibleItems = (current?.items ?? []).filter((show) => !failedIds.has(show.id));
  const directoryHref = `/${l1.code}/${l2.code}/tv-shows`;

  return (
    <DashboardWidgetShell
      id="tv-shows"
      title={t('title.tv_shows')}
      titleHref={directoryHref}
      icon={Tv}
      bodyClassName="px-1.5 pb-1.5"
    >
      {!current || current.status === 'loading' ? (
        <WidgetSkeleton variant="strip" />
      ) : current.status === 'error' ? (
        <WidgetErrorState onRetry={() => setRetryKey((key) => key + 1)} />
      ) : visibleItems.length === 0 ? (
        <WidgetMessage
          compact
          icon={Tv}
          message={t('msg.no_shows_found')}
          action={{ label: t('action.browse_tv_shows'), href: directoryHref }}
        />
      ) : (
        <WidgetCarousel
          items={visibleItems}
          stateKey={`tv-shows:${l2Code}`}
          ariaLabel={t('title.tv_shows')}
          itemsPerPage={2}
          renderPage={(pageItems) => (
            <div className="grid h-full min-h-0 grid-cols-2 items-center gap-2 p-1">
              {pageItems.map((show) => (
                <ShowTile
                  key={show.id}
                  show={show}
                  onFail={(id) => setFailedIds((previous) => new Set(previous).add(id))}
                  href={`/${l1.code}/${l2.code}/tv-shows/${show.id}`}
                />
              ))}
            </div>
          )}
        />
      )}
    </DashboardWidgetShell>
  );
}

function ShowTile({
  show,
  href,
  onFail,
}: {
  show: ShowWithMeta;
  href: string;
  onFail: (id: string) => void;
}) {
  const { l2 } = useLanguage();
  const code = baseCode(l2.code);
  const [count, setCount] = useState<number>();
  const t = useT();
  useEffect(() => {
    const controller = new AbortController();
    setCount(undefined);
    void fetch(`${PYTHON_API_URL}/videos/count?type=tv_show&l2=${encodeURIComponent(code)}&id=${encodeURIComponent(show.id)}`, { signal: controller.signal })
      .then(res => res.ok ? res.text() : '')
      .then(value => {
        if (!controller.signal.aborted && /^\d+$/.test(value)) setCount(Number(value));
      })
      .catch(() => { /* The title remains useful without a count. */ });
    return () => controller.abort();
  }, [code, show.id]);
  const poster = show.poster ?? null;
  const fallback = show.youtube_id ? youtubeThumbnail(show.youtube_id, 'hqdefault') : null;
  const primary = poster ?? fallback;
  const [src, setSrc] = useState<string | null>(primary);

  useEffect(() => {
    setSrc(primary);
  }, [primary]);

  return (
    <Link
      href={href}
      aria-label={show.title}
      title={show.title}
      className="group/tile flex min-w-0 flex-col gap-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg bg-muted">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          loading="lazy"
          onError={() => {
            if (fallback && src !== fallback) setSrc(fallback);
            else onFail(show.id);
          }}
          className="h-full w-full object-cover transition-transform duration-300 group-hover/tile:scale-105"
        />
      ) : (
        <Tv aria-hidden="true" className="h-8 w-8 text-muted-foreground/50" />
      )}
        {!!count && <span className="absolute bottom-1 end-1 rounded bg-card/95 px-1 text-[11px] font-semibold" title={t('title.episodes')}>{count}</span>}
      </span>
      <bdi className={`truncate font-medium ${dashboardCaption(show.title)}`}>{show.title}</bdi>
    </Link>
  );
}
