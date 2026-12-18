import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, Image } from 'react-native';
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
import { log, logwarn } from '@/lib/logger';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSignInState, WidgetSkeleton } from './widget-state';
import { VideoDurationBadge } from './dashboard-badges';
import type { DashboardWidgetProps } from './widget-types';

interface WatchState {
  l2: string;
  owner: string;
  status: 'loading' | 'ready' | 'error';
  items: DashboardWatchRow[];
}

const WATCH_POS_PREFIX = 'lp-watch-pos-';

/** Continue Watching — thumbnail strip of unfinished videos, newest first. */
export function ContinueWatchingWidget({ refreshToken = 0 }: DashboardWidgetProps) {
  const { l1Lang, l2Lang } = useLanguage();
  const t = useT();
  const { user, loading: authLoading } = useAuth();
  const l2Code = baseCode(l2Lang.code);
  const signedIn = !authLoading && !!user;
  const userId = user?.id ?? null;
  const [state, setState] = useState<WatchState | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    if (authLoading) return;
    if (!signedIn) {
      setState(null);
      return;
    }
    const owner = userId ?? '';
    const controller = new AbortController();
    let cancelled = false;
    setState((prev) => {
      if (prev?.l2 === l2Code && prev.owner === owner && prev.status === 'ready') {
        // Keep the previous page visible while a later refresh runs.
        return prev;
      }
      return { l2: l2Code, owner, status: 'loading', items: [] };
    });

    (async () => {
      try {
        const res = await authenticatedFetch(
          `${PYTHON_API_URL}/watch-history?l2=${encodeURIComponent(l2Code)}`,
          { signal: controller.signal },
        );
        if (res.status === 404) {
          if (!cancelled) setState({ l2: l2Code, owner, status: 'ready', items: [] });
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { history?: Parameters<typeof watchStripRows>[0] };
        if (cancelled) return;
        const rows = watchStripRows(data?.history);
        log('[LP Mobile] dashboard continue-watching loaded', { l2: l2Code, count: rows.length });
        setState({ l2: l2Code, owner, status: 'ready', items: rows });
      } catch (err) {
        if (cancelled) return;
        if ((err as { name?: string })?.name === 'AbortError') return;
        logwarn('[LP Mobile] dashboard continue-watching failed', {
          l2: l2Code,
          error: err instanceof Error ? err.message : String(err),
          status: (err as { status?: number })?.status ?? null,
        }); // non-info-level: caught watch-history request error — stack trace needed
        setState((prev) =>
          prev?.l2 === l2Code && prev.owner === owner
            ? { ...prev, status: 'error' }
            : { l2: l2Code, owner, status: 'error', items: [] },
        );
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [l2Code, refreshToken, retryKey, signedIn, authLoading, userId]);

  const current = state?.l2 === l2Code && state.owner === (userId ?? '') ? state : null;
  const signIn = () => router.push('/login' as any);

  return (
    <DashboardWidgetShell
      id="continue-watching"
      title={t('title.continue_watching')}
      onTitlePress={() => router.push('/(tabs)/(media)/watch-history' as any)}
      icon={Clock}
      bodyClassName="px-1.5 pb-1.5"
    >
      {authLoading || (signedIn && (!current || current.status === 'loading')) ? (
        <WidgetSkeleton variant="strip" />
      ) : !signedIn ? (
        <WidgetSignInState compact onSignIn={signIn} />
      ) : current?.status === 'error' ? (
        <WidgetErrorState onRetry={() => setRetryKey((key) => key + 1)} />
      ) : !current || current.items.length === 0 ? (
        <WidgetMessage
          compact
          icon={Clock}
          message={t('msg.no_watch_history')}
          action={{ label: t('action.start_watching'), onPress: () => router.push('/(tabs)/(media)' as any) }}
        />
      ) : (
        <WidgetCarousel
          items={current.items}
          stateKey={`continue-watching:${l2Code}`}
          ariaLabel={t('title.continue_watching')}
          itemsPerPage={2}
          renderPage={(pageItems) => (
            <View className="h-full flex-row items-center justify-between px-1">
              {pageItems.map((item) => (
                <WatchTile key={item.youtube_id} item={item} />
              ))}
            </View>
          )}
        />
      )}
    </DashboardWidgetShell>
  );
}

function WatchTile({ item }: { item: DashboardWatchRow }) {
  const t = useT();
  const title = item.title ?? t('label.untitled_video');
  const progressLabel = item.progressPct != null
    ? t('msg.watched_progress', { pct: `${item.progressPct}%` })
    : null;
  return (
    <Pressable
      onPress={() => {
        if (item.lastPositionSeconds > 1) {
          // Same resume store the mobile watch screen reads (SecureStore).
          void SecureStore.setItemAsync(
            WATCH_POS_PREFIX + item.youtube_id,
            String(Math.round(item.lastPositionSeconds)),
          ).catch(() => {});
        }
        router.push(`/(tabs)/(media)/watch/${item.youtube_id}` as any);
      }}
      accessibilityRole="link"
      accessibilityLabel={progressLabel ? `${title} — ${progressLabel}` : title}
      className="min-w-0 w-[48%] flex-col justify-center"
    >
      <View className="relative aspect-video w-full items-center justify-center overflow-hidden rounded-lg bg-muted">
        <Image source={{ uri: videoCoverUrl(item.youtube_id) }} className="h-full w-full" resizeMode="cover" />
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
