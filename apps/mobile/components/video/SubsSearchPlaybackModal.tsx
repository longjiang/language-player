import { ContextHelp } from '@/components/docs/ContextHelp';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Image, ScrollView, ActivityIndicator, useWindowDimensions, LayoutChangeEvent } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { Button, buttonTextClass } from '@/components/ui/button';
import * as Dialog from '@/components/ui/dialog';
import { useRouter } from 'expo-router';
import { useLanguage } from '@/contexts/LanguageContext';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { useActiveLineIndex } from '@/hooks/use-active-line-index';
import { log } from '@/lib/logger';
import { YouTubePlayer, type YouTubePlayerHandle } from '@/components/video/YouTubePlayer';
import { VideoControlBar } from '@/components/video/VideoControlBar';
import { SubtitleDisplay } from '@/components/video/SubtitleDisplay';
import { TranscriptQueuePanel } from '@/components/video/TranscriptQueuePanel';
import { SubsSearchRow, formatTime, youtubeThumbnail } from '@/components/video/SubsSearchRow';
import { X, Eye, Clock, Calendar, Play } from 'lucide-react-native';
import { ICON_MUTED } from '@/lib/theme-colors';
import type { SubtitleLine, SubsSearchVideo } from '@langplayer/shared';
import { findActiveLineIndex } from '@langplayer/shared';

/** Compact number label (e.g. "12K") with a plain fallback. */
function formatNumber(n: number | undefined, locale: string): string {
  if (!n) return '';
  try {
    return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
  } catch {
    return String(n);
  }
}

interface SubsSearchPlaybackModalProps {
  /** The queue of videos; the modal navigates prev/next through it. */
  videos: SubsSearchVideo[];
  /** Current video index, or null when closed. */
  index: number | null;
  /** Sets the current index; null closes the modal. */
  onIndexChange: (index: number | null) => void;
  /** Word forms to highlight in the subtitles (e.g. the search terms). */
  highlightTerms: string[];
  /** Never autoplay by default — videos are cued/paused at the match line. */
  autoplay?: boolean;
  /** Per-video subtitle-line provider (e.g. the full transcript once loaded).
   *  Defaults to the video's own subs_l2 range. */
  getLines?: (video: SubsSearchVideo) => SubtitleLine[];
  /** When provided, renders the "Load Full Subtitles" out-of-range notice. */
  onLoadFullSubtitles?: () => void;
  loadingFullSubs?: boolean;
  /** Auto-skip hook for embed failures (subs-search skips unavailable videos;
   *  the AI-examples modal omits it). */
  onVideoError?: (error: Error, info?: { messageKey: string; skippable: boolean }) => void;
}

/**
 * Shared subs-search-style playback modal — the mini player + controls +
 * subtitles surface opened by a subs-search result row and by the DeepSeek
 * "Examples from Videos" chips (web parity: same component, same behavior,
 * same modal). Rendered through the native Dialog portal so it always sizes
 * against the screen, even when the row lives inside the dictionary popup.
 *
 * Mirrors the watch page: singleline (line follower) | multiline (transcript |
 * queue | info tabs), wide screens show subtitles beside the player with the
 * video info below it, and the prev/next queue follows the passed `videos`
 * order.
 */
export function SubsSearchPlaybackModal({
  videos,
  index,
  onIndexChange,
  highlightTerms,
  autoplay = false,
  getLines,
  onLoadFullSubtitles,
  loadingFullSubs = false,
  onVideoError,
}: SubsSearchPlaybackModalProps) {
  const { l1Lang, l2Lang } = useLanguage();
  const t = useT();
  const router = useRouter();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const { isMd } = useResponsive();
  // Wide = landscape (width > height), matching the watch page's definition.
  // When wide + multiline, the modal shows subtitles beside the player and the
  // video info below it, like the watch page — inside the modal.
  const isWide = screenWidth > screenHeight;

  const currentVideo = index !== null ? (videos[index] ?? null) : null;
  // The line the search matched. The player is cued there (startTime), so it
  // is also the playhead the modal assumes until the embed reports its own.
  const matchLine = currentVideo?.subs_l2[currentVideo.matchLineIndex] ?? null;

  const playerRef = useRef<YouTubePlayerHandle>(null);
  const [containerWidth, setContainerWidth] = useState(screenWidth);
  // Playhead for the current open/video. The player reports its position only
  // after the iframe is ready and the cue seek lands (polled every 500ms), so
  // right after opening — or after prev/next — there is no real playhead yet.
  // A plain `currentTime` state started at 0 (or kept the previous video's
  // position), which the loaded-range check read as "before the subtitles"
  // and flashed the "Load Full Subtitles" notice until the first time update
  // (and the pause-on-out-of-range effect fired with it). Key the playhead to
  // the open/video and start it at the match-line cue, where the player is
  // about to be cued; `inRangeSeen` only latches once the player reports a
  // position that actually lands inside the loaded range, so a fresh embed's
  // not-yet-seeked placeholder can't trip the notice either.
  const playheadKey = `${index ?? 'closed'}:${currentVideo?.youtube_id ?? ''}`;
  const [playhead, setPlayhead] = useState({
    key: playheadKey,
    time: matchLine?.starttime ?? 0,
    reported: false,
    inRangeSeen: false,
  });
  if (playhead.key !== playheadKey) {
    setPlayhead({
      key: playheadKey,
      time: matchLine?.starttime ?? 0,
      reported: false,
      inRangeSeen: false,
    });
  }
  const currentTime = playhead.time;
  const [duration, setDuration] = useState(0);
  const [paused, setPaused] = useState(true);

  // Subtitle display mode: follow playback one line at a time (singleline), or
  // show the full transcript (multiline — transcript | queue | info tabs).
  // Mirrors the watch page's subtitles/transcript modes.
  const [subtitleMode, setSubtitleMode] = useState<'singleline' | 'multiline'>('singleline');

  const handleTimeUpdate = useCallback((time: number) => {
    setPlayhead((p) => p.key === playheadKey ? { ...p, time, reported: true } : p);
  }, [playheadKey]);
  const handleDuration = useCallback((d: number) => setDuration(d), []);
  const handleStateChange = useCallback((state: string) => {
    setPaused(state !== 'playing');
  }, []);
  const toggleSubtitleMode = useCallback(() => {
    setSubtitleMode((m) => (m === 'singleline' ? 'multiline' : 'singleline'));
  }, []);

  // Show the search-match line immediately, even before the video plays.
  const defaultSubtitleLine = matchLine
    ? { starttime: matchLine.starttime, l2Line: matchLine.line, l1Line: '' }
    : undefined;

  // The subtitle lines the player uses: the provider's lines (e.g. the full
  // transcript once loaded), otherwise the limited range from the search.
  const playerSubLines = useMemo(() => {
    if (!currentVideo) return [] as SubtitleLine[];
    return getLines ? getLines(currentVideo) : currentVideo.subs_l2;
  }, [currentVideo, getLines]);

  // Covered interval of the available lines (chronological), for the
  // out-of-range detection. Durations: explicit duration → gap to the next
  // line → 5s fallback for the last line.
  const subsCoverage = useMemo(() => {
    if (playerSubLines.length === 0) return null;
    const sorted = [...playerSubLines].sort((a, b) => a.starttime - b.starttime);
    const first = sorted[0]!.starttime;
    let lastEnd = -Infinity;
    for (let i = 0; i < sorted.length; i++) {
      const l = sorted[i]!;
      const next = sorted[i + 1];
      const dur = l.duration ?? (next ? next.starttime - l.starttime : 5);
      lastEnd = Math.max(lastEnd, l.starttime + dur);
    }
    return { first, lastEnd };
  }, [playerSubLines]);

  // Latch once a reported playhead lands inside the loaded range. A fresh
  // embed can report 0 for a poll before its cue/seek applies; only a report
  // that has been in range makes a later out-of-range position trustworthy,
  // so the notice cannot flash while the player seeks to the match line.
  useEffect(() => {
    if (!playhead.reported || playhead.inRangeSeen || !subsCoverage) return;
    if (currentTime >= subsCoverage.first - 0.3 && currentTime <= subsCoverage.lastEnd) {
      setPlayhead((p) => (p.inRangeSeen ? p : { ...p, inRangeSeen: true }));
    }
  }, [playhead.reported, playhead.inRangeSeen, currentTime, subsCoverage]);

  const isOutOfRange =
    playhead.inRangeSeen &&
    subsCoverage !== null &&
    (currentTime < subsCoverage.first - 0.3 || currentTime > subsCoverage.lastEnd);

  // Pause once when the playhead leaves the covered range (programmatic pause
  // is a no-op on iOS — the notice still appears).
  const wasInRangeRef = useRef(true);
  useEffect(() => {
    if (!isOutOfRange) {
      wasInRangeRef.current = true;
      return;
    }
    if (wasInRangeRef.current) {
      wasInRangeRef.current = false;
      log('[subsSearch] playhead left loaded subtitle range', {
        youtubeId: currentVideo?.youtube_id,
        currentTime,
        coverage: subsCoverage,
      });
      playerRef.current?.pause();
      setPaused(true);
    }
  }, [isOutOfRange, currentVideo?.youtube_id, currentTime, subsCoverage]);

  // Pre-parsed subtitle lines for SubtitleDisplay. Uses `playerSubLines` (the
  // full transcript once "Load Full Subtitles" runs, otherwise the limited
  // search range) so the loaded full subs flow straight into the display.
  const subtitleInitialLines = useMemo(() => {
    const lines = (playerSubLines ?? []).map((l) => ({
      starttime: l.starttime,
      l2Line: l.line,
      l1Line: '',
    }));
    // Sort by starttime ascending — SubtitleDisplay's active-index logic
    // iterates sequentially and breaks on the first line > currentTime, so
    // lines MUST be in chronological order (web parity, ARCH-004 §Caveats).
    lines.sort((a, b) => a.starttime - b.starttime);
    return lines;
  }, [playerSubLines]);

  // Compute active line index from currentTime
  const subtitleStartTimes = useMemo(
    () => subtitleInitialLines.map((l) => l.starttime),
    [subtitleInitialLines],
  );
  const activeLineIndex = useActiveLineIndex(subtitleStartTimes, currentTime);

  // ── Diagnostic logging (subs-search playback modal) ──
  // Confirms the subtitle data feeding the display + prev/next-line seeks and
  // the active-line computation, so the "no subtitles / wrong line / dead
  // controls" sync bug can be traced from Metro. Runs once per video open.
  useEffect(() => {
    if (!currentVideo) return;
    log('[subsSearch] playback modal video', {
      youtubeId: currentVideo.youtube_id,
      matchLineIndex: currentVideo.matchLineIndex,
      matchLineStart: matchLine?.starttime,
      subLineCount: playerSubLines.length,
      firstStart: playerSubLines[0]?.starttime,
      lastStart: playerSubLines[playerSubLines.length - 1]?.starttime,
      sorted: subtitleInitialLines.every((l, i) => i === 0 || subtitleInitialLines[i - 1]!.starttime <= l.starttime),
      activeLineIndex,
      currentTime,
      defaultSubtitleStart: defaultSubtitleLine?.starttime,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentVideo?.youtube_id, currentVideo?.matchLineIndex]);

  const goToPreviousVideo = useCallback(() => {
    if (index !== null && index > 0) onIndexChange(index - 1);
  }, [index, onIndexChange]);

  const goToNextVideo = useCallback(() => {
    if (index !== null && index < videos.length - 1) onIndexChange(index + 1);
  }, [index, videos.length, onIndexChange]);

  const goToPreviousLine = useCallback(() => {
    if (!currentVideo) return;
    const subs = currentVideo.subs_l2;
    // Always seek to the previous line (the line before the currently active
    // one) — never to the start of the current line.
    const prevIndex = findActiveLineIndex(subs.map((s) => s.starttime), currentTime) - 1;
    const prev = prevIndex >= 0 ? subs[prevIndex] : null;
    if (prev) {
      log('[subsSearch] prev line seek', { youtubeId: currentVideo.youtube_id, currentTime, target: prev.starttime });
      playerRef.current?.seekTo(prev.starttime);
    }
  }, [currentTime, currentVideo]);

  const goToNextLine = useCallback(() => {
    if (!currentVideo) return;
    const subs = currentVideo.subs_l2;
    for (let i = 0; i < subs.length; i++) {
      if (subs[i]!.starttime > currentTime + 0.3) {
        log('[subsSearch] next line seek', { youtubeId: currentVideo.youtube_id, currentTime, target: subs[i]!.starttime });
        playerRef.current?.seekTo(subs[i]!.starttime);
        return;
      }
    }
  }, [currentTime, currentVideo]);

  const hasPreviousLine = useMemo(() => {
    if (!currentVideo) return false;
    return findActiveLineIndex(currentVideo.subs_l2.map((l) => l.starttime), currentTime) > 0;
  }, [currentVideo, currentTime]);

  const hasNextLine = useMemo(() => {
    if (!currentVideo) return false;
    return currentVideo.subs_l2.some((l) => l.starttime > currentTime + 0.3);
  }, [currentVideo, currentTime]);

  // Lightweight current-video info (SubsSearchVideo has no likes/comments/
  // difficulty). Shown in the info tab (narrow) and below the player on wide
  // screens in multiline mode (watch-page layout).
  const videoInfoContent = currentVideo ? (
    <View className="gap-3">
      <Text className="text-base font-bold leading-tight text-foreground">
        {currentVideo.title}
      </Text>
      <View className="flex-row flex-wrap items-center gap-3">
        {currentVideo.views != null && (
          <View className="flex-row items-center gap-1">
            <Eye size={14} color={ICON_MUTED} />
            <Text className="text-sm text-muted-foreground">
              {t('label.views_count', { count: formatNumber(currentVideo.views, l1Lang.code) })}
            </Text>
          </View>
        )}
        {currentVideo.duration != null && (
          <View className="flex-row items-center gap-1">
            <Clock size={14} color={ICON_MUTED} />
            <Text className="text-sm text-muted-foreground">
              {formatTime(currentVideo.duration)}
            </Text>
          </View>
        )}
        {currentVideo.date && (
          <View className="flex-row items-center gap-1">
            <Calendar size={14} color={ICON_MUTED} />
            <Text className="text-sm text-muted-foreground">
              {new Date(currentVideo.date).toLocaleDateString(l1Lang.code)}
            </Text>
          </View>
        )}
      </View>
      <Button
        onPress={() => router.push(`/(tabs)/(media)/watch/${currentVideo.youtube_id}` as any)}
        variant="ghost"
        size="sm"
        className="mt-1 self-start"
        accessibilityRole="button"
      >
        <Play size={14} color={ICON_MUTED} />
        <Text className="text-xs font-medium text-foreground">{t('action.watch')}</Text>
      </Button>
    </View>
  ) : null;

  const content = currentVideo && index !== null ? (
    <View>
      {/* Header — video title + close */}
      <View className="flex-row items-center justify-between gap-2 border-b border-border px-4 py-3">
        <Text numberOfLines={1} className="min-w-0 flex-1 text-sm font-semibold text-foreground">
          {currentVideo.title}
        </Text>
        <ContextHelp article="vocab/subs-search" />
        <Dialog.Close accessibilityLabel={t('action.close')} className="rounded-full bg-muted p-2">
          <X size={16} color={ICON_MUTED} />
        </Dialog.Close>
      </View>

      {/* Player + controls + subtitles — the player lives in a stable tree
          position (the first flex child), so toggling singleline/multiline or
          wide/narrow never remounts the YouTube iframe. On wide screens in
          multiline mode, subtitles sit beside the player and the video info
          sits below it, like the watch page — but inside the modal. */}
      <View className={isWide && subtitleMode === 'multiline' ? 'flex-row min-h-0' : 'min-h-0'}>
        {/* Column 1 — player + controls (+ info below on wide multiline) */}
        <View className={isWide && subtitleMode === 'multiline' ? 'min-w-0 flex-1' : ''}>
          {/* Mini player */}
          <View
            className="w-full bg-black"
            style={{ aspectRatio: 16 / 9 }}
            onLayout={(e: LayoutChangeEvent) => setContainerWidth(e.nativeEvent.layout.width)}
          >
            <YouTubePlayer
              key={playheadKey}
              ref={playerRef}
              youtubeId={currentVideo.youtube_id}
              onTimeUpdate={handleTimeUpdate}
              onDuration={handleDuration}
              onStateChange={handleStateChange}
              onError={onVideoError}
              autoplay={autoplay}
              startTime={matchLine?.starttime}
              containerWidth={containerWidth}
            />
          </View>

          {/* Controls — centered; result count between prev/next line buttons;
              the panel toggle flips singleline ↔ multiline. */}
          <View className={`flex-row justify-center py-1${subtitleMode === 'multiline' ? ' border-b border-border' : ''}`}>
            <VideoControlBar
              reduced
              playerRef={playerRef}
              currentTime={currentTime}
              duration={duration}
              paused={paused}
              onPauseToggle={() => {}}
              onPreviousLine={goToPreviousLine}
              onNextLine={goToNextLine}
              onPreviousVideo={goToPreviousVideo}
              onNextVideo={goToNextVideo}
              onTogglePanel={toggleSubtitleMode}
              panelOpen={subtitleMode === 'multiline'}
              hasPreviousLine={hasPreviousLine}
              hasNextLine={hasNextLine}
              hasPreviousVideo={index > 0}
              hasNextVideo={index < videos.length - 1}
              videoCountText={t('msg.video_n_of_total', {
                n: index + 1,
                total: videos.length,
              })}
            />
          </View>

          {/* Video info below the player on wide multiline (watch page) */}
          {isWide && subtitleMode === 'multiline' && (
            <View className="px-4 py-3">{videoInfoContent}</View>
          )}

          {/* Out-of-range notice — the playhead left the loaded subtitle
              range (shown in both singleline and multiline modes). */}
          {isOutOfRange && onLoadFullSubtitles && (
            <View className="flex-row items-center justify-between gap-2 border-b border-border bg-amber-50 px-3 py-2 dark:bg-amber-950">
              <Text className="flex-1 text-xs text-amber-700 dark:text-amber-300">
                {t('msg.subs_out_of_range')}
              </Text>
              <Button
                onPress={onLoadFullSubtitles}
                disabled={loadingFullSubs}
                variant="default"
                size="sm"
                className="shrink-0"
                accessibilityRole="button"
              >
                <Text className={buttonTextClass('default')}>
                  {loadingFullSubs ? t('msg.loading') : t('action.load_full_subtitles')}
                </Text>
              </Button>
            </View>
          )}
        </View>

        {/* Column 2 — subtitles: singleline line-follower, or multiline
            tabbed sidebar (transcript | queue | info). On wide multiline the
            info tab is dropped (info lives below the player). Remount on mode
            change so the sidebar starts on the transcript tab, like the watch
            page's sidebar remount. */}
        <View
          className={
            isWide && subtitleMode === 'multiline'
              ? 'min-h-0 w-[320px] border-l border-border'
              : subtitleMode === 'singleline'
                ? // Single-line band: must keep its own height. `min-h-0 flex-1`
                  // collapses to 0 here (the content-sized parent gives it no
                  // grow space), so the band overflows the card's
                  // overflow-hidden clip and the subtitle is invisible.
                  'min-h-32'
                : // Narrow multiline: keep this column content-sized (NOT
                  // `min-h-0 flex-1`) for the same reason as the single-line
                  // band — the content-sized card gives a flex-1 child no grow
                  // space, so it collapses to 0 and the fixed-height transcript
                  // wrapper below overflows the card's overflow-hidden clip,
                  // making the multiline subs invisible on narrow screens
                  // (iPad portrait). Content-sized, the wrapper's explicit
                  // height (min(40% of the screen, 320)) makes the card grow
                  // to include the panel — multiline subs below the video,
                  // matching apps/web.
                  'min-h-0'
          }
        >
          {subtitleMode === 'singleline' ? (
            // No horizontal padding: the single-line subtitle spans the same
            // width as the video above it. Text renders at 1× the user zoom
            // (singleline elsewhere keeps the 1.33× band scale).
            <View className="w-full">
              <SubtitleDisplay
                singleLine
                singleLineScroll
                singlelineTextScale={1}
                lines={subtitleInitialLines}
                activeLineIndex={activeLineIndex}
                currentTime={currentTime}
                highlightTerms={highlightTerms}
                notes={currentVideo?.notes}
                defaultLine={defaultSubtitleLine}
                onSeekToLine={(t) => playerRef.current?.seekTo(t)}
                youtubeId={currentVideo?.youtube_id}
                videoTitle={currentVideo?.title}
              />
            </View>
          ) : (
            <View
              style={
                isWide && subtitleMode === 'multiline'
                  ? undefined
                  : { height: Math.min(screenHeight * 0.4, 320) }
              }
              className={isWide && subtitleMode === 'multiline' ? 'flex-1' : ''}
              onLayout={(e) => {
                // Diagnostic: confirms the narrow multiline panel has a real
                // (non-collapsed) height inside the modal card (SPEC-082 Task
                // 15 — multiline subs below the video on narrow screens).
                log('[subsSearch] multiline panel layout', {
                  youtubeId: currentVideo?.youtube_id,
                  isWide,
                  width: Math.round(e.nativeEvent.layout.width),
                  height: Math.round(e.nativeEvent.layout.height),
                  requestedHeight: isWide && subtitleMode === 'multiline' ? undefined : Math.min(screenHeight * 0.4, 320),
                });
              }}
            >
              <TranscriptQueuePanel
                key={subtitleMode}
                transcript={
                  <SubtitleDisplay
                    lines={subtitleInitialLines}
                    activeLineIndex={activeLineIndex}
                    currentTime={currentTime}
                    highlightTerms={highlightTerms}
                    notes={currentVideo?.notes}
                    defaultLine={defaultSubtitleLine}
                    onSeekToLine={(t) => playerRef.current?.seekTo(t)}
                    youtubeId={currentVideo?.youtube_id}
                    videoTitle={currentVideo?.title}
                  />
                }
                queue={
                  <ScrollView className="flex-1">
                    {videos.map((v, i) => {
                      const ml = v.subs_l2[v.matchLineIndex];
                      const isActive = i === index;
                      return (
                        <Pressable
                          key={v.id}
                          onPress={() => onIndexChange(i)}
                          className={`mb-1.5 flex-row items-center gap-2 rounded-lg p-1.5 ${isActive ? 'bg-primary/5' : ''}`}
                        >
                          <View className="h-9 w-16 overflow-hidden rounded bg-muted">
                            <Image
                              source={{ uri: youtubeThumbnail(v.youtube_id) }}
                              className="h-full w-full"
                              resizeMode="cover"
                            />
                          </View>
                          <View className="min-w-0 flex-1">
                            <Text className="text-xs font-medium text-foreground" numberOfLines={1}>
                              {v.title}
                            </Text>
                            <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                              {ml?.line}
                            </Text>
                          </View>
                          {ml && (
                            <Text className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                              {formatTime(ml.starttime)}
                            </Text>
                          )}
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                }
                info={isWide && subtitleMode === 'multiline' ? undefined : videoInfoContent}
              />
            </View>
          )}
        </View>
      </View>
    </View>
  ) : null;

  return (
    <Dialog.Root open={index !== null} onOpenChange={(v) => { if (!v) onIndexChange(null); }}>
      <Dialog.Portal>
        {isMd ? (
          // pointerEvents="auto": explicit so this dialog stays interactive
          // when opened from inside another dialog (e.g. the dictionary popup
          // bottom sheet) — the popup's sheet must never swallow touches.
          <View pointerEvents="auto" className="absolute inset-0 items-center justify-center px-4">
            <View
              className={`w-full overflow-hidden rounded-xl border border-border bg-background ${
                isWide && subtitleMode === 'multiline' ? 'max-w-4xl' : 'max-w-2xl'
              }`}
              style={{
                // Inline shadow — see NavBar workaround for the css-interop crash.
                shadowColor: ICON_MUTED,
                shadowOpacity: 0.3,
                shadowRadius: 8,
                shadowOffset: { width: 0, height: 4 },
                elevation: 8,
              }}
            >
              {content}
            </View>
          </View>
        ) : (
          <Dialog.SheetContent className="max-h-[90%]">
            {content}
          </Dialog.SheetContent>
        )}
      </Dialog.Portal>
    </Dialog.Root>
  );
}
