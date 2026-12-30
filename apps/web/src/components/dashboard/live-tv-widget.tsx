'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Hls from 'hls.js';
import { Loader2, Maximize2, Monitor, Play, RadioTower, Volume2, VolumeX } from 'lucide-react';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { baseCode, languageName } from '@/lib/language-data';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log } from '@/lib/logger';
import { readLiveTvLastChannel, writeLiveTvLastChannel } from '@/lib/live-tv-storage';
import { DashboardOfflineEmpty, useDashboardOnline } from './offline-preview';
import { DashboardWidgetShell } from './widget-shell';
import { WidgetCarousel } from './widget-carousel';
import { WidgetErrorState, WidgetMessage, WidgetSkeleton } from './widget-state';
import styles from './live-tv-widget.module.css';
import type { DashboardWidgetProps } from './widget-types';

import { dashboardLiveTvAutoplay, dashboardStreamAllowed, dashboardStreamDetails } from '@langplayer/shared';

interface PreviewNetworkInformation extends EventTarget {
  type?: string;
  saveData?: boolean;
}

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

/** A channel that never reaches canplay within this window is skipped. */
const LOAD_TIMEOUT_MS = 5000;

/**
 * Live TV — a tap-to-play preview with a channel-logo carousel, a header
 * mute toggle and a five-second load failover. Mute is deliberately ephemeral:
 * every mount starts muted, before any stream is attached.
 */
export function LiveTvWidget({ refreshToken = 0 }: DashboardWidgetProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const online = useDashboardOnline();
  const l2Code = baseCode(l2.code);
  const videoRef = useRef<HTMLVideoElement>(null);
  const mutedRef = useRef(true);
  const goNextRef = useRef<() => void>(() => {});
  const [muted, setMuted] = useState(true);
  const [autoPlayAllowed, setAutoPlayAllowed] = useState(false);
  const [playOverride, setPlayOverride] = useState<boolean | null>(null);
  const wantsPlayback = online && (playOverride ?? autoPlayAllowed);

  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: PreviewNetworkInformation }).connection;
    const update = () => {
      const type = connection?.type === 'unknown' ? undefined : connection?.type;
      setAutoPlayAllowed(dashboardLiveTvAutoplay(type, connection?.saveData));
    };
    update();
    connection?.addEventListener('change', update);
    return () => connection?.removeEventListener('change', update);
  }, []);
  const [state, setState] = useState<ChannelState | null>(null);
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [logoErrors, setLogoErrors] = useState<Set<number>>(new Set());

  // Mute must be in place before the first source/load. Layout effect runs
  // before the passive stream effect below; the JSX also starts with `muted`.
  useLayoutEffect(() => {
    mutedRef.current = muted;
    const video = videoRef.current;
    if (!video) return;
    video.defaultMuted = muted;
    video.muted = muted;
  }, [muted]);

  useEffect(() => {
    if (!online) return;
    let cancelled = false;
    const controller = new AbortController();
    setState((prev) =>
      prev?.l2 === l2Code && prev.status === 'ready'
        ? prev
        : { l2: l2Code, status: 'loading', channels: [] },
    );

    fetch(
      `${PYTHON_API_URL}/live-tv/channels?l2=${encodeURIComponent(l2Code)}&sort=latency&limit=200`,
      { signal: controller.signal },
    )
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: { channels?: LiveTVChannel[] }) => {
        if (cancelled) return;
        const list = (data?.channels ?? []).filter((channel) => channel?.url && dashboardStreamAllowed(l2Code, channel.name));
        const remembered = readLiveTvLastChannel(l2Code);
        setState({ l2: l2Code, status: 'ready', channels: list });
        setCurrentId((prev) =>
          prev != null && list.some((channel) => channel.id === prev)
            ? prev
            : remembered != null && list.some((channel) => channel.id === remembered)
              ? remembered
              : list[0]?.id ?? null,
        );
      })
      .catch((err) => {
        if (cancelled || (err as { name?: string })?.name === 'AbortError') return;
        setState({ l2: l2Code, status: 'error', channels: [] });
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [l2Code, refreshToken, retryKey, online]);

  // A language change is a new lineup; never carry the previous pair's pick.
  useEffect(() => {
    setCurrentId(null);
    setLogoErrors(new Set());
  }, [l2Code]);

  const current = state?.l2 === l2Code ? state : null;
  const channels = useMemo(() => current?.channels ?? [], [current]);
  const currentChannel =
    channels.find((channel) => channel.id === currentId) ?? channels[0] ?? null;

  // Remember the selected channel locally (never synced). This also captures
  // the automatic five-second failover and a logo tap.
  useEffect(() => {
    if (currentId == null) return;
    writeLiveTvLastChannel(l2Code, currentId);
  }, [currentId, l2Code]);

  const goNext = useCallback(() => {
    if (channels.length === 0) return;
    const index = currentChannel
      ? channels.findIndex((channel) => channel.id === currentChannel.id)
      : -1;
    const next = channels[(index + 1 + channels.length) % channels.length]!;
    log('[LP Web] live tv widget: switching channel', {
      l2: l2Code,
      from: currentChannel?.id ?? null,
      to: next.id,
      reason: 'stream did not load within 5s',
    });
    setCurrentId(next.id);
    setAttempt((value) => value + 1);
  }, [channels, currentChannel, l2Code]);
  goNextRef.current = goNext;

  // Attach the current channel's stream. The watchdog is cleared only once the
  // element can actually start playing; otherwise the next channel is selected.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !currentChannel?.url || !wantsPlayback) return;
    const channel = currentChannel;
    let disposed = false;
    let watchdog: ReturnType<typeof setTimeout> | null = null;
    let hls: Hls | null = null;

    setReady(false);
    // Guarantee the initial state is silent even if React reused the element.
    video.defaultMuted = mutedRef.current;
    video.muted = mutedRef.current;

    const markReady = () => {
      if (disposed) return;
      if (watchdog) {
        clearTimeout(watchdog);
        watchdog = null;
      }
      setReady(true);
    };
    const startPlayback = () => {
      if (disposed) return;
      void video.play().catch((error: unknown) => {
        if (!disposed && (error as { name?: string })?.name === 'NotAllowedError') {
          setPlayOverride(false);
        }
      });
    };
    const onError = () => {
      // The timer remains armed; a fatal decode/network error becomes a channel
      // switch after the same 5s grace window.
    };

    video.addEventListener('canplay', markReady);
    video.addEventListener('loadeddata', markReady);
    video.addEventListener('playing', markReady);
    video.addEventListener('error', onError);

    watchdog = setTimeout(() => {
      watchdog = null;
      if (!disposed) goNextRef.current();
    }, LOAD_TIMEOUT_MS);

    try {
      if (Hls.isSupported()) {
        hls = new Hls({ enableWorker: true });
        hls.loadSource(channel.url);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, startPlayback);
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          log('[LP Web] live tv widget: fatal HLS error', {
            channelId: channel.id,
            type: data.type,
            details: data.details,
          });
          // Do not switch early: the 5s watchdog handles both slow and fatal
          // loads consistently (a transient error inside 5s may still recover).
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = channel.url;
        startPlayback();
      } else {
        log('[LP Web] live tv widget: HLS is not supported in this browser');
      }
    } catch {
      // The watchdog will move to the next channel.
    }

    return () => {
      disposed = true;
      if (watchdog) clearTimeout(watchdog);
      video.removeEventListener('canplay', markReady);
      video.removeEventListener('loadeddata', markReady);
      video.removeEventListener('playing', markReady);
      video.removeEventListener('error', onError);
      hls?.destroy();
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [currentChannel, attempt, wantsPlayback]);

  // Every mount (including language changes that remount the page) starts silent.
  // The state itself is intentionally not persisted anywhere.
  useEffect(() => () => {
    mutedRef.current = true;
  }, []);

  if (!online) {
    return (
      <DashboardWidgetShell id="live-tv" title={t('title.live_tv')} icon={RadioTower}>
        {currentChannel ? (
          <WidgetMessage compact icon={RadioTower} message={`${currentChannel.name} — ${t('dashboard.online_preview_requires_connection')}`} />
        ) : <DashboardOfflineEmpty />}
      </DashboardWidgetShell>
    );
  }

  if (!current || current.status === 'loading') {
    return (
      <DashboardWidgetShell
        id="live-tv"
        title={t('title.live_tv')}
        titleHref={`/${l1.code}/${l2.code}/live-tv`}
        icon={RadioTower}
        bodyClassName="p-2"
      >
        <WidgetSkeleton variant="tile" />
      </DashboardWidgetShell>
    );
  }

  const watchHref = currentChannel
    ? `/${l1.code}/${l2.code}/live-tv?tvgID=${currentChannel.id}`
    : `/${l1.code}/${l2.code}/live-tv`;
  const mutedLabel = muted ? t('action.unmute') : t('action.mute');
  const headerButtonClass =
    'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground motion-safe:transition-colors motion-safe:ease-out hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight-foreground';

  const details = currentChannel && dashboardStreamDetails(l1.code, currentChannel.countries, currentChannel.category);
  return (
    <DashboardWidgetShell
      id="live-tv"
      title={t('title.live_tv')}
      titleHref={watchHref}
      icon={RadioTower}
      headerActions={
        <div className="-me-1.5 flex shrink-0 items-center">
          <button
            type="button"
            aria-label={mutedLabel}
            aria-pressed={muted}
            title={mutedLabel}
            onClick={() => setMuted((value) => !value)}
            className={headerButtonClass}
          >
            {muted ? (
              <VolumeX aria-hidden="true" className="h-4 w-4" />
            ) : (
              <Volume2 aria-hidden="true" className="h-4 w-4" />
            )}
          </button>
          <Link
            href={watchHref}
            aria-label={t('action.full_screen')}
            title={t('action.full_screen')}
            className={headerButtonClass}
          >
            <Maximize2 aria-hidden="true" className="h-3.5 w-3.5" />
          </Link>
        </div>
      }
      bodyClassName="min-h-0"
    >
      {current.status === 'error' ? (
        <WidgetErrorState onRetry={() => setRetryKey((key) => key + 1)} />
      ) : channels.length === 0 || !currentChannel ? (
        <WidgetMessage
          icon={RadioTower}
          message={t('msg.live_tv_unavailable', {
            l2: languageName(l2.code, l1.code),
          })}
          action={{ label: t('title.live_tv'), href: `/${l1.code}/${l2.code}/live-tv` }}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="relative aspect-video w-full shrink-0 overflow-hidden bg-muted">
            <video
              ref={videoRef}
              className="h-full w-full object-cover"
              muted={muted}
              playsInline
              preload="none"
              aria-label={currentChannel.name}
            />
            <button
              type="button"
              onClick={() => setPlayOverride(!wantsPlayback)}
              aria-label={t(wantsPlayback ? 'action.pause' : 'action.play')}
              className="absolute inset-0 flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-highlight-foreground"
            >
              {!wantsPlayback ? (
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-background/80">
                  <Play aria-hidden="true" className="h-5 w-5 text-muted-foreground" />
                </span>
              ) : !ready ? (
                <span className="absolute inset-0 flex items-center justify-center bg-background/60">
                  <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-muted-foreground" />
                </span>
              ) : null}
            </button>
          </div>
          <Link href={watchHref} className="flex flex-col px-3 pt-1 hover:text-highlight-foreground">
            <bdi className="truncate text-sm font-semibold">{currentChannel.name}</bdi>
            {details && <span className="truncate text-xs text-muted-foreground" title={details}>{details}</span>}
          </Link>
          <WidgetCarousel
            items={channels}
            stateKey={`live-tv:${l2Code}`}
            ariaLabel={t('title.live_tv')}
            minItemWidth={48}
            maxItemsPerPage={8}
            className="min-h-0 flex-1"
            renderPage={(pageItems) => (
              <div className="flex h-full min-h-0 items-center gap-1 px-6 py-1">
                {pageItems.map((channel) => {
                  const active = channel.id === currentChannel.id;
                  const hasLogo = !!channel.logo && !logoErrors.has(channel.id);
                  return (
                    <button
                      key={channel.id}
                      type="button"
                      aria-label={channel.name}
                      aria-pressed={active}
                      title={channel.name}
                      onClick={() => setCurrentId(channel.id)}
                      className={`flex h-11 min-w-0 flex-1 items-center justify-center rounded-lg p-1.5 motion-safe:transition-colors motion-safe:ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight-foreground ${
                        active ? 'bg-primary/40 ring-1 ring-primary' : 'bg-muted-foreground/60 dark:bg-transparent hover:bg-muted'
                      }`}
                    >
                      {hasLogo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={channel.logo ?? ''}
                          alt=""
                          loading="lazy"
                          onError={() =>
                            setLogoErrors((previous) => new Set(previous).add(channel.id))
                          }
                          className={styles.logo}
                        />
                      ) : (
                        <Monitor aria-hidden="true" className="h-5 w-5 text-muted-foreground" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          />
        </div>
      )}
    </DashboardWidgetShell>
  );
}
