'use client';

import { useCallback } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { Clock, Play } from 'lucide-react';
import { useLanguage } from '@/providers/language-provider';
import { dashboardCaption } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { baseCode } from '@/lib/language-data';
import { PYTHON_API_URL } from '@/lib/api-url';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { youtubeThumbnail } from '@/lib/video-service';
import {
  DashboardOfflineEmpty, DashboardPreviewImage, DashboardRemoteLink, DashboardSavedPreview,
  useDashboardRemoteFeed,
} from './offline-preview';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';
import { VideoDurationBadge } from './video-badges';

interface WatchHistoryItem {
  id: number;
  youtube_id: string;
  title?: string;
  duration?: number | string;
  date?: string;
  last_position?: number;
  lastPosition?: number;
}

interface WatchRow extends WatchHistoryItem {
  lastPositionSeconds: number;
  progressPct: number | null;
}

function durationSeconds(duration: number | string | undefined): number | null {
  if (duration == null || duration === '') return null;
  if (typeof duration === 'number') return Number.isFinite(duration) ? duration : null;
  const iso = duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?/);
  if (iso) {
    return (parseInt(iso[1] ?? '0', 10) * 3600)
      + (parseInt(iso[2] ?? '0', 10) * 60)
      + parseFloat(iso[3] ?? '0');
  }
  const parsed = parseFloat(duration);
  return Number.isFinite(parsed) ? parsed : null;
}

function toRow(item: WatchHistoryItem): WatchRow {
  const lastPositionSeconds = Math.max(0, Number(item.last_position ?? item.lastPosition ?? 0) || 0);
  const total = durationSeconds(item.duration);
  const progressPct = total && total > 0
    ? Math.max(0, Math.min(100, Math.round((lastPositionSeconds / total) * 100)))
    : null;
  return { ...item, lastPositionSeconds, progressPct };
}

/** Continue Watching — thumbnail strip of unfinished videos, newest first. */
export function ContinueWatchingWidget({ refreshToken = 0 }: DashboardWidgetProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const { data: session, status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const l2Code = baseCode(l2.code);
  const signedIn = status === 'authenticated';
  const userId = session?.user?.id ?? null;
  const load = useCallback(async (signal: AbortSignal): Promise<WatchRow[]> => {
    const res = await authenticatedFetch(
      `${PYTHON_API_URL}/watch-history?l2=${encodeURIComponent(l2Code)}`, { signal },
    );
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { history?: WatchHistoryItem[] };
    const seen = new Set<string>();
    return (data?.history ?? []).filter(item => {
      if (!item?.youtube_id || seen.has(item.youtube_id)) return false;
      seen.add(item.youtube_id);
      return true;
    }).map(item => toRow({
      id: item.id, youtube_id: item.youtube_id, title: item.title, duration: item.duration,
      date: item.date, last_position: item.last_position ?? item.lastPosition,
    })).sort((a, b) => {
      const at = Date.parse(a.date ?? '');
      const bt = Date.parse(b.date ?? '');
      return Number.isFinite(at) && Number.isFinite(bt) ? bt - at : 0;
    }).slice(0, 24);
  }, [l2Code]);
  const preview = useDashboardRemoteFeed({
    widget: 'continue-watching', feed: JSON.stringify([userId, l1.code, l2.code]),
    load, limit: 2, refreshToken, enabled: signedIn,
  });
  const watchHref = `/${l1.code}/${l2.code}/watch-history`;
  const exploreHref = `/${l1.code}/${l2.code}/explore`;

  return (
    <DashboardWidgetShell
      id="continue-watching"
      title={t('title.continue_watching')}
      titleHref={preview.online ? watchHref : undefined}
      icon={Clock}
      bodyClassName="px-1.5 pb-1.5"
    >
      {status === 'loading' || (signedIn && preview.loading) ? (
        <WidgetSkeleton variant="strip" />
      ) : preview.offlineEmpty ? (
        <DashboardOfflineEmpty />
      ) : !signedIn && preview.online ? (
        <WidgetSignInState
          compact
          onSignIn={() => router.push(`/login?callbackUrl=${encodeURIComponent(pathname)}`)}
        />
      ) : preview.error ? (
        <WidgetErrorState onRetry={preview.retry} />
      ) : preview.items.length === 0 ? (
        <WidgetMessage
          compact
          icon={Clock}
          message={t('msg.no_watch_history')}
          action={preview.online ? { label: t('action.start_watching'), href: exploreHref } : undefined}
        />
      ) : (
        <WidgetCarousel
          items={preview.items}
          stateKey={`continue-watching:${l2Code}`}
          ariaLabel={t('title.continue_watching')}
          itemsPerPage={2}
          renderPage={(pageItems, pageIndex) => (
            <div className="grid h-full min-h-0 grid-cols-2 items-center gap-2 p-1">
              {pageItems.map((item) => (
                <WatchTile
                  key={item.youtube_id}
                  item={item}
                  online={preview.online}
                  persist={pageIndex === 0}
                  preferSaved={preview.savedCue}
                  href={`/${l1.code}/${l2.code}/watch/${item.youtube_id}`}
                />
              ))}
            </div>
          )}
        />
      )}
      <DashboardSavedPreview show={signedIn && preview.savedCue} />
    </DashboardWidgetShell>
  );
}

function WatchTile({ item, href, online, persist, preferSaved }: {
  item: WatchRow; href: string; online: boolean; persist: boolean; preferSaved: boolean;
}) {
  const t = useT();
  const title = item.title ?? t('label.untitled_video');
  return (
    <DashboardRemoteLink
      enabled={online}
      href={href}
      label={item.progressPct != null
        ? `${title} — ${t('msg.watched_progress', { pct: `${item.progressPct}%` })}`
        : title}
      title={title}
      onClick={() => {
        if (item.lastPositionSeconds > 1) {
          try {
            window.localStorage.setItem(`lp-watch-pos-${item.youtube_id}`, String(Math.round(item.lastPositionSeconds)));
          } catch { /* storage unavailable */ }
        }
      }}
      className="group/tile flex min-w-0 flex-col gap-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg bg-muted">
      <DashboardPreviewImage
        id={`yt:${item.youtube_id}`}
        src={youtubeThumbnail(item.youtube_id)}
        persist={persist}
        preferSaved={preferSaved}
        className="h-full w-full object-cover transition-transform duration-300 group-hover/tile:scale-105"
      />
      <span className="absolute inset-0 flex items-center justify-center bg-foreground/0 transition-colors group-hover/tile:bg-foreground/20">
        <Play
          aria-hidden="true"
          className="h-7 w-7 fill-background text-background opacity-0 transition-opacity group-hover/tile:opacity-100"
        />
      </span>
      <VideoDurationBadge duration={item.duration} />
      {item.progressPct != null && (
        <span
          role="progressbar"
          aria-label={t('msg.watched_progress', { pct: `${item.progressPct}%` })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={item.progressPct}
          className="absolute inset-x-0 bottom-0 h-1 bg-foreground/40"
        >
          <span className="block h-full bg-primary" style={{ width: `${item.progressPct}%` }} />
        </span>
      )}
      </span>
      <bdi className={`truncate font-medium ${dashboardCaption(title)}`}>{title}</bdi>
    </DashboardRemoteLink>
  );
}
