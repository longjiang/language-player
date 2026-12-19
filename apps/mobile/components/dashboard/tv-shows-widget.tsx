import React, { useCallback, useEffect, useState } from 'react';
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
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSkeleton } from './widget-state';
import type { DashboardWidgetProps } from './widget-types';
import { useDashboardPreview } from './use-dashboard-preview';
import { OfflinePreviewMessage, PreviewCue, useRemotePreviewAction } from './preview-state';

interface ShowWithMeta {
  id: string;
  title: string;
  year?: number;
  avg_views?: number;
  poster?: string;
  youtube_id?: string | null;
}

/**
 * TV Shows — a thumbnail-only 16:9 strip in the directory's default order.
 * Listings without a poster or thumbnail source are skipped online; a retained
 * card whose saved image is missing or evicted displays fallback artwork.
 */
export function TvShowsWidget({ refreshToken = 0 }: DashboardWidgetProps) {
  const { l2Lang } = useLanguage();
  const t = useT();
  const l2Code = baseCode(l2Lang.code);
  const load = useCallback(async (signal: AbortSignal) => {
    const res = await fetch(`${PYTHON_API_URL}/tv-shows?l2=${encodeURIComponent(l2Code)}&limit=200`, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as ShowWithMeta[] | { shows?: ShowWithMeta[] };
    const list = Array.isArray(data) ? data : (data.shows ?? []);
    return list.filter((show) => !!show.poster || !!show.youtube_id).sort((a, b) => (b.avg_views ?? 0) - (a.avg_views ?? 0)).slice(0, 40);
  }, [l2Code]);
  const preview = useDashboardPreview({
    feed: 'tv-shows', load, refreshToken,
    prepare: (rows) => {
      const first = rows.slice(0, 2);
      return {
        items: first.map(({ id, title }) => ({ id, title } as ShowWithMeta)),
        previews: first.flatMap((show) => {
          const url = show.poster || (show.youtube_id ? videoCoverUrl(show.youtube_id, 'hqdefault') : null);
          return url ? [{ id: String(show.id), url }] : [];
        }),
      };
    },
  });
  const remoteAction = useRemotePreviewAction(preview.offline);
  const visibleItems = preview.items;

  return (
    <DashboardWidgetShell
      id="tv-shows"
      title={t('title.tv_shows')}
      onTitlePress={() => remoteAction(() => router.push('/(tabs)/(media)/tv-shows' as any))}
      icon={TvIcon}
      bodyClassName="px-1.5 pb-1.5"
    >
      <PreviewCue saved={preview.saved} offline={preview.offline} />
      {preview.loading ? (
        <WidgetSkeleton variant="strip" />
      ) : preview.offlineEmpty ? <OfflinePreviewMessage /> : preview.error ? (
        <WidgetErrorState onRetry={preview.retry} />
      ) : visibleItems.length === 0 ? (
        <WidgetMessage
          compact
          icon={TvIcon}
          message={t('msg.no_shows_found')}
          action={{ label: t('action.browse_tv_shows'), onPress: () => remoteAction(() => router.push('/(tabs)/(media)/tv-shows' as any)) }}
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
                  offline={preview.offline}
                  image={preview.images[show.id]}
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
  offline, image,
}: {
  show: ShowWithMeta;
  href: string;
  offline: boolean;
  image?: string;
}) {
  const { l2Lang } = useLanguage();
  const code = baseCode(l2Lang.code);
  const remoteAction = useRemotePreviewAction(offline);
  const [count, setCount] = useState<number>();
  const t = useT();
  useEffect(() => {
    if (offline) return;
    const controller = new AbortController();
    setCount(undefined);
    void fetch(`${PYTHON_API_URL}/videos/count?type=tv_show&l2=${encodeURIComponent(code)}&id=${encodeURIComponent(show.id)}`, { signal: controller.signal })
      .then(res => res.ok ? res.text() : '')
      .then(value => {
        if (!controller.signal.aborted && /^\d+$/.test(value)) setCount(Number(value));
      })
      .catch(() => { /* The title remains useful without a count. */ });
    return () => controller.abort();
  }, [code, show.id, offline]);
  const poster = show.poster ?? null;
  const fallback = !offline && show.youtube_id ? videoCoverUrl(show.youtube_id, 'hqdefault') : null;
  const primary = offline ? image ?? null : poster ?? fallback;
  const [src, setSrc] = useState<string | null>(primary);

  useEffect(() => {
    setSrc(primary);
  }, [primary]);

  return (
    <Pressable
      onPress={() => remoteAction(() => router.push(href as any))}
      accessibilityRole="link"
      accessibilityLabel={show.title}
      className="min-w-0 w-[48%] flex-col justify-center"
    >
      <View className="relative aspect-video w-full items-center justify-center overflow-hidden rounded-lg bg-muted">
        {src ? (
          <Image
            source={{ uri: src }}
            className="h-full w-full"
            accessibilityLabel={show.title}
            resizeMode="cover"
            onError={() => {
              if (fallback && src !== fallback) setSrc(fallback);
              else setSrc(null);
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
