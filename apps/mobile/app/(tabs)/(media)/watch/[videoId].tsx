import { KeyboardAwareScrollView } from '@/components/ui/keyboard-aware-scroll-view';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform, Share, View, Text, ActivityIndicator, FlatList, PanResponder, ScrollView, useWindowDimensions } from 'react-native';
import { useIsFocused, useLocalSearchParams } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { ReportVideo } from '@/components/video/ReportVideo';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useT } from '@/hooks/use-t';
import { localizedError } from '@/lib/errors';
import { e2e } from '@/lib/e2e';
import { log } from '@/lib/logger';
import { useProgress } from '@/hooks/use-progress';
import { buildVideoQueue } from '@/lib/video-queue';
import { useVideoPlayer } from '@/contexts/VideoPlayerContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useUserLibraryContext } from '@/contexts/UserLibraryContext';
import { useVideoTokenCache } from '@/hooks/use-video-token-cache';
import { useWatchHistoryRecorder } from '@/hooks/use-watch-history-recorder';
import { useActiveLineIndex } from '@/hooks/use-active-line-index';
import {
  KARAOKE_PUBLISH_INTERVAL,
  PLAYHEAD_PUBLISH_INTERVAL,
  shouldPublishPlayhead,
} from '@/lib/subtitle-clock';
import { YouTubePlayer, type YouTubePlayerHandle } from '@/components/video/YouTubePlayer';
import { VideoControlBar } from '@/components/video/VideoControlBar';
import { TranscriptQueuePanel, type TranscriptQueueTab } from '@/components/video/TranscriptQueuePanel';
import { VideoAskAiContent } from '@/components/video/VideoAskAiContent';
import { SubtitleDisplay } from '@/components/video/SubtitleDisplay';
import { UpNextDialog } from '@/components/video/UpNextDialog';
import { VideoQueueList } from '@/components/video/VideoQueueList';
import { VideoMeta } from '@/components/video/VideoMeta';
import { YouTubeChannelCard } from '@/components/video/YouTubeChannelCard';
import { AddToPlaylistDialog } from '@/components/video/AddToPlaylistDialog';
import { PYTHON_API_URL } from '@/lib/api-url';
import { ICON_MUTED, ICON_DESTRUCTIVE } from '@/lib/theme-colors';
import { parseSubtitleCSV, parseNotes } from '@langplayer/utils';
import { AlertCircle } from 'lucide-react-native';
import { SITE_ORIGIN, SUPPORTED_L2S, type SubtitleSyncedLine, type YouTubeVideo } from '@langplayer/shared';

const WATCH_POS_PREFIX = 'lp-watch-pos-';
const SAVE_POS_INTERVAL = 5000;

/** Parse ISO 8601 duration (PT1M25S, PT1H23M45S) into seconds, or return as-is if already a number. */
function parseDuration(d: any): number | undefined {
  if (d == null) return undefined;
  if (typeof d === 'number') return d;
  if (typeof d === 'string') {
    const m = d.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?/);
    if (m) return (parseInt(m[1] ?? '0') * 3600) + (parseInt(m[2] ?? '0') * 60) + parseFloat(m[3] ?? '0');
  }
  return undefined;
}

async function getSavedPosition(videoId: string): Promise<number> {
  try {
    const raw = await SecureStore.getItemAsync(WATCH_POS_PREFIX + videoId);
    if (raw) {
      const pos = parseFloat(raw);
      return Number.isFinite(pos) && pos > 1 ? pos : 0;
    }
  } catch { /* SecureStore unavailable */ }
  return 0;
}

async function savePosition(videoId: string, time: number) {
  try {
    if (time > 1) {
      await SecureStore.setItemAsync(WATCH_POS_PREFIX + videoId, String(Math.round(time)));
    }
  } catch { /* ignore */ }
}

export default function WatchScreen() {
  const { videoId, l2 } = useLocalSearchParams<{ videoId: string; l2?: string }>();
  const { l1Lang, l2Lang, setL2Lang } = useLanguage();
  const requestedL2 =
    typeof l2 === 'string' && (SUPPORTED_L2S as readonly string[]).includes(l2.trim())
      ? l2.trim()
      : null;
  // Deep links can carry ?l2=... to switch the stored L2 before loading
  // content (SPEC-048 Tier 9). The param wins over the persisted pair.
  const l2Code = requestedL2 ?? l2Lang.code;
  const t = useT();
  const shareVideo = async () => {
    const url = `${SITE_ORIGIN}/${l1Lang.code}/${l2Code}/watch/${encodeURIComponent(videoId)}`;
    try {
      await Share.share(Platform.OS === 'ios' ? { url } : { message: url });
    } catch (error) {
      Alert.alert(t('action.share'), localizedError(t, error));
    }
  };
  const { playNext, playPrevious, hasNext, hasPrevious, ensureQueue, restoreQueueIfCurrent, setQueue, queueState } = useVideoPlayer();
  const { playback, updatePlayback } = useSettingsContext();
  const { isLiked, toggleLike, isSignedIn } = useUserLibraryContext();
  const { user } = useAuth();
  const { level: userLevel, loaded: progressLoaded } = useProgress(l2Code);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const isWide = screenWidth / screenHeight > 1;
  /** Whether this screen is the one on screen. The watch screen STAYS MOUNTED
   *  when the user navigates away (it lives in a stack that stays in the tree),
   *  and a detached YouTube iframe keeps its audio playing — so the player is
   *  only rendered while focused. */
  const isFocused = useIsFocused();

  const playerRef = useRef<YouTubePlayerHandle>(null);
  const [video, setVideo] = useState<YouTubeVideo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [startTime, setStartTime] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [paused, setPaused] = useState(true);
  const [playerContainerWidth, setPlayerContainerWidth] = useState(0);
  // Visible height of the player column (SPEC-010 wide layout) — the player
  // contain-fits against this so a non-16:9 video renders larger.
  const [playerAvailHeight, setPlayerAvailHeight] = useState(0);
  const [subtitleLines, setSubtitleLines] = useState<SubtitleSyncedLine[]>([]);
  const [subtitleStartTimes, setSubtitleStartTimes] = useState<number[]>([]);
  const [playlistDialogOpen, setPlaylistDialogOpen] = useState(false);
  /** Active transcript/queue/info/ai panel tab (controlled so AI timestamp
   *  clicks can switch back to the transcript). */
  const [panelTab, setPanelTab] = useState<TranscriptQueueTab>('transcript');
  const [bandTop, setBandTop] = useState<number | null>(null);
  const bandFrameHeightRef = useRef(0);
  const bandHeightRef = useRef(0);
  const bandLayoutTopRef = useRef(0);
  const bandTopRef = useRef<number | null>(null);
  const bandDragStartTopRef = useRef(0);

  const bandPanResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_, gestureState) =>
      Math.abs(gestureState.dy) > 4 && Math.abs(gestureState.dy) > Math.abs(gestureState.dx),
    onMoveShouldSetPanResponderCapture: (_, gestureState) =>
      Math.abs(gestureState.dy) > 4 && Math.abs(gestureState.dy) > Math.abs(gestureState.dx),
    onPanResponderGrant: () => {
      const startTop = bandTopRef.current ?? bandLayoutTopRef.current;
      bandDragStartTopRef.current = startTop;
      bandTopRef.current = startTop;
    },
    onPanResponderMove: (_, gestureState) => {
      const maxTop = Math.max(0, bandFrameHeightRef.current - bandHeightRef.current);
      const nextTop = Math.min(maxTop, Math.max(0, bandDragStartTopRef.current + gestureState.dy));
      bandTopRef.current = nextTop;
      setBandTop(nextTop);
    },
    onPanResponderRelease: () => {},
    onPanResponderTerminate: () => {},
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
  }), []);

  // Persist the deep-link L2 override so the header and library state agree
  // with the language of the linked video.
  useEffect(() => {
    if (requestedL2 && requestedL2 !== l2Lang.code) {
      setL2Lang(requestedL2);
    }
  }, [requestedL2, l2Lang.code, setL2Lang]);

  // Token cache — use Directus video ID (not YouTube ID)
  const { cache: tokenCache, loaded: tokenCacheLoaded } = useVideoTokenCache(
    video?.id ?? '',
    l2Code,
  );

  // Watch history recording
  useWatchHistoryRecorder(video?.id, currentTime);

  // ── Watch queue: restore on refresh / build from the video ──
  // The queue is normally set by the grid before navigation (playVideo). When
  // a video is opened WITHOUT a grid-set queue — a deep link, a page refresh,
  // or the watch-history page — the queue is built here:
  //   - TV show episode → the show's episodes (positioned on the current video)
  //   - otherwise       → level-matched recommendations (SPEC-071 §8.2)
  const queueBuildRef = useRef(false);

  // When the video changes (back/forward between two videos) reset the guard
  // so the queue is rebuilt for the newly shown video. Grid navigation is
  // unaffected: playVideo/playNext set the queue before the video loads, so
  // the build effect short-circuits on the matching current video.
  useEffect(() => {
    queueBuildRef.current = false;
  }, [videoId]);

  useEffect(() => {
    if (!video?.youtube_id || queueBuildRef.current) return;
    // Grid-set (or already-built) queue already covers this video → keep it.
    if (queueState.currentVideo?.youtube_id === video.youtube_id) {
      queueBuildRef.current = true;
      return;
    }

    let cancelled = false;
    (async () => {
      // Try to restore a persisted queue from a prior session (page refresh).
      const restored = await restoreQueueIfCurrent(video.youtube_id);
      log('[queue] restore', { videoId: video.youtube_id, restored });
      if (cancelled) return;
      if (restored) {
        queueBuildRef.current = true;
        return;
      }
      // No persisted queue, no grid queue → build from the video. For
      // recommendations wait until the user's level has loaded so the queue
      // matches it (TV-show episodes don't need the level).
      if (!video.tv_show && !progressLoaded) return;
      const result = await buildVideoQueue(video, l2Code, userLevel, user?.id);
      log('[queue] build', {
        videoId: video.youtube_id,
        tvShow: !!video.tv_show,
        queueType: result?.queueType ?? 'fallback',
        level: userLevel ?? null,
      });
      if (cancelled) return;
      queueBuildRef.current = true;
      if (result) {
        setQueue(video, result.queue, result.queueType, result.metadata);
      } else {
        // Nothing to build from (fetch failed) → seed a single-video queue so
        // prev/next and the queue tab stay defined.
        ensureQueue(video);
      }
    })();

    return () => { cancelled = true; };
  }, [
    video,
    queueState.currentVideo?.youtube_id,
    progressLoaded,
    userLevel,
    user?.id,
    setQueue,
    restoreQueueIfCurrent,
    ensureQueue,
    l2Code,
  ]);

  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;

  // Restore saved position on mount
  useEffect(() => {
    if (!videoId) return;
    getSavedPosition(videoId).then(setStartTime);
  }, [videoId]);

  // Auto-save position every 5 seconds
  useEffect(() => {
    if (!videoId) return;
    const interval = setInterval(() => {
      if (currentTimeRef.current > 1) {
        savePosition(videoId, currentTimeRef.current);
      }
    }, SAVE_POS_INTERVAL);
    return () => clearInterval(interval);
  }, [videoId]);

  // Save position on unmount
  useEffect(() => {
    return () => {
      if (videoId && currentTimeRef.current > 1) {
        savePosition(videoId, currentTimeRef.current);
      }
    };
  }, [videoId]);

  // Fetch video metadata + subtitles
  useEffect(() => {
    if (!videoId) return;
    let cancelled = false;
    setLoading(true);
    setPanelTab(tab => tab === 'ai' ? 'transcript' : tab);
    setSubtitleLines([]);
    setSubtitleStartTimes([]);
    setError(null);

    (async () => {
      try {
        // Single endpoint: queries Directus, falls back to YouTube.
        // SPEC-029: mobile consumes SERVER-normalized captions (full mode), so
        // for a freshly imported video this can take well over 15s while the
        // server fetches YouTube metadata + raw captions and LLM-normalizes
        // them (~20s observed for a cold import). The old 15s AbortSignal
        // timeout fired first, cancelled the fetch, and surfaced a bogus
        // "video unavailable" error. 60s gives the cold path room to finish.
        const res = await fetch(
          `${PYTHON_API_URL}/videos?youtube_id=${encodeURIComponent(videoId)}&subs_l2=1&l2=${l2Code}`,
          { signal: AbortSignal.timeout(60000) },
        );
        if (!res.ok) throw new Error(t('msg.video_unavailable'));

        const data = await res.json();
        const rawVideo = data?.video ?? data;

        if (!rawVideo) throw new Error(t('msg.video_unavailable'));

        // Map to YouTubeVideo shape
        const v: YouTubeVideo = {
          id: rawVideo.id != null ? String(rawVideo.id) : undefined,
          youtube_id: rawVideo.youtube_id ?? videoId,
          title: rawVideo.title,
          views: rawVideo.views,
          likes: rawVideo.likes,
          comments: rawVideo.comments,
          duration: parseDuration(rawVideo.duration),
          date: rawVideo.date,
          difficulty: rawVideo.difficulty,
          locale: rawVideo.locale,
          category: rawVideo.category,
          channel_id: rawVideo.channel_id,
          tv_show: rawVideo.tv_show,
          tags: rawVideo.tags,
          // SPEC-010: native aspect ratio (width/height) — lets the player
          // contain-fit non-16:9 videos instead of forcing a 16:9 box.
          aspect_ratio: rawVideo.aspect_ratio,
          // SPEC-093: parse the video's `notes` column (CSV `id,note`) so
          // subtitle `[n]` markers can be resolved to note badges on the client.
          notes: parseNotes(rawVideo.notes),
        };
        if (cancelled) return;
        setVideo(v);
        setDuration(v.duration ?? 0);
        // Aspect-ratio trace: log the native aspect ratio returned by the
        // server so the contain-fit can be confirmed end-to-end.
        log('[aspectRatio] mobile fetch', {
          videoId,
          aspect_ratio: typeof v.aspect_ratio === 'number' ? v.aspect_ratio : null,
        });

        // Parse subtitles
        let lines: { line: string; starttime: number }[] = [];

        // If video was in Directus, subs_l2 is a raw CSV string
        if (rawVideo.subs_l2 && typeof rawVideo.subs_l2 === 'string' && rawVideo.subs_l2.length > 100) {
          lines = parseSubtitleCSV(rawVideo.subs_l2);
        }
        // If video was from YouTube fallback, lines are in data.lines
        else if (data.lines && Array.isArray(data.lines)) {
          lines = data.lines.map((l: any) => ({
            line: l.line ?? l.text ?? '',
            starttime: l.starttime ?? l.start ?? 0,
          }));
        }

        // Imported video (not in our DB) or DB video without saved subs: the
        // /videos response has no lines — fetch captions from YouTube through
        // the captions endpoint (same best-locale logic Nuxt uses).
        if (lines.length === 0) {
          try {
            // Same generous timeout as the /videos fetch above: this cold path
            // also normalizes the transcript server-side (SPEC-029 full mode),
            // which can take well over 15s on a freshly imported video.
            const captionsRes = await fetch(
              `${PYTHON_API_URL}/get_best_l2_subs?v=${encodeURIComponent(videoId)}&l2=${l2Code}`,
              { signal: AbortSignal.timeout(60000) },
            );
            if (captionsRes.ok) {
              const captions: any[] | null = await captionsRes.json();
              if (Array.isArray(captions)) {
                lines = captions.map((c: any) => ({
                  line: c.text ?? '',
                  starttime: c.start ?? 0,
                }));
              }
            }
          } catch {
            // Captions fallback failed — show the video without subtitles.
          }
        }

        if (!cancelled && lines.length > 0) {
          const synced: SubtitleSyncedLine[] = lines.map((l) => ({
            starttime: l.starttime,
            l2Line: l.line,
            l1Line: '',
          }));
          setSubtitleLines(synced);
          setSubtitleStartTimes(synced.map((l) => l.starttime));
        }
      } catch (err: any) {
        if (!cancelled) setError(localizedError(t, err, 'msg.video_unavailable'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [videoId, l2Code]);

  /** Last playhead the player polled into `currentTime`. Kept in a ref because
   *  a layout-branch change unmounts the player (see the resume effect below)
   *  and the new instance needs the time the old one had reached. */
  const lastTimeRef = useRef(0);
  const handleDuration = useCallback((d: number) => setDuration(d), []);
  const [ended, setEnded] = useState(false);
  const cancelNext = useCallback(() => setEnded(false), []);
  useEffect(() => { if (!isFocused) cancelNext(); }, [isFocused, cancelNext]);
  const handleStateChange = useCallback((state: string) => {
    setPaused(state !== 'playing');
    setEnded(state === 'ended');
  }, []);

  // ── Auto-pause: pause video when active subtitle line's duration elapses ──
  const autoPausedLineRef = useRef<number>(-1);

  // Reset paused-line tracker when the active line changes
  const activeLineIndex = useActiveLineIndex(subtitleStartTimes, currentTime);

  // The player samples the playhead every 125 ms while playing so a line can
  // switch on its cue, but publishing every sample re-renders this screen and
  // the transcript list eight times a second. `shouldPublishPlayhead` keeps
  // that private unless a cue is crossed, a rewind or pause happened, or the
  // shown value is already stale (progress bar, auto-pause, history). Karaoke
  // paints each word from `currentTime`, so it publishes more often.
  const publishedTimeRef = useRef(0);
  const handleTimeUpdate = useCallback((time: number) => {
    lastTimeRef.current = time;
    const publish = shouldPublishPlayhead(
      publishedTimeRef.current,
      time,
      subtitleStartTimes[activeLineIndex + 1],
      !paused,
      playback.karaokeMode ? KARAOKE_PUBLISH_INTERVAL : PLAYHEAD_PUBLISH_INTERVAL,
    );
    if (!publish) return;
    publishedTimeRef.current = time;
    setCurrentTime(time);
  }, [activeLineIndex, paused, playback.karaokeMode, subtitleStartTimes]);

  useEffect(() => {
    autoPausedLineRef.current = -1;
  }, [activeLineIndex]);

  useEffect(() => {
    if (!playback.autoPause || activeLineIndex < 0) return;
    if (autoPausedLineRef.current === activeLineIndex) return; // already paused this line

    const line = subtitleLines[activeLineIndex];
    if (!line) return;

    const lineDuration = subtitleStartTimes[activeLineIndex + 1]
      ? subtitleStartTimes[activeLineIndex + 1]! - line.starttime
      : 5;
    const elapsed = currentTime - line.starttime;

    if (lineDuration > 0 && elapsed >= lineDuration && !paused) {
      autoPausedLineRef.current = activeLineIndex;
      playerRef.current?.pause();
    }
  }, [currentTime, activeLineIndex, subtitleLines, subtitleStartTimes, playback.autoPause, paused]);

  const handlePauseToggle = useCallback(() => {
    if (paused) {
      playerRef.current?.play();
    } else {
      playerRef.current?.pause();
    }
    setPaused(!paused);
  }, [paused]);

  const handleRewind = useCallback(() => {
    playerRef.current?.seekTo(Math.max(0, currentTime - 2));
  }, [currentTime]);

  const handlePreviousLine = useCallback(() => {
    // Always seek to the previous line (the line before the currently active
    // one) — never to the start of the current line. `activeLineIndex` is the
    // currently active line; subtracting one jumps to the prior line. When
    // already on the first line (or before it) there is no previous line, so
    // fall back to a small rewind.
    const prevIndex = activeLineIndex - 1;
    if (prevIndex >= 0 && subtitleStartTimes[prevIndex] !== undefined) {
      playerRef.current?.seekTo(subtitleStartTimes[prevIndex]!);
    } else {
      playerRef.current?.seekTo(Math.max(0, currentTime - 3));
    }
  }, [currentTime, subtitleStartTimes, activeLineIndex]);

  const handleNextLine = useCallback(() => {
    for (let i = 0; i < subtitleStartTimes.length; i++) {
      if (subtitleStartTimes[i]! > currentTime + 0.5) {
        playerRef.current?.seekTo(subtitleStartTimes[i]!);
        return;
      }
    }
    playerRef.current?.seekTo(Math.min(duration, currentTime + 3));
  }, [currentTime, duration, subtitleStartTimes]);

  const pauseForWord = useCallback(() => playerRef.current?.pause(), []);
  const handleSeekToLine = useCallback((t: number) => {
    playerRef.current?.seekTo(t);
  }, []);

  const seekFromAi = useCallback((time: number) => {
    handleSeekToLine(time);
    setPanelTab('transcript');
  }, [handleSeekToLine]);

  const isSubtitles = playback.transcriptMode === 'subtitles';

  // ── Resume playback after the one remaining player remount ──
  // Rotation and the subtitles ⇄ transcript switch no longer unmount the player
  // (the render section below is ONE tree whose shape never changes). The one
  // remount left is leaving the screen: the player is only rendered while
  // focused — an unfocused watch screen must stop playing, and pausing the
  // YouTube iframe programmatically is not possible on iOS — so a fresh player
  // mounts on return and is cued to the last polled playhead here.
  const prevFocusedRef = useRef(isFocused);
  useEffect(() => {
    if (prevFocusedRef.current === isFocused) return;
    prevFocusedRef.current = isFocused;
    if (isFocused) return; // captured on the way OUT; used by the next mount
    const resumeAt = Math.floor(lastTimeRef.current);
    log('[LP Mobile] watch: screen blurred — stopped playback', { resumeAt });
    if (resumeAt > 1) setStartTime(resumeAt);
  }, [isFocused]);

  const handleTogglePanel = useCallback(() => {
    updatePlayback({ transcriptMode: isSubtitles ? 'transcript' : 'subtitles' });
  }, [updatePlayback, isSubtitles]);

  const handleToggleLike = useCallback(() => {
    if (video) void toggleLike(video);
  }, [toggleLike, video]);

  const liked = !!video && isLiked(l2Code, video);
  const likeDisabled = !isSignedIn || !video?.id;
  const openPlaylistDialog = useCallback(() => setPlaylistDialogOpen(true), []);
  // Save-to-playlist needs a loaded video, so disable it while metadata loads
  // (the dialog itself also no-ops on a null video).
  const playlistDisabled = !isSignedIn || !video;

  const v = video;

  // Play immediately with the URL's videoId (optimistic) so an imported video
  // starts before metadata/subs finish loading — SPEC "play immediately while
  // info/subs load" (web parity). The youtube_id rarely differs from the URL
  // id, so keying on the URL id first avoids a player destroy+recreate when
  // the API response arrives.
  const effectiveYoutubeId = video?.youtube_id ?? (typeof videoId === 'string' ? videoId : '');
  const feedbackVideo = !loading && !error && video?.youtube_id === videoId ? video : null;
  const feedbackControls = {
    suggestionButton: feedbackVideo && !feedbackVideo.id ? (
      <ReportVideo key={effectiveYoutubeId} id={effectiveYoutubeId} language={l2Code}
        suggestion={{ title: feedbackVideo.title ?? effectiveYoutubeId, channel_id: feedbackVideo.channel_id ?? undefined }} />
    ) : null,
    reportButton: feedbackVideo?.id ? (
      <ReportVideo key={effectiveYoutubeId} id={effectiveYoutubeId} language={l2Code} />
    ) : null,
  };

  const nextVideo = queueState.currentVideo?.youtube_id === effectiveYoutubeId
    ? queueState.queue[queueState.currentIndex + 1]
    : undefined;

  const playerElement = !isFocused ? null : (
    <YouTubePlayer
      ref={playerRef}
      youtubeId={effectiveYoutubeId}
      autoplay
      pollIntervalMs={125}
      startTime={startTime}
      onTimeUpdate={handleTimeUpdate}
      onDuration={handleDuration}
      onStateChange={handleStateChange}
      // Prevent the iframe from sizing to the full window in landscape —
      // it must fit the measured player column (SPEC-052 watch parity).
      containerWidth={playerContainerWidth || undefined}
      // SPEC-010 wide layout: contain-fit non-16:9 videos to the visible part
      // of the column. Only on widescreen (narrow keeps 16:9).
      aspectRatio={isWide ? v?.aspect_ratio : undefined}
      availableHeight={isWide ? (playerAvailHeight || undefined) : undefined}
    />
  );

  // Non-blocking status shown below the player while metadata/subs load, so
  // the player is never replaced by a full-screen spinner (SPEC-010 web
  // parity: loading/error surface below the player, never over it).
  const videoLoadStatus = (
    <View className="flex-row items-center justify-center gap-2 py-3">
      {error ? (
        <>
          <AlertCircle size={16} color={ICON_DESTRUCTIVE} />
          <Text className="text-sm text-destructive">{error}</Text>
        </>
      ) : (
        <>
          <ActivityIndicator size="small" color={ICON_MUTED} />
          <Text className="text-sm text-muted-foreground">{t('msg.loading')}</Text>
        </>
      )}
    </View>
  );

  // ── Shared pieces used by every layout ──
  const videoInfo = video ? (
    <View>
      <VideoMeta video={video} />
      {video.channel_id ? <View className="mt-4"><YouTubeChannelCard channelId={video.channel_id} /></View> : null}
    </View>
  ) : null;

  const transcriptPanel = (
    <TranscriptQueuePanel
      activeTab={panelTab}
      onTabChange={setPanelTab}
      transcript={loading ? (
        <View className="flex-1 justify-center">{videoLoadStatus}</View>
      ) : (
        <SubtitleDisplay
          lines={subtitleLines}
          activeLineIndex={activeLineIndex}
          currentTime={playback.karaokeMode ? currentTime : 0}
          tokenCache={tokenCache}
          tokenCacheLoaded={tokenCacheLoaded}
          notes={video?.notes}
          onWordPress={pauseForWord}
          onSeekToLine={handleSeekToLine}
          youtubeId={effectiveYoutubeId}
          videoTitle={video?.title}
        />
      )}
      queue={<VideoQueueList currentYoutubeId={effectiveYoutubeId} />}
      askAi={!loading && !error && (
        <KeyboardAwareScrollView className="flex-1" bottomOffset={16} keyboardShouldPersistTaps="handled">
          <VideoAskAiContent
            videoTitle={video?.title ?? ''}
            subtitleLines={subtitleLines}
            onSeek={seekFromAi}
            storageKey={`lp-ask-ai:video:${videoId}`}
          />
        </KeyboardAwareScrollView>
      )}
      info={isWide ? undefined : videoInfo}
    />
  );

  const subtitlesOverlay = isSubtitles && isWide;
  // Player column: one ScrollView in every layout. It scrolls only in wide
  // transcript mode (the contain-fitted player + control bar + info can exceed
  // the column, SPEC-052 web parity); elsewhere it is scroll-disabled and
  // content-sized, exactly like the plain View it replaces.
  const playerColumnScroll = isWide
    ? `min-w-0 flex-1${isSubtitles ? '' : ' px-4 py-6'}`
    : undefined;
  // The content view inside the ScrollView: it must fill the frame in the
  // landscape overlay layout (so the player wrapper is the full frame the band
  // anchors to) and stack the column in wide transcript mode.
  const playerContentClass = subtitlesOverlay
    ? 'flex-1'
    : (!isSubtitles && isWide ? 'space-y-4' : undefined);

  // ── ONE render tree for every layout ──
  // Rotation (isWide) and the subtitles ⇄ transcript switch used to select one
  // of three top-level branches, and each branch mounted the player somewhere
  // else in the tree — so the YouTube iframe was destroyed and reloaded on every
  // rotation/mode switch (the video jumped and the screen flashed black).
  // Now the tree SHAPE never changes: the flags only change styles and which
  // SIBLINGS render AFTER the player, so the player keeps its identity and
  // playback continues (SPEC-010 goals 5/6: "across mode/layout changes").
  //
  //   root → row container → player-column ScrollView → content view
  //        → player wrapper (ALWAYS the first child) → {player} + conditionals
  //
  // Anything added before the player wrapper would re-index it: add after.
  return (
    <View
      testID="watch-screen"
      accessibilityLabel={t('label.watch_screen')}
      className={`flex-1 ${subtitlesOverlay ? 'bg-black' : 'bg-background'}`}
    >
      {/* Row container — only wide transcript mode splits player | panel. */}
      <View className={`flex-1 min-h-0${!isSubtitles && isWide ? ' flex-row' : ''}`}>
        <ScrollView
          className={playerColumnScroll}
          // RN's ScrollView base style is flexGrow/flexShrink 1, i.e. it FILLS
          // its parent unless told otherwise. That is what the wide layouts and
          // narrow subtitles want (subtitles grow with content and the column
          // scrolls if it exceeds the viewport). Narrow transcript mode keeps
          // it content-sized or it would eat the transcript panel's height.
          style={isWide ? undefined : (isSubtitles ? { flex: 1 } : { flexGrow: 0, flexShrink: 0 })}
          contentContainerStyle={subtitlesOverlay ? { flexGrow: 1 } : undefined}
          scrollEnabled={(!isSubtitles && isWide) || (isSubtitles && !isWide)}
          alwaysBounceVertical={false}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          onLayout={(e) => {
            // The height the player contain-fits against: the full frame in the
            // landscape overlay, the visible column in wide transcript mode.
            const frameHeight = e.nativeEvent.layout.height;
            setPlayerAvailHeight(frameHeight);
            bandFrameHeightRef.current = frameHeight;
            if (bandTopRef.current !== null && bandHeightRef.current > 0) {
              const maxTop = Math.max(0, frameHeight - bandHeightRef.current);
              const nextTop = Math.min(maxTop, bandTopRef.current);
              bandTopRef.current = nextTop;
              setBandTop(nextTop);
            }
          }}
        >
          <View className={playerContentClass}>
            {/* ── Player — always the first child (see the tree note above) ── */}
            <View
              className={subtitlesOverlay ? 'relative flex-1' : undefined}
              onLayout={(e) => setPlayerContainerWidth(e.nativeEvent.layout.width)}
            >
              {playerElement}
              {/* Landscape subtitles: the overlay band floats on the frame. */}
              {subtitlesOverlay && (
                <View
                  {...bandPanResponder.panHandlers}
                  className={`absolute z-10 min-h-24 self-center rounded-xl bg-black/70 pb-2 ${bandTop === null ? 'bottom-0' : ''}`}
                  style={[
                    { alignSelf: 'center', maxWidth: Math.max(0, screenWidth - 64), width: 'auto' },
                    bandTop === null ? { bottom: 0 } : { top: bandTop },
                  ]}
                  onLayout={(e) => {
                    bandHeightRef.current = e.nativeEvent.layout.height;
                    bandLayoutTopRef.current = e.nativeEvent.layout.y;
                  }}
                >
                  <SubtitleDisplay
                    singleLine
                    overlay
                    lines={subtitleLines}
                    activeLineIndex={activeLineIndex}
                    currentTime={playback.karaokeMode ? currentTime : 0}
                    tokenCache={tokenCache}
                    tokenCacheLoaded={tokenCacheLoaded}
                    notes={video?.notes}
                    onWordPress={pauseForWord}
                    onSeekToLine={handleSeekToLine}
                    youtubeId={effectiveYoutubeId}
                    videoTitle={video?.title}
                  />
                  <View className="flex-row justify-center pb-2 pt-1">
                    <VideoControlBar
                      reduced
                      subtitlesBand
                      playerRef={playerRef}
                      currentTime={currentTime}
                      duration={duration}
                      paused={paused}
                      onPauseToggle={handlePauseToggle}
                      onPreviousLine={handlePreviousLine}
                      onNextLine={handleNextLine}
                      onPreviousVideo={playPrevious}
                      onNextVideo={playNext}
                      onTogglePanel={handleTogglePanel}
                      hasPreviousLine={activeLineIndex > 0}
                      hasNextLine={subtitleStartTimes.length > 0}
                      hasPreviousVideo={hasPrevious}
                      hasNextVideo={hasNext}
                      panelOpen={!isSubtitles}
                      liked={liked}
                      {...feedbackControls}
                      onToggleLike={handleToggleLike}
                      likeDisabled={likeDisabled}
                      onShare={shareVideo}
                      onSaveToPlaylist={openPlaylistDialog}
                      playlistDisabled={playlistDisabled}
                    />
                  </View>
                  {!video && videoLoadStatus}
                </View>
              )}
            </View>

            {/* Portrait subtitles: active line + controls in one band below the player. */}
            {isSubtitles && !isWide && (
              <View>
                {/* Single-line mode: the reduced control bar sits ABOVE the
                    subtitle and is centered horizontally (SPEC-010). */}
                <View className="flex-row justify-center px-2 py-1">
                  <VideoControlBar
                    reduced
                    playerRef={playerRef}
                    currentTime={currentTime}
                    duration={duration}
                    paused={paused}
                    onPauseToggle={handlePauseToggle}
                    onPreviousLine={handlePreviousLine}
                    onNextLine={handleNextLine}
                    onPreviousVideo={playPrevious}
                    onNextVideo={playNext}
                    onTogglePanel={handleTogglePanel}
                    hasPreviousLine={subtitleStartTimes.length > 0}
                    hasNextLine={subtitleStartTimes.length > 0}
                    hasPreviousVideo={hasPrevious}
                    hasNextVideo={hasNext}
                    panelOpen={!isSubtitles}
                    liked={liked}
                    {...feedbackControls}
                    onToggleLike={handleToggleLike}
                    likeDisabled={likeDisabled}
                    onShare={shareVideo}
                    onSaveToPlaylist={openPlaylistDialog}
                    playlistDisabled={playlistDisabled}
                  />
                </View>
                <SubtitleDisplay
                  singleLine
                  lines={subtitleLines}
                  activeLineIndex={activeLineIndex}
                  currentTime={playback.karaokeMode ? currentTime : 0}
                  tokenCache={tokenCache}
                  tokenCacheLoaded={tokenCacheLoaded}
                  notes={video?.notes}
                  onWordPress={pauseForWord}
                  onSeekToLine={handleSeekToLine}
                  youtubeId={effectiveYoutubeId}
                  videoTitle={video?.title}
                />
                {!video && videoLoadStatus}
              </View>
            )}

            {/* Transcript mode: the reduced LP control bar under the player. */}
            {!isSubtitles && (
              <View className={`flex-row justify-end ${isWide ? '' : 'px-2 py-1'}`}>
                <VideoControlBar
                  reduced
                  playerRef={playerRef}
                  currentTime={currentTime}
                  duration={duration}
                  paused={paused}
                  onPauseToggle={handlePauseToggle}
                  onPreviousLine={handlePreviousLine}
                  onNextLine={handleNextLine}
                  onPreviousVideo={playPrevious}
                  onNextVideo={playNext}
                  onTogglePanel={handleTogglePanel}
                  hasPreviousLine={subtitleStartTimes.length > 0}
                  hasNextLine={subtitleStartTimes.length > 0}
                  hasPreviousVideo={hasPrevious}
                  hasNextVideo={hasNext}
                  panelOpen={!isSubtitles}
                  liked={liked}
                  {...feedbackControls}
                  onToggleLike={handleToggleLike}
                  likeDisabled={likeDisabled}
                  onShare={shareVideo}
                  onSaveToPlaylist={openPlaylistDialog}
                  playlistDisabled={playlistDisabled}
                />
              </View>
            )}

            {!isSubtitles && error && videoLoadStatus}
            {/* Video info moves to the left column on wide screens (web parity). */}
            {!isSubtitles && isWide && videoInfo}
          </View>
        </ScrollView>

        {/* Transcript / queue panel — transcript mode only; the player column
            keeps its slot whether or not the panel renders. */}
        {!isSubtitles && (
          <View className={isWide ? 'min-h-0 w-[320px] border-l border-border' : 'min-h-0 flex-1'}>
            {transcriptPanel}
          </View>
        )}
      </View>

      {ended && isFocused && nextVideo && (
        <UpNextDialog key={nextVideo.youtube_id} video={nextVideo} onCancel={cancelNext} onNext={playNext} />
      )}

      {/* Add-to-playlist dialog */}
      <AddToPlaylistDialog
        open={playlistDialogOpen}
        onOpenChange={setPlaylistDialogOpen}
        video={video}
      />
    </View>
  );
}
