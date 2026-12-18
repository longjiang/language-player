import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, Image } from 'react-native';
import { router } from 'expo-router';
import { Tv as TvIcon } from 'lucide-react-native';
import { baseCode } from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { dashboardCaption } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { PYTHON_API_URL } from '@/lib/api-url';
import { videoCoverUrl } from '@/lib/video-thumbnail';
import { ICON_MUTED } from '@/lib/theme-colors';
import { logwarn } from '@/lib/logger';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSkeleton } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';

interface ShowWithMeta {
  id: string;
  title: string;
  year?: number;
  avg_views?: number;
  poster?: string;
  youtube_id?: string | null;
}

interface ShowState {
  l2: string;
  status: 'loading' | 'ready' | 'error';
  items: ShowWithMeta[];
}

/**
 * TV Shows — a thumbnail-only 16:9 strip in the directory's default order.
 * Shows with no usable poster/YouTube thumbnail are hidden from the widget;
 * a tile whose images fail to load is hidden too (SPEC-146 follow-up).
 */
export function TvShowsWidget({ refreshToken = 0 }: DashboardWidgetProps) {
  const { l2Lang } = useLanguage();
  const t = useT();
  const l2Code = baseCode(l2Lang.code);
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
        logwarn('[LP Mobile] dashboard tv-shows failed', { l2: l2Code, error: err instanceof Error ? err.message : String(err) }); // non-info-level: caught request error — stack trace needed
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

  return (
    <DashboardWidgetShell
      id="tv-shows"
      title={t('title.tv_shows')}
      onTitlePress={() => router.push('/(tabs)/(media)/tv-shows' as any)}
      icon={TvIcon}
      bodyClassName="px-1.5 pb-1.5"
    >
      {!current || current.status === 'loading' ? (
        <WidgetSkeleton variant="strip" />
      ) : current.status === 'error' ? (
        <WidgetErrorState onRetry={() => setRetryKey((key) => key + 1)} />
      ) : visibleItems.length === 0 ? (
        <WidgetMessage
          compact
          icon={TvIcon}
          message={t('msg.no_shows_found')}
          action={{ label: t('action.browse_tv_shows'), onPress: () => router.push('/(tabs)/(media)/tv-shows' as any) }}
        />
      ) : (
        <WidgetCarousel
          items={visibleItems}
          stateKey={`tv-shows:${l2Code}`}
          ariaLabel={t('title.tv_shows')}
          itemsPerPage={2}
          renderPage={(pageItems) => (
            <View className="h-full flex-row items-center justify-between px-1">
              {pageItems.map((show) => (
                <ShowTile
                  key={show.id}
                  show={show}
                  onFail={(id) => setFailedIds((previous) => new Set(previous).add(id))}
                  href={`/(tabs)/(media)/tv-shows/${show.id}`}
                />
              ))}
            </View>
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
  const { l2Lang } = useLanguage();
  const code = baseCode(l2Lang.code);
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
  const fallback = show.youtube_id ? videoCoverUrl(show.youtube_id, 'hqdefault') : null;
  const primary = poster ?? fallback;
  const [src, setSrc] = useState<string | null>(primary);

  useEffect(() => {
    setSrc(primary);
  }, [primary]);

  return (
    <Pressable
      onPress={() => router.push(href as any)}
      accessibilityRole="link"
      accessibilityLabel={show.title}
      className="min-w-0 w-[48%] flex-col justify-center"
    >
      <View className="relative aspect-video w-full items-center justify-center overflow-hidden rounded-lg bg-muted">
        {src ? (
          <Image
            source={{ uri: src }}
            className="h-full w-full"
            resizeMode="cover"
            onError={() => {
              if (fallback && src !== fallback) setSrc(fallback);
              else onFail(show.id);
            }}
          />
        ) : (
          <TvIcon size={28} color={ICON_MUTED} />
        )}
        {!!count && <Text className="absolute bottom-1 right-1 rounded bg-card/95 px-1 text-[11px] font-semibold text-foreground" accessibilityLabel={t('title.episodes') + ' ' + count}>{count}</Text>}
      </View>
      <Text className={`mt-1 h-5 font-medium text-foreground ${dashboardCaption(show.title)}`} numberOfLines={1}>{show.title}</Text>
    </Pressable>
  );
}
