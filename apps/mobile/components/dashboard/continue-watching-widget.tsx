import React, { useCallback } from 'react';
import { View, Text, Pressable } from 'react-native';
import { router } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { Clock, Play } from 'lucide-react-native';
import { baseCode } from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { dashboardCaption } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { PYTHON_API_URL } from '@/lib/api-url';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { videoCoverUrl } from '@/lib/video-thumbnail';
import { ICON_ON_PRIMARY } from '@/lib/theme-colors';
import { watchStripRows, type DashboardWatchRow } from '@/lib/dashboard-format';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import { VideoDurationBadge } from './dashboard-badges';
import type { DashboardWidgetProps } from './widget-types';
import { useDashboardPreview } from './use-dashboard-preview';
import { OfflinePreviewMessage, PreviewCue, PreviewThumbnail, useRemotePreviewAction } from './preview-state';

const WATCH_POS_PREFIX = 'lp-watch-pos-';

/** Continue Watching — thumbnail strip of unfinished videos, newest first. */
export function ContinueWatchingWidget({ refreshToken = 0 }: DashboardWidgetProps) {
  const { l1Lang, l2Lang } = useLanguage();
  const t = useT();
  const { user, loading: authLoading } = useAuth();
  const l2Code = baseCode(l2Lang.code);
  const signedIn = !authLoading && !!user;
  const load = useCallback(async (signal: AbortSignal) => {
    const res = await authenticatedFetch(
      `${PYTHON_API_URL}/watch-history?l2=${encodeURIComponent(l2Code)}`, { signal },
    );
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { history?: Parameters<typeof watchStripRows>[0] };
    return watchStripRows(data.history);
  }, [l2Code]);
  const preview = useDashboardPreview({
    feed: 'continue-watching', enabled: signedIn, load, refreshToken,
    prepare: (rows) => {
      const items = rows.slice(0, 2).map(({ id, youtube_id, title, duration, lastPositionSeconds, progressPct }) => ({ id, youtube_id, title, duration, lastPositionSeconds, progressPct }));
      return { items, previews: items.map((row) => ({ id: row.youtube_id, url: videoCoverUrl(row.youtube_id) })) };
    },
  });
  const remoteAction = useRemotePreviewAction(preview.offline);
  const signIn = () => router.push('/login' as any);

  return (
    <DashboardWidgetShell
      id="continue-watching"
      title={t('title.continue_watching')}
      onTitlePress={() => remoteAction(() => router.push('/(tabs)/(media)/watch-history' as any))}
      icon={Clock}
      bodyClassName="px-1.5 pb-1.5"
    >
      <PreviewCue saved={preview.saved} offline={preview.offline} />
      {authLoading || (signedIn && preview.loading) ? (
        <WidgetSkeleton variant="strip" />
      ) : !signedIn ? (
        <WidgetSignInState compact onSignIn={signIn} />
      ) : preview.offlineEmpty ? <OfflinePreviewMessage /> : preview.error ? (
        <WidgetErrorState onRetry={preview.retry} />
      ) : preview.items.length === 0 ? (
        <WidgetMessage
          compact
          icon={Clock}
          message={t('msg.no_watch_history')}
          action={{ label: t('action.start_watching'), onPress: () => remoteAction(() => router.push('/(tabs)/(media)' as any)) }}
        />
      ) : (
        <WidgetCarousel
          items={preview.items}
          stateKey={`continue-watching:${l2Code}`}
          ariaLabel={t('title.continue_watching')}
          itemsPerPage={2}
          renderPage={(pageItems) => (
            <View className="h-full flex-row items-center justify-between px-1">
              {pageItems.map((item) => (
                <WatchTile key={item.youtube_id} item={item} offline={preview.offline} image={preview.images[item.youtube_id]} />
              ))}
            </View>
          )}
        />
      )}
    </DashboardWidgetShell>
  );
}

function WatchTile({ item, offline, image }: { item: DashboardWatchRow; offline: boolean; image?: string }) {
  const remoteAction = useRemotePreviewAction(offline);
  const source = offline ? image : videoCoverUrl(item.youtube_id);
  const t = useT();
  const title = item.title ?? t('label.untitled_video');
  const progressLabel = item.progressPct != null
    ? t('msg.watched_progress', { pct: `${item.progressPct}%` })
    : null;
  return (
    <Pressable
      onPress={() => remoteAction(() => {
        if (item.lastPositionSeconds > 1) {
          // Same resume store the mobile watch screen reads (SecureStore).
          void SecureStore.setItemAsync(
            WATCH_POS_PREFIX + item.youtube_id,
            String(Math.round(item.lastPositionSeconds)),
          ).catch(() => {});
        }
        router.push(`/(tabs)/(media)/watch/${item.youtube_id}` as any);
      })}
      accessibilityRole="link"
      accessibilityLabel={progressLabel ? `${title} — ${progressLabel}` : title}
      className="min-w-0 w-[48%] flex-col justify-center"
    >
      <View className="relative aspect-video w-full items-center justify-center overflow-hidden rounded-lg bg-muted">
        <PreviewThumbnail uri={source} label={title} />
        <View className="absolute inset-0 items-center justify-center">
          <Play size={22} color={ICON_ON_PRIMARY} fill={ICON_ON_PRIMARY} />
        </View>
        <VideoDurationBadge duration={item.duration} />
        {item.progressPct != null && (
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={t('msg.watched_progress', { pct: `${item.progressPct}%` })}
            className="absolute inset-x-0 bottom-0 h-1 bg-foreground/40"
          >
            <View className="h-full bg-primary" style={{ width: `${item.progressPct}%` }} />
          </View>
        )}
      </View>
      <Text className={`mt-1 h-5 font-medium text-foreground ${dashboardCaption(title)}`} numberOfLines={1}>{title}</Text>
    </Pressable>
  );
}
