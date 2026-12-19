import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, Image, ActivityIndicator } from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useIsFocused, router } from 'expo-router';
import {
  CircleAlert, Maximize2, Monitor, Play, RadioTower, Volume2, VolumeX,
} from 'lucide-react-native';
import { baseCode } from '@langplayer/utils';
import { useLanguage } from '@/contexts/LanguageContext';
import { useT } from '@/hooks/use-t';
import { PYTHON_API_URL } from '@/lib/api-url';
import { readLiveTvLastChannel, writeLiveTvLastChannel } from '@/lib/live-tv-storage';
import { log } from '@/lib/logger';
import { ICON_MUTED } from '@/lib/theme-colors';
import { WidgetMessage, WidgetSkeleton } from './widget-state';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import type { DashboardWidgetProps } from './widget-types';

import { dashboardLiveTvAutoplay, dashboardStreamAllowed, dashboardStreamDetails } from '@langplayer/shared';

interface LiveTVChannel {
  countries?: string | null;
  category?: string | null;
  id: number;
  name: string;
  logo?: string | null;
  url: string;
  alive?: number | null;
  latency_ms?: number | null;
}

interface ChannelState {
  l2: string;
  status: 'loading' | 'ready' | 'error';
  channels: LiveTVChannel[];
}

/** A channel that never reaches a playable state within this window is skipped. */
const LOAD_TIMEOUT_MS = 5000;
const TICK_MS = 150;

/**
 * Live TV — a tap-to-play preview with a channel-logo carousel, a header mute
 * toggle and a five-second load failover (SPEC-146 follow-up).
 *
 * Mute is deliberately ephemeral: every mount starts muted BEFORE any source is
 * attached, the state is never persisted, and the only way to hear sound is the
 * explicit header toggle (reset to muted on the next mount).
 */
export function LiveTvWidget({ refreshToken = 0 }: DashboardWidgetProps) {
  const { l1Lang, l2Lang } = useLanguage();
  const t = useT();
  const l2Code = baseCode(l2Lang.code);
  const isFocused = useIsFocused();
  const { type: networkType } = useNetInfo();
  const [playOverride, setPlayOverride] = useState<boolean | null>(null);
  const wantsPlayback = playOverride ?? dashboardLiveTvAutoplay(networkType);
  // The player is created muted, before any stream URL is attached.
  const player = useVideoPlayer(null, (p) => {
    p.muted = true;
    p.loop = false;
  });
  const mutedRef = useRef(true);
  const playerRef = useRef<VideoPlayer | null>(player);
  playerRef.current = player;
  const [muted, setMuted] = useState(true);
  const [state, setState] = useState<ChannelState | null>(null);
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [logoErrors, setLogoErrors] = useState<Set<number>>(new Set());

  // Silence before every source attach: keep the ref and native flag in sync.
  useEffect(() => {
    mutedRef.current = muted;
    player.muted = muted;
  }, [muted, player]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setState((prev) =>
      prev?.l2 === l2Code && prev.status === 'ready'
        ? prev
        : { l2: l2Code, status: 'loading', channels: [] },
    );

    (async () => {
      let remembered: number | null = null;
      try { remembered = await readLiveTvLastChannel(l2Code); } catch { remembered = null; }
      try {
        const res = await fetch(
          `${PYTHON_API_URL}/live-tv/channels?l2=${encodeURIComponent(l2Code)}&sort=latency&limit=200`,
          { signal: controller.signal },
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { channels?: LiveTVChannel[] };
        if (cancelled) return;
        const list = (data?.channels ?? []).filter((channel) => channel?.url && dashboardStreamAllowed(l2Code, channel.name));
        log('[LP Mobile] dashboard live-tv lineup loaded', { l2: l2Code, count: list.length });
        setState({ l2: l2Code, status: 'ready', channels: list });
        setCurrentId((prev) =>
          prev != null && list.some((channel) => channel.id === prev)
            ? prev
            : remembered != null && list.some((channel) => channel.id === remembered)
              ? remembered
              : list[0]?.id ?? null,
        );
      } catch (err) {
        if (cancelled || (err as { name?: string })?.name === 'AbortError') return;
        setState({ l2: l2Code, status: 'error', channels: [] });
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [l2Code, refreshToken, retryKey]);

  // A language change is a new lineup; never carry the previous pair's pick.
  useEffect(() => {
    setCurrentId(null);
    setLogoErrors(new Set());
  }, [l2Code]);

  const current = state?.l2 === l2Code ? state : null;
  const channels = useMemo(() => current?.channels ?? [], [current]);
  const currentChannel =
    channels.find((channel) => channel.id === currentId) ?? channels[0] ?? null;
  const details = currentChannel && dashboardStreamDetails(l1Lang.code, currentChannel.countries, currentChannel.category);
  const currentChannelRef = useRef<LiveTVChannel | null>(currentChannel);
  currentChannelRef.current = currentChannel;
  const channelsRef = useRef(channels);
  channelsRef.current = channels;

  // Remember the selected channel locally (never synced). This also captures
  // the automatic five-second failover and a logo tap.
  useEffect(() => {
    if (currentId == null) return;
    void writeLiveTvLastChannel(l2Code, currentId);
  }, [currentId, l2Code]);

  const goNext = useCallback((reason: string) => {
    const list = channelsRef.current;
    if (list.length === 0) return;
    const from = currentChannelRef.current;
    const index = from ? list.findIndex((channel) => channel.id === from.id) : -1;
    const next = list[(index + 1 + list.length) % list.length]!;
    log('[LP Mobile] dashboard live-tv: switching channel', {
      l2: l2Code, from: from?.id ?? null, to: next.id, reason,
    });
    setCurrentId(next.id);
    setReady(false);
    setAttempt((value) => value + 1);
  }, [l2Code]);
  const goNextRef = useRef(goNext);
  goNextRef.current = goNext;

  // Attach the current channel's stream. The watchdog is cleared only once the
  // native player reports it can actually play; otherwise the next channel is
  // selected after the same five-second grace window (including fatal errors).
  useEffect(() => {
    const p = playerRef.current;
    const channel = currentChannel;
    if (!p || !channel?.url || !isFocused || !wantsPlayback) return;
    let disposed = false;
    let readyReached = false;
    let watchdog: ReturnType<typeof setTimeout> | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let errorSub: { remove: () => void } | null = null;

    // Guarantee the initial state is silent even if the player was reused.
    p.muted = mutedRef.current;
    setReady(false);

    const markReady = () => {
      if (disposed || readyReached) return;
      readyReached = true;
      if (watchdog) { clearTimeout(watchdog); watchdog = null; }
      if (poll) { clearInterval(poll); poll = null; }
      setReady(true);
      log('[LP Mobile] dashboard live-tv: stream playable', { channelId: channel.id, l2: l2Code });
    };

    const startWatchdog = () => {
      if (watchdog) clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        watchdog = null;
        if (!disposed && !readyReached) goNextRef.current('stream did not load within 5s');
      }, LOAD_TIMEOUT_MS);
    };
    startWatchdog();

    // Status events: playing/readyToPlay clears the watchdog; an error leaves
    // the grace timer armed (a fatal decode/network error switches after 5s).
    try {
      errorSub = p.addListener('statusChange', ({ status }) => {
        if (status === 'error') {
          log('[LP Mobile] dashboard live-tv: player error (5s grace window)', {
            channelId: channel.id, l2: l2Code,
          });
          return;
        }
        if (status === 'readyToPlay' && !readyReached) {
          if (p.playing) markReady();
          else {
            try { p.play(); } catch { /* watchdog */ }
          }
        }
      });
      // A short poll observes actual playback even when the status event fired
      // before the listener attached (the player was reused across channels).
      poll = setInterval(() => {
        if (disposed || readyReached) return;
        if (p.playing) markReady();
      }, TICK_MS);
    } catch { /* watchdog */ }

    (async () => {
      try {
        await p.replaceAsync({ uri: channel.url, contentType: 'hls' });
        if (disposed) return;
        p.muted = mutedRef.current;
        p.play();
      } catch {
        // The watchdog will move to the next channel.
      }
    })();

    return () => {
      disposed = true;
      if (watchdog) clearTimeout(watchdog);
      if (poll) clearInterval(poll);
      errorSub?.remove();
      try {
        p.pause();
        p.muted = true;
        void p.replaceAsync(null).catch(() => {});
      } catch { /* released */ }
    };
  }, [currentChannel, attempt, isFocused, l2Code, wantsPlayback]);

  // Every mount (including language changes that remount the page) starts silent.
  useEffect(() => () => {
    mutedRef.current = true;
  }, []);

  const mutedLabel = muted ? t('action.unmute') : t('action.mute');
  const watchHref = currentChannel
    ? `/(tabs)/(media)/live-tv?tvgID=${currentChannel.id}`
    : '/(tabs)/(media)/live-tv';
  const headerButtonClass = 'h-8 w-8 shrink-0 items-center justify-center rounded-full';

  return (
    <DashboardWidgetShell
      id="live-tv"
      title={t('title.live_tv')}
      onTitlePress={() => router.push(watchHref as any)}
      icon={RadioTower}
      headerActions={
        <View className="flex-row items-center">
          <Pressable
            onPress={() => setMuted((value) => !value)}
            accessibilityRole="button"
            accessibilityLabel={mutedLabel}
            accessibilityState={{ selected: muted }}
            hitSlop={6}
            className={headerButtonClass}
            testID="dashboard-live-tv-mute"
          >
            {muted ? (
              <VolumeX size={16} color={ICON_MUTED} />
            ) : (
              <Volume2 size={16} color={ICON_MUTED} />
            )}
          </Pressable>
          <Pressable
            onPress={() => router.push(watchHref as any)}
            accessibilityRole="link"
            accessibilityLabel={t('action.full_screen')}
            hitSlop={6}
            className={headerButtonClass}
            testID="dashboard-live-tv-fullscreen"
          >
            <Maximize2 size={14} color={ICON_MUTED} />
          </Pressable>
        </View>
      }
      bodyClassName="min-h-0"
    >
      {!current || current.status === 'loading' ? (
        <WidgetSkeleton variant="tile" />
      ) : current.status === 'error' ? (
        <WidgetMessage
          icon={CircleAlert}
          tone="error"
          message={t('dashboard.load_failed')}
          action={{ label: t('action.retry'), onPress: () => setRetryKey((key) => key + 1) }}
        />
      ) : channels.length === 0 || !currentChannel ? (
        <WidgetMessage
          icon={RadioTower}
          message={t('msg.live_tv_unavailable', { l2: t(`lang.${l2Code}`) })}
          action={{ label: t('title.live_tv'), onPress: () => router.push('/(tabs)/(media)/live-tv' as any) }}
        />
      ) : (
        <View className="flex-1 flex-col">
          <View className="relative aspect-video w-full shrink-0 overflow-hidden bg-muted">
            <VideoView
              player={player}
              style={{ width: '100%', height: '100%' }}
              nativeControls={false}
              surfaceType="textureView"
              contentFit="cover"
              testID="dashboard-live-tv-video"
            />
            <Pressable
              onPress={() => setPlayOverride(!wantsPlayback)}
              accessibilityRole="button"
              accessibilityLabel={t(wantsPlayback ? 'action.pause' : 'action.play')}
              testID="dashboard-live-tv-playback"
              className="absolute inset-0 items-center justify-center"
            >
              {!wantsPlayback ? (
                <View className="h-11 w-11 items-center justify-center rounded-full bg-background/80">
                  <Play size={22} color={ICON_MUTED} />
                </View>
              ) : !ready ? (
                <View className="absolute inset-0 items-center justify-center bg-background/60">
                  <ActivityIndicator size="small" color={ICON_MUTED} />
                </View>
              ) : null}
            </Pressable>
          </View>
          <Pressable onPress={() => router.push(watchHref as any)} accessibilityRole="link" className="px-3 pt-1">
            <Text className="text-sm font-semibold text-foreground" numberOfLines={1}>{currentChannel.name}</Text>
            {!!details && <Text className="text-xs text-muted-foreground" numberOfLines={1}>{details}</Text>}
          </Pressable>
          <WidgetCarousel
            items={channels}
            stateKey={`live-tv:${l2Code}`}
            ariaLabel={t('title.live_tv')}
            itemsPerPage={5}
            renderPage={(pageItems) => (
              <View className="h-full flex-row items-center gap-1 px-4 py-1">
                {pageItems.map((channel) => {
                  const active = channel.id === currentChannel.id;
                  const hasLogo = !!channel.logo && !logoErrors.has(channel.id);
                  return (
                    <Pressable
                      key={channel.id}
                      onPress={() => {
                        if (channel.id === currentChannel.id) return;
                        setCurrentId(channel.id);
                        setReady(false);
                        setAttempt((value) => value + 1);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={channel.name}
                      accessibilityState={{ selected: active }}
                      className={`min-h-11 min-w-0 flex-1 items-center justify-center rounded-lg p-1.5 ${
                        active ? 'bg-primary/40 border border-primary' : 'bg-muted-foreground/60 dark:bg-transparent'
                      }`}
                    >
                      {hasLogo ? (
                        <Image
                          source={{ uri: channel.logo ?? '' }}
                          style={{ width: 40, height: 28, opacity: 1 }}
                          resizeMode="contain"
                          onError={() =>
                            setLogoErrors((previous) => new Set(previous).add(channel.id))
                          }
                        />
                      ) : (
                        <Monitor size={20} color={ICON_MUTED} />
                      )}
                    </Pressable>
                  );
                })}
              </View>
            )}
          />
        </View>
      )}
    </DashboardWidgetShell>
  );
}
