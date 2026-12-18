'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react';
import Link from 'next/link';
import { LayoutDashboard } from 'lucide-react';
import {
  dashboardColumnsForWidth,
  enabledDashboardWidgets,
  packDashboardAuto,
  type DashboardPlacement,
  type DashboardWidgetId,
  type DashboardWidgetSize,
} from '@langplayer/shared';
import { useLanguage } from '@/providers/language-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { useT } from '@/hooks/use-t';
import { useProgress } from '@/hooks/use-progress';
import { baseCode, languageName } from '@/lib/language-data';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { WidgetSkeleton } from '@/components/dashboard/widget-state';
import { ContinueWatchingWidget } from '@/components/dashboard/continue-watching-widget';
import { ExploreMediaWidget } from '@/components/dashboard/explore-media-widget';
import { PlaylistsWidget } from '@/components/dashboard/playlists-widget';
import { LikedVideosWidget } from '@/components/dashboard/liked-videos-widget';
import { ReviewWidget } from '@/components/dashboard/review-widget';
import { ImageReaderWidget } from '@/components/dashboard/image-reader-widget';
import { BooksWidget } from '@/components/dashboard/books-widget';
import { WebReaderWidget } from '@/components/dashboard/web-reader-widget';
import { TvShowsWidget } from '@/components/dashboard/tv-shows-widget';
import { LiveTvWidget } from '@/components/dashboard/live-tv-widget';
import { ChannelsWidget } from '@/components/dashboard/channels-widget';
import { NotesWidget } from '@/components/dashboard/notes-widget';
import { AiChatWidget } from '@/components/dashboard/ai-chat-widget';
import { SavedWordsWidget } from '@/components/dashboard/saved-words-widget';
import { StudyToolsWidget } from '@/components/dashboard/study-tools-widget';

function subscribeViewport(onChange: () => void): () => void {
  window.addEventListener('resize', onChange);
  window.addEventListener('orientationchange', onChange);
  return () => {
    window.removeEventListener('resize', onChange);
    window.removeEventListener('orientationchange', onChange);
  };
}

function getViewportColumns(): 2 | 4 | 6 | 8 {
  return dashboardColumnsForWidth(window.innerWidth);
}

function getServerColumns(): 2 | 4 | 6 | 8 {
  // The dashboard is client-rendered; this only bridges hydration. The
  // measured viewport replaces it on the first client render.
  return 8;
}

interface GridMetrics {
  width: number;
  gap: number;
}

/**
 * The dashboard grid (SPEC-146 § Grid and automatic layout).
 *
 * Column count comes from the same breakpoints as the video grid (2/4/6/8);
 * the cell side is `(grid width − horizontal gaps) / columns`, and each widget
 * receives its chosen span from the shared deterministic auto-fill packer. Spanning
 * `rows` square rows plus the gaps keeps a 2×2 widget square and a 2×1 widget
 * half as tall as it is wide.
 */
function DashboardGrid({
  placements,
  columns,
  refreshToken,
  profileLevel,
}: {
  placements: DashboardPlacement[];
  columns: 2 | 4 | 6 | 8;
  refreshToken: number;
  profileLevel: number | undefined;
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [metrics, setMetrics] = useState<GridMetrics>({ width: 0, gap: 16 });

  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const measure = () => {
      const styles = window.getComputedStyle(el);
      const gap = Number.parseFloat(styles.columnGap) || 16;
      setMetrics({ width: el.clientWidth, gap });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [columns]);

  const cellSide =
    metrics.width > 0
      ? (metrics.width - metrics.gap * (columns - 1)) / columns
      : 0;

  const style: CSSProperties = {
    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
    gridAutoRows: cellSide > 0 ? `${cellSide}px` : undefined,
    gap: '1rem',
  };

  return (
    <div
      ref={gridRef}
      data-testid="dashboard-grid"
      data-dashboard-columns={columns}
      className="grid w-full"
      style={style}
    >
      {placements.map((placement) => (
        <div
          key={placement.id}
          data-dashboard-cell={placement.id}
          className="min-h-0 min-w-0"
          style={{
            gridColumn: `${placement.col + 1} / span ${placement.cols}`,
            gridRow: `${placement.row + 1} / span ${placement.rows}`,
          }}
        >
          {renderWidget(placement.id, refreshToken, profileLevel, {
            cols: placement.cols,
            rows: placement.rows,
          })}
        </div>
      ))}
    </div>
  );
}

function renderWidget(
  id: DashboardWidgetId,
  refreshToken: number,
  profileLevel: number | undefined,
  size: DashboardWidgetSize,
) {
  const shared = { refreshToken, profileLevel, size };
  switch (id) {
    case 'continue-watching':
      return <ContinueWatchingWidget {...shared} />;
    case 'explore-media':
      return <ExploreMediaWidget {...shared} />;
    case 'playlists':
      return <PlaylistsWidget {...shared} />;
    case 'liked-videos':
      return <LikedVideosWidget {...shared} />;
    case 'review':
      return <ReviewWidget {...shared} />;
    case 'image-reader':
      return <ImageReaderWidget {...shared} />;
    case 'books':
      return <BooksWidget {...shared} />;
    case 'web-reader':
      return <WebReaderWidget {...shared} />;
    case 'tv-shows':
      return <TvShowsWidget {...shared} />;
    case 'live-tv':
      return <LiveTvWidget {...shared} />;
    case 'channels':
      return <ChannelsWidget {...shared} />;
    case 'notes':
      return <NotesWidget {...shared} />;
    case 'ai-chat':
      return <AiChatWidget {...shared} />;
    case 'saved-words':
      return <SavedWordsWidget {...shared} />;
    case 'study-tools':
      return <StudyToolsWidget {...shared} />;
  }
}

export default function DashboardPage() {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const { loaded: settingsLoaded, cloudHydrated, dashboard } = useSettingsContext();
  const l2Code = baseCode(l2.code);
  const { level: profileLevel } = useProgress(l2Code);
  const columns = useSyncExternalStore(
    subscribeViewport,
    getViewportColumns,
    getServerColumns,
  );
  const [refreshToken, setRefreshToken] = useState(0);

  const refresh = useCallback(() => setRefreshToken((n) => n + 1), []);

  // Returning from an item / tab focus refreshes widgets whose actions may
  // have changed their data. Widgets keep their previous content while this
  // runs; only a first load shows a skeleton.
  useEffect(() => {
    const onFocus = () => refresh();
    const onPageShow = () => refresh();
    const onVisibility = () => {
      if (!document.hidden) refresh();
    };
    const onPopState = () => refresh();
    window.addEventListener('focus', onFocus);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('popstate', onPopState);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('popstate', onPopState);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refresh]);

  // Wait for local settings and the cloud copy before mounting any widget:
  // a widget switched off in the cloud must not fetch even once on boot.
  const ready = settingsLoaded && cloudHydrated;
  const placements = useMemo(
    () =>
      packDashboardAuto({
        columns,
        enabled: enabledDashboardWidgets(dashboard),
      }),
    [columns, dashboard],
  );
  const pendingPlacements = useMemo(() => packDashboardAuto({ columns }), [columns]);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8">
      <header className="mb-6">
        <h1 className="text-3xl font-bold">
          {t('dashboard.page_title', { language: languageName(l2.code, l1.code) })}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t.rich('dashboard.subtitle', {
            settings: (chunks) => (
              <Link
                href={`/${l1.code}/${l2.code}/settings/dashboard`}
                className="font-medium text-primary underline underline-offset-2 hover:no-underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {chunks}
              </Link>
            ),
          })}
        </p>
      </header>

      {!ready ? (
        <div
          className="grid w-full gap-4"
          aria-busy="true"
          data-testid="dashboard-pending"
          style={{
            gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
            gridAutoRows: 'minmax(8rem, auto)',
          }}
        >
          {pendingPlacements.map((placement) => (
            <div
              key={placement.id}
              style={{
                gridColumn: `${placement.col + 1} / span ${placement.cols}`,
                gridRow: `${placement.row + 1} / span ${placement.rows}`,
              }}
              className="flex min-h-0 items-center justify-center rounded-2xl border border-border bg-card p-3"
            >
              <WidgetSkeleton variant="lines" />
            </div>
          ))}
        </div>
      ) : placements.length === 0 ? (
        <section
          data-testid="dashboard-empty"
          className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-border bg-card px-6 py-16 text-center"
        >
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-muted">
            <LayoutDashboard className="h-7 w-7 text-muted-foreground" aria-hidden="true" />
          </span>
          <h2 className="mt-4 text-lg font-semibold">{t('dashboard.empty_title')}</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            {t('dashboard.empty_description')}
          </p>
          <Link
            href={`/${l1.code}/${l2.code}/settings/dashboard`}
            className={cn(buttonVariants({ variant: 'default' }), 'mt-5')}
          >
            {t('dashboard.empty_action')}
          </Link>
        </section>
      ) : (
        <DashboardGrid
          placements={placements}
          columns={columns}
          refreshToken={refreshToken}
          profileLevel={profileLevel}
        />
      )}
    </div>
  );
}
