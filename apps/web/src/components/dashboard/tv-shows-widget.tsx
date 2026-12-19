'use client';

import { useCallback, useEffect, useState } from 'react';
import { Tv } from 'lucide-react';
import type { TVShow } from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { dashboardCaption } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { PYTHON_API_URL } from '@/lib/api-url';
import { youtubeThumbnail } from '@/lib/video-service';
import {
  DashboardOfflineEmpty, DashboardPreviewImage, DashboardRemoteLink, DashboardSavedPreview,
  useDashboardRemoteFeed,
} from './offline-preview';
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

/**
 * TV Shows — a captioned 16:9 strip in the directory's default order.
 * Shows with no usable poster/YouTube thumbnail are hidden from the widget.
 */
export function TvShowsWidget({ refreshToken = 0 }: DashboardWidgetProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const l2Code = baseCode(l2.code);
  const [failedIds, setFailedIds] = useState<Set<string>>(new Set());
  useEffect(() => { setFailedIds(new Set()); }, [l1.code, l2.code]);
  const load = useCallback(async (signal: AbortSignal): Promise<ShowWithMeta[]> => {
    const res = await fetch(`${PYTHON_API_URL}/tv-shows?l2=${encodeURIComponent(l2Code)}&limit=200`, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as ShowWithMeta[] | { shows?: ShowWithMeta[] };
    const list = Array.isArray(data) ? data : (data?.shows ?? []);
    return list.filter(show => !!show.poster || !!show.youtube_id)
      .sort((a, b) => (b.avg_views ?? 0) - (a.avg_views ?? 0))
      .slice(0, 40).map(show => ({
        id: show.id, title: show.title, locale: show.locale, poster: show.poster, youtube_id: show.youtube_id,
      }));
  }, [l2Code]);
  const preview = useDashboardRemoteFeed({
    widget: 'tv-shows', feed: JSON.stringify([l1.code, l2.code]), load, limit: 2, refreshToken,
    // Posters can be signed URLs. Keep only the stable identity and display text on disk.
    project: items => items.map(show => ({ id: show.id, title: show.title, locale: show.locale })),
  });
  const visibleItems = preview.savedCue ? preview.items : preview.items.filter(show => !failedIds.has(show.id));
  const directoryHref = `/${l1.code}/${l2.code}/tv-shows`;

  return (
    <DashboardWidgetShell
      id="tv-shows"
      title={t('title.tv_shows')}
      titleHref={preview.online ? directoryHref : undefined}
      icon={Tv}
      bodyClassName="px-1.5 pb-1.5"
    >
      {preview.loading ? (
        <WidgetSkeleton variant="strip" />
      ) : preview.offlineEmpty ? (
        <DashboardOfflineEmpty />
      ) : preview.error ? (
        <WidgetErrorState onRetry={preview.retry} />
      ) : visibleItems.length === 0 ? (
        <WidgetMessage
          compact
          icon={Tv}
          message={t('msg.no_shows_found')}
          action={preview.online ? { label: t('action.browse_tv_shows'), href: directoryHref } : undefined}
        />
      ) : (
        <WidgetCarousel
          items={visibleItems}
          stateKey={`tv-shows:${l2Code}`}
          ariaLabel={t('title.tv_shows')}
          itemsPerPage={2}
          renderPage={(pageItems, pageIndex) => (
            <div className="grid h-full min-h-0 grid-cols-2 items-center gap-2 p-1">
              {pageItems.map((show) => (
                <ShowTile
                  key={show.id}
                  show={show}
                  online={preview.online}
                  persist={pageIndex === 0}
                  preferSaved={preview.savedCue}
                  onFail={(id) => setFailedIds((previous) => new Set(previous).add(id))}
                  href={`/${l1.code}/${l2.code}/tv-shows/${show.id}`}
                />
              ))}
            </div>
          )}
        />
      )}
      <DashboardSavedPreview show={preview.savedCue} />
    </DashboardWidgetShell>
  );
}

function ShowTile({
  show,
  href,
  onFail, online, persist, preferSaved,
}: {
  show: ShowWithMeta;
  href: string;
  online: boolean;
  persist: boolean;
  preferSaved: boolean;
  onFail: (id: string) => void;
}) {
  const { l2 } = useLanguage();
  const code = baseCode(l2.code);
  const [count, setCount] = useState<number>();
  const t = useT();
  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    setCount(undefined);
    void fetch(`${PYTHON_API_URL}/videos/count?type=tv_show&l2=${encodeURIComponent(code)}&id=${encodeURIComponent(show.id)}`, { signal: controller.signal })
      .then(res => res.ok ? res.text() : '')
      .then(value => {
        if (!controller.signal.aborted && /^\d+$/.test(value)) setCount(Number(value));
      })
      .catch(() => { /* The title remains useful without a count. */ });
    return () => controller.abort();
  }, [code, show.id, online]);
  const poster = show.poster ?? null;
  const fallback = show.youtube_id ? youtubeThumbnail(show.youtube_id, 'hqdefault') : null;
  const primary = poster ?? fallback;

  return (
    <DashboardRemoteLink
      enabled={online}
      href={href}
      label={show.title}
      title={show.title}
      className="group/tile flex min-w-0 flex-col gap-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg bg-muted">
        <DashboardPreviewImage
          id={`show:${show.id}`}
          src={primary}
          fallbackSrc={fallback}
          persist={persist}
          preferSaved={preferSaved}
          onMissing={preferSaved ? undefined : () => onFail(show.id)}
          fallback={<Tv aria-hidden="true" className="h-8 w-8 text-muted-foreground/50" />}
          className="h-full w-full object-cover transition-transform duration-300 group-hover/tile:scale-105"
        />
        {!!count && <span className="absolute bottom-1 end-1 rounded bg-card/95 px-1 text-[11px] font-semibold" title={t('title.episodes')}>{count}</span>}
      </span>
      <bdi className={`truncate font-medium ${dashboardCaption(show.title)}`}>{show.title}</bdi>
    </DashboardRemoteLink>
  );
}
