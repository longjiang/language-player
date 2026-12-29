'use client';
import { webVideoContext } from '@/lib/saved-source-navigation';

import styles from './transcript.module.css';
import { useEffect, useLayoutEffect, useState, useMemo, useRef, useCallback, memo, type ReactNode, type CSSProperties } from 'react';
import ReactMarkdown from 'react-markdown';
import { useLanguage } from '@/providers/language-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { useT } from '@/hooks/use-t';
import { useTranslationOwner } from '@/hooks/use-translation-owner';
import { useSubtitleTranslation, boundedVideoSubtitleLines, isLineInTranslationLookahead } from '@/hooks/use-subtitle-translation';
import { useCaptionNormalization } from '@/hooks/use-caption-normalization';
import { useTranscriptAutoScroll } from '@/hooks/use-transcript-auto-scroll';
import { useTranscriptWindow } from '@/hooks/use-transcript-window';
import { TokenizedText } from '@/components/tokenized-text';
import { ProBanner } from '@/components/pro-banner';
import { TextActionMenu } from '@/components/text-action-menu';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { canSeekTranscriptRow } from './transcript-seek';
import { isReaderTapSuppressed } from '@/lib/reader-tap-guard';
import { log } from '@/lib/logger';
import { HIGHLIGHT_CLASS } from '@/lib/highlight';
import { useTextScale } from '@/hooks/use-text-scale';
import { useSubscriptionContext } from '@/providers/subscription-provider';
import type { SubtitleLine, VideoNote } from '@langplayer/shared';
import type { TokenCache } from '@langplayer/shared';
import { darkSemantic, findActiveLineIndex } from '@langplayer/shared';
import { baseCode, isRTL } from '@/lib/language-data';
import {
  syncLines,
  stripSubtitleDurationPrefix,
  extractSubtitleDuration,
  type SyncedLine,
} from '@/lib/subtitle-csv';
import {
  ChevronLeft,
  ChevronRight,
  SkipBack,
  SkipForward,
  PanelRightOpen,
  Heart,
  Bookmark,
} from 'lucide-react';

/** Karaoke lead: bias the highlight slightly ahead of the caption clock, since
 *  caption start times often trail the audio by a few hundred milliseconds. */
const KARAOKE_LEAD_SECONDS = 0.15;
/** ADR-0034: free users see the first 10 transcript lines. */
const FREE_TRANSCRIPT_LINES = 10;
/** Single-line subtitles render at 1.33× the user's zoom; multiline transcript
 *  rows at 1× (SPEC-051 §Target behavior). */
const SINGLELINE_TEXT_SCALE = 1.33;

/** Measuring only mounted interactive rows preserves their shell's minimum
 * height after unloading. No per-row hooks exist on off-viewport shells. */
function MeasuredTranscriptContent({ index, rememberHeight, children }: {
  index: number;
  rememberHeight: (index: number, height: number) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = ref.current?.parentElement;
    if (!row) return;
    const measure = () => rememberHeight(index, row.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [index, rememberHeight]);
  return <div ref={ref} data-transcript-interactive>{children}</div>;
}

/** Cheap scroll and search geometry. No token/menu/speech hooks until visible. */
const TranscriptShell = memo(function TranscriptShell({ source, translation, l2Code, l1Code, sourceSize, showTranslation }: {
  source: string;
  translation: string;
  l2Code: string;
  l1Code: string;
  sourceSize: number;
  showTranslation: boolean;
}) {
  return (
    <div className="flex items-start gap-3" data-transcript-shell>
      <div className={showTranslation ? styles.columns : 'flex-1 min-w-0'}>
        <div className="min-w-0 text-foreground/80" lang={l2Code} dir={isRTL(l2Code) ? 'rtl' : 'ltr'}
          style={{ fontSize: `${sourceSize}rem`, lineHeight: 1.625 }}>{source}</div>
        {showTranslation && translation && <div lang={l1Code} dir={isRTL(l1Code) ? 'rtl' : 'ltr'}
          className="text-xs leading-relaxed text-muted-foreground whitespace-pre-line">{translation.replace(/\*\*/g, '')}</div>}
      </div>
      <div aria-hidden="true" className="w-6 shrink-0" />
    </div>
  );
});

/** Memoized shell: playback clock updates only active/nearby interactive rows.
 * The index remains mounted for existing auto-scroll and direct seeking. */
const TranscriptRow = memo(function TranscriptRow({ index, source, translation, l2Code, l1Code, sourceSize,
  showTranslation, active, watchPage, hydrated, previousHeight, starttime, onSeek, children }: {
  index: number; source: string; translation: string; l2Code: string; l1Code: string;
  sourceSize: number; showTranslation: boolean; active: boolean; watchPage: boolean; hydrated: boolean;
  previousHeight?: number; starttime: number; onSeek?: (time: number) => void; children?: ReactNode;
}) {
  return <div data-subtitle-index={index}
    aria-current={watchPage && active ? 'time' : undefined}
    style={hydrated ? undefined : { minHeight: previousHeight }}
    onClick={event => { if (canSeekTranscriptRow(event.currentTarget)) onSeek?.(starttime); }}
    className={`cursor-pointer rounded-lg px-3 py-2 transition-colors ${active ? 'bg-primary/10 ring-1 ring-primary/20' : 'hover:bg-muted/50'}`}>
    {hydrated ? children : <TranscriptShell source={source} translation={translation} l2Code={l2Code}
      l1Code={l1Code} sourceSize={sourceSize} showTranslation={showTranslation} />}
  </div>;
});

interface SubtitleDisplayProps {
  watch?: import('@langplayer/utils').WatchTrack;
  showLimit?: boolean;
  youtubeId?: string;
  currentTime: number;
  /** Video title for word-saving context */
  videoTitle?: string;
  /** Video annotations referenced by `[n]` markers in the subtitle lines
   *  (SPEC-093). TokenizedText uses these to render note badges. */
  notes?: VideoNote[];
  /** Pre-computed token cache from /lemmatize-video-normalized */
  tokenCache?: TokenCache;
  /** Whether the token cache has finished loading. When false, TokenizedText
   *  shows plain text and waits — no per-line API calls. */
  tokenCacheLoaded?: boolean;
  /** Called with the array of start times for prev/next line navigation */
  onLinesLoaded?: (startTimes: number[]) => void;
  /** Called when user clicks a subtitle line (outside a word) */
  onSeekToLine?: (starttime: number) => void;
  /** Ref to the scrollable container — when provided, scrolling only happens when line leaves view */
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>;
  /** Pre-loaded subtitle lines — if provided, skips the subtitles API fetch */
  initialLines?: SyncedLine[];
  /** True when the transcript is YouTube auto-generated (ASR) — enables
   *  progressive SPEC-029 caption normalization (raw-first, then cleaned in
   *  chunks near the playhead). */
  isGenerated?: boolean;
  /** Sparse overlay of cleaned caption text (index → text, undefined = still
   *  raw). When provided, normalization is owned by the parent and this
   *  component only applies the overlay. */
  normalizedOverlay?: (string | null | undefined)[];
  /** Display mode: 'multiline' (default) shows all lines; 'singleline' shows only the active line ± contextLines. */
  mode?: 'multiline' | 'singleline';
  /** In singleline mode, how many context lines to show before and after the active line. Default: 0. */
  contextLines?: number;
  /** Word forms to highlight in the displayed text (e.g. search terms from subs-search). */
  highlightTerms?: string[];
  /** In singleline mode, shown until playback reaches the first line (e.g. the subs-search match line). */
  defaultLine?: SubtitleLine | null;
  /** Singleline text scale — 1.33× by default (SPEC-051), but callers that
   *  show the single line in a compact surface (e.g. the subs-search playback
   *  modal) can pass 1 to keep the text at the user's zoom scale. */
  singlelineTextScale?: number;
  /** Called when autoPause triggers — the current subtitle line has finished. */
  onPauseLine?: () => void;
  /** Called with translation progress. `null` = not translating. */
  onTranslationProgress?: (text: string | null) => void;
  /** Band mode: render as the subtitles-mode band (control row + active single
   *  line), the watch page's subtitles display. Uses `initialLines` directly
   *  (SyncedLine[], with embedded L1) — no fetch, no client translation. */
  band?: boolean;
  /** Band styling: overlay on the player (wide) vs solid band below (narrow). */
  overlay?: boolean;
  /** Band: previous/next video availability + handlers. */
  hasPrevVideo?: boolean;
  hasNextVideo?: boolean;
  onPrevVideo?: () => void;
  onNextVideo?: () => void;
  /** Band: switch back to the multiline transcript. */
  onSwitchToTranscriptMode?: () => void;
  /** Band: like + save-to-playlist actions. */
  liked?: boolean;
  reportButton?: React.ReactNode;
  suggestionButton?: React.ReactNode;
  onToggleLike?: () => void;
  likeDisabled?: boolean;
  onSaveToPlaylist?: () => void;
  playlistDisabled?: boolean;
}

/** First search form that appears in this line — sent as the server-side
 *  highlight term so the emphasis lands on the right word in the translation. */
function firstMatchingForm(line: string, terms: string[] | undefined): string | undefined {
  if (!terms?.length) return undefined;
  const lower = line.toLowerCase();
  return terms
    .map((f) => f.trim())
    .filter(Boolean)
    .find((f) => lower.includes(f.toLowerCase()));
}

export function SubtitleDisplay({ watch, showLimit, youtubeId, currentTime, videoTitle, notes, tokenCache, tokenCacheLoaded, onLinesLoaded, onSeekToLine, scrollContainerRef, initialLines, isGenerated, normalizedOverlay, mode = 'multiline', contextLines = 1, highlightTerms, defaultLine, singlelineTextScale = SINGLELINE_TEXT_SCALE, onPauseLine, onTranslationProgress, band = false, overlay = true, hasPrevVideo, hasNextVideo, onPrevVideo, onNextVideo, onSwitchToTranscriptMode, liked = false, suggestionButton, reportButton, onToggleLike, likeDisabled = false, onSaveToPlaylist, playlistDisabled = false }: SubtitleDisplayProps) {
  const { l1, l2 } = useLanguage();
  const { display, playback, getL2 } = useSettingsContext();
  const { isPro } = useSubscriptionContext();
  const owner=useTranslationOwner();
  // Scale the design sizes by the user's text-size setting (zoom index 0 = 1×).
  const textZoomFactor = useTextScale();
  const t = useT();
  const l2Code = baseCode(l2.code);
  const l1Code = baseCode(l1.code);
  const [fetchedLines, setL2Lines] = useState<SubtitleLine[]>([]);
  // Normalization repaints the band but must not restart canonical translation.
  const sourceLines = watch?.lines ?? initialLines;
  const rawL2Lines = useMemo(() => sourceLines?.map(l => ({
    line: stripSubtitleDurationPrefix(l.l2Line),
    starttime: l.starttime,
    duration: extractSubtitleDuration(l),
  })) ?? fetchedLines, [sourceLines, fetchedLines]);
  const l2Lines=useMemo(()=>boundedVideoSubtitleLines(rawL2Lines,isPro),[rawL2Lines,isPro]);
  const [fetchedIsGenerated, setFetchedIsGenerated] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const isSingleline = mode === 'singleline';
  // Translation lines are PER-L2 (`l2[code].display.translation`).
  const showTranslation = !!owner&&getL2(l2Code).display.translation;

  useEffect(() => {
    if (initialLines) {
      onLinesLoaded?.(initialLines.map(l => l.starttime));
      return;
    }
    // In singleline/band mode, initialLines is required — don't fetch
    if (isSingleline || band) return;
    if (!youtubeId) return;
    setFetchedIsGenerated(false);
    const fetchSubtitles = async () => {
      // clean_generated=0 keeps auto-generated captions raw so normalization
      // can run progressively on the client (SPEC-029).
      const res = await fetch(`/api/videos/${youtubeId}/subtitles?l2=${l2Code}&l1=${l1Code}&clean_generated=0`);
      if (!res.ok) return;
      const data = await res.json();
      setFetchedIsGenerated(data?.isGenerated === true);
      const lines = data.lines?.map((l: SyncedLine) => ({
        line: stripSubtitleDurationPrefix(l.l2Line ?? ''),
        starttime: l.starttime,
        duration: extractSubtitleDuration(l),
      })) ?? [];
      setL2Lines(lines);
      onLinesLoaded?.(lines.map((l: SubtitleLine) => l.starttime));
    };
    fetchSubtitles().catch(() => {});
  }, [youtubeId, l2Code, l1Code, initialLines, isSingleline]);

  const lineHighlightForms = useMemo(
    () => l2Lines.map((l) => firstMatchingForm(l.line, highlightTerms)),
    [l2Lines, highlightTerms],
  );

  // The watch-page band receives the same raw subtitle payload as the
  // transcript. Some payloads include an embedded L1 line, while others only
  // include L2 text and rely on the client translation path. Keep the fast
  // embedded value when present, but enable the lazy translator for the latter
  // so single-line subtitles do not silently lose their translation.
  const bandNeedsTranslation = band && (initialLines ?? []).some((line) => !line.l1Line?.trim());

  // ── Progressive caption normalization (SPEC-029) ──
  // Only auto-generated transcripts are normalized, and only when the parent
  // hasn't already taken ownership by passing a normalizedOverlay (e.g. the
  // watch page, which also feeds the subtitles-mode band).
  const effectiveIsGenerated = isGenerated ?? fetchedIsGenerated;
  const { normalizedLines: ownNormalizedLines } = useCaptionNormalization({
    youtubeId,
    l2Code,
    lines: l2Lines,
    enabled: !normalizedOverlay && effectiveIsGenerated && !!youtubeId && l2Lines.length > 0,
    activeIndex,
  });
  const captionOverlay = normalizedOverlay ?? ownNormalizedLines;

  // Raw lines with the cleaned overlay swapped in. Identity is preserved when
  // nothing changed so dependent memos don't churn.
  const effectiveL2Lines = useMemo(() => {
    if (!captionOverlay || captionOverlay.length === 0) return l2Lines;
    let changed = false;
    const merged = l2Lines.map((l, i) => {
      const cleaned = captionOverlay[i];
      if (cleaned && cleaned !== l.line) {
        changed = true;
        return { ...l, line: cleaned };
      }
      return l;
    });
    return changed ? merged : l2Lines;
  }, [l2Lines, captionOverlay]);

  const { translatedLines, loading: translating, progress, error, retry } = useSubtitleTranslation(
    l2Lines,
    l1.code,
    l2Code,
    showTranslation && (!band || bandNeedsTranslation),
    activeIndex,
    lineHighlightForms,
    watch,
  );

  const syncedLines = useMemo(() => {
    // translatedLines is a sparse array from the lazy translation hook —
    // untranslated positions are undefined. Filter before passing to syncLines.
    const validTranslated = translatedLines.filter((l): l is SubtitleLine => l != null);
    if (validTranslated.length > 0) {
      return syncLines(validTranslated, effectiveL2Lines);
    }
    return effectiveL2Lines.map((l) => ({ starttime: l.starttime, duration: l.duration, l1Line: '', l2Line: l.line }));
  }, [effectiveL2Lines, translatedLines]);

  const syncedStartTimes = useMemo(() => syncedLines.map(l => l.starttime), [syncedLines]);
  useEffect(() => {
    setActiveIndex(findActiveLineIndex(syncedStartTimes, currentTime));
  }, [currentTime, syncedStartTimes]);

  // Auto-scroll to active line.
  // When smoothScroll is OFF: uses browser scrollIntoView (original behavior).
  // When smoothScroll is ON: throttled, eased RAF animation that centers the active line.
  const listRef = useRef<HTMLDivElement>(null);
  const rowCount = isPro ? syncedLines.length : Math.min(syncedLines.length, FREE_TRANSCRIPT_LINES);
  const transcriptWindow = useTranscriptWindow(listRef, scrollContainerRef, rowCount, youtubeId,
    !band && !isSingleline && rowCount > 40);
  useTranscriptAutoScroll({
    activeIndex,
    listRef,
    scrollContainerRef,
    smoothScrollEnabled: playback.smoothScroll,
  });

  // ── Auto-pause ─────────────────────────────────────────────────────────
  const autoPausedRef = useRef<number>(-1);

  // Reset paused-line tracker when the active line changes
  useEffect(() => {
    autoPausedRef.current = -1;
  }, [activeIndex]);

  // Fire onPauseLine when the active line's duration elapses
  useEffect(() => {
    if (!playback.autoPause || activeIndex < 0) return;
    if (autoPausedRef.current === activeIndex) return; // already paused this line

    const line = syncedLines[activeIndex];
    if (!line) return;

    const lineDuration = line.duration
      ?? (syncedLines[activeIndex + 1] ? syncedLines[activeIndex + 1]!.starttime - line.starttime : 5);
    const elapsed = currentTime - line.starttime;

    if (lineDuration > 0 && elapsed >= lineDuration) {
      autoPausedRef.current = activeIndex;
      onPauseLine?.();
    }
  }, [currentTime, activeIndex, syncedLines, playback.autoPause, onPauseLine]);

  // Report translation progress to parent
  useEffect(() => {
    if (translating) {
      onTranslationProgress?.(`${t('subtitle.translating')} ${progress}/${l2Lines.length}`);
    } else {
      onTranslationProgress?.(null);
    }
  }, [translating, progress, l2Lines.length, onTranslationProgress, t]);

  // ── Band mode (subtitles-mode band) ──
  // The band reads initialLines directly (SyncedLine[], API-embedded L1), the
  // same data the old SubtitlesModeBand received — no client translation.
  const bandLines = useMemo(()=>boundedVideoSubtitleLines(initialLines??[],isPro),[initialLines,isPro]);
  const bandActiveIndex = useMemo(() => {
    if (bandLines.length === 0) return -1;
    let idx = 0;
    for (let i = 1; i < bandLines.length; i++) {
      if (bandLines[i]!.starttime <= currentTime) idx = i;
      else break;
    }
    return idx;
  }, [currentTime, bandLines]);
  const bandActiveLine = bandActiveIndex >= 0 ? bandLines[bandActiveIndex] : null;
  const bandKaraokeProgress = useMemo(() => {
    if (!playback.karaokeMode || !bandActiveLine) return undefined;
    const nextLine = bandLines[bandActiveIndex + 1];
    const duration = bandActiveLine.duration
      ?? (nextLine ? nextLine.starttime - bandActiveLine.starttime : 5);
    if (duration <= 0) return 0;
    return Math.min(1, Math.max(0, (currentTime - bandActiveLine.starttime + KARAOKE_LEAD_SECONDS) / duration));
  }, [playback.karaokeMode, bandActiveLine, bandActiveIndex, bandLines, currentTime]);
  const bandIsFirstLine = bandActiveIndex <= 0;
  const bandIsLastLine = bandActiveIndex >= bandLines.length - 1;
  const bandRef = useRef<HTMLDivElement>(null);
  const bandTopRef = useRef<number | null>(null);
  const bandDragRef = useRef({
    active: false,
    didDrag: false,
    startY: 0,
    startTop: 0,
  });
  const [bandTop, setBandTop] = useState<number | null>(null);

  const handleBandPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as Element;
    if (target.closest('button, a, input, select, textarea, [role="button"]')) return;

    const bandElement = bandRef.current;
    const frameElement = bandElement?.parentElement;
    if (!bandElement || !frameElement) return;

    const bandRect = bandElement.getBoundingClientRect();
    const frameRect = frameElement.getBoundingClientRect();
    bandDragRef.current = {
      active: true,
      didDrag: false,
      startY: e.clientY,
      startTop: bandTopRef.current ?? bandRect.top - frameRect.top,
    };
    // NOTE: do NOT capture the pointer here. Capturing on pointerdown retargets
    // the subsequent `click` to the band container, so a plain tap on a
    // tokenized word never reaches the token's onClick and the dictionary popup
    // won't open. Capture only once a real drag move (>3px) begins — see
    // handleBandPointerMove.
  }, []);

  const handleBandPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const drag = bandDragRef.current;
    if (!drag.active) return;

    const bandElement = bandRef.current;
    const frameElement = bandElement?.parentElement;
    if (!bandElement || !frameElement) return;

    const deltaY = e.clientY - drag.startY;
    if (!drag.didDrag && Math.abs(deltaY) > 3) {
      // A real drag has begun: commit and capture the pointer so tracking
      // continues even if the pointer leaves the band mid-drag.
      drag.didDrag = true;
      bandElement.setPointerCapture(e.pointerId);
    }
    if (!drag.didDrag) return;

    const frameRect = frameElement.getBoundingClientRect();
    const bandHeight = bandElement.getBoundingClientRect().height;
    const maxTop = Math.max(0, frameRect.height - bandHeight);
    const nextTop = Math.min(maxTop, Math.max(0, drag.startTop + deltaY));
    bandTopRef.current = nextTop;
    setBandTop(nextTop);
  }, []);

  const handleBandPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (bandDragRef.current.active && bandRef.current?.hasPointerCapture(e.pointerId)) {
      bandRef.current.releasePointerCapture(e.pointerId);
    }
    bandDragRef.current.active = false;
  }, []);

  const handleBandClickCapture = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (bandDragRef.current.didDrag) {
      e.preventDefault();
      e.stopPropagation();
      bandDragRef.current.didDrag = false;
    }
  }, []);
  const handleBandPrevLine = useCallback(() => {
    if (bandIsFirstLine) return;
    const prev = bandLines[bandActiveIndex - 1];
    if (prev) onSeekToLine?.(prev.starttime);
  }, [bandActiveIndex, bandLines, onSeekToLine, bandIsFirstLine]);
  const handleBandNextLine = useCallback(() => {
    if (bandIsLastLine) return;
    const next = bandLines[bandActiveIndex + 1];
    if (next) onSeekToLine?.(next.starttime);
  }, [bandActiveIndex, bandLines, onSeekToLine, bandIsLastLine]);
  const handleBandRowClick = useCallback(
    (e: React.MouseEvent) => {
      // A dismissing dictionary-popup Dialog (Radix portal) can re-target its
      // click onto whatever is under the pointer as the overlay unmounts. When
      // that lands on the band row, the "tap empty space to rewind" rule below
      // fires and replays the current line. Suppress it: closing the popup
      // must never affect playback (isReaderTapSuppressed is true while a
      // dialog overlay is mounted and for a short window after it closes).
      if (isReaderTapSuppressed()) {
        log('subtitle band row click suppressed (dictionary dialog dismissal)');
        return;
      }
      if (bandActiveLine && e.target === e.currentTarget) {
        onSeekToLine?.(bandActiveLine.starttime);
      }
    },
    [bandActiveLine, onSeekToLine],
  );

  if (band) {
    const containerClass = overlay
      ? 'absolute left-1/2 z-10 w-max max-w-[calc(100%-4rem)] -translate-x-1/2 bg-black/70 backdrop-blur-sm rounded-xl px-4'
      : 'rounded-xl bg-card border border-border';
    const btnColorClass = overlay
      ? 'text-primary-foreground hover:text-primary-foreground hover:bg-primary-foreground/10'
      : 'text-muted-foreground hover:text-foreground';
    const textClass = overlay ? 'text-primary-foreground' : 'text-foreground';
    const transClass = overlay ? 'text-primary-foreground/80' : 'text-muted-foreground';
    const placeholderClass = overlay ? 'text-primary-foreground/70' : 'text-muted-foreground';
    const bandActiveText = bandActiveLine ? stripSubtitleDurationPrefix(bandActiveLine.l2Line) : '';
    const bandActiveTranslation = bandActiveLine?.l1Line || translatedLines[bandActiveIndex]?.line || '';

    return (
      <div
        ref={overlay ? bandRef : undefined}
        className={cn(containerClass, 'min-h-[6rem] flex flex-col')}
        style={overlay
          ? {
              ...(bandTop === null ? { bottom: '3.5rem' } : { top: `${bandTop}px` }),
              touchAction: 'none',
              userSelect: 'none',
              '--highlight-foreground': darkSemantic.highlightForeground,
            } as CSSProperties & {'--highlight-foreground': string}
          : undefined}
        onPointerDown={overlay ? handleBandPointerDown : undefined}
        onPointerMove={overlay ? handleBandPointerMove : undefined}
        onPointerUp={overlay ? handleBandPointerUp : undefined}
        onPointerCancel={overlay ? handleBandPointerUp : undefined}
        onClickCapture={overlay ? handleBandClickCapture : undefined}
      >
        {/* Control row. In the on-video overlay band (wide, "band mode") the
            controls sit BELOW the subtitle (order-2). In the below-player
            band (narrow, "single line mode") they sit ABOVE the subtitle
            (order-1), centered — SPEC-010 §Subtitles mode narrow layout. */}
        <div className={cn(
          'flex items-center justify-center gap-0.5 py-1',
          overlay
            ? 'order-2 [&>button[aria-label]]:text-primary-foreground [&>button[aria-label]:hover]:bg-primary-foreground/10'
            : 'order-1 px-1 [&>button]:size-10',
        )}>
          <Button
            variant="ghost" size="icon"
            className={cn('h-8 w-8', btnColorClass)}
            onClick={onPrevVideo} disabled={!hasPrevVideo}
            title={t('player.previous_video')}
          >
            <SkipBack className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost" size="icon"
            className={cn('h-8 w-8', btnColorClass)}
            onClick={handleBandPrevLine} disabled={bandIsFirstLine}
            title={t('player.previous_subtitle_line')}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost" size="icon"
            className={cn('h-8 w-8', btnColorClass)}
            onClick={handleBandNextLine} disabled={bandIsLastLine}
            title={t('player.next_subtitle_line')}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost" size="icon"
            className={cn('h-8 w-8', btnColorClass)}
            onClick={onNextVideo} disabled={!hasNextVideo}
            title={t('player.next_video')}
          >
            <SkipForward className="h-4 w-4" />
          </Button>
          {suggestionButton}
          {!suggestionButton && onToggleLike && (
            <Button
              variant="ghost"
              size="icon"
              className={cn(
                'h-8 w-8',
                btnColorClass,
                liked && 'text-destructive hover:text-destructive',
              )}
              onClick={onToggleLike}
              disabled={likeDisabled}
              title={liked ? t('action.unlike_video') : t('action.like_video')}
              aria-pressed={liked}
            >
              <Heart className={cn('h-4 w-4', liked && 'fill-current')} />
            </Button>
          )}
          {onSaveToPlaylist && (
            <Button
              variant="ghost"
              size="icon"
              className={cn('h-8 w-8', btnColorClass)}
              onClick={onSaveToPlaylist}
              disabled={playlistDisabled}
              title={t('action.add_to_playlist')}
            >
              <Bookmark className="h-4 w-4" />
            </Button>
          )}
          {reportButton}
          <Button
            variant="ghost" size="icon"
            className={cn('h-8 w-8', btnColorClass)}
            onClick={onSwitchToTranscriptMode}
            title={t('player.show_transcript_and_queue')}
          >
            <PanelRightOpen className="h-4 w-4" />
          </Button>
        </div>

        <div
          className={cn(
            'flex-1 flex flex-col justify-center cursor-pointer min-h-0',
            // Reserve the menu's width on both sides so long lines and
            // phonetic readings stay centered without running under it.
            '[&>div]:grid-cols-[minmax(1.5rem,1fr)_minmax(0,auto)_minmax(1.5rem,1fr)]',
            overlay ? 'order-1 px-0 py-1 text-primary-foreground' : 'order-2 px-2 pb-4 pt-2',
          )}
          onClick={handleBandRowClick}
        >
          {bandActiveLine ? (
            <TextActionMenu
              text={bandActiveText}
              l2Code={l2Code}
              l1Code={l1Code}
              centered
              triggerTextScale={singlelineTextScale}
              translation={showTranslation && bandActiveTranslation ? bandActiveTranslation : undefined}
              translationClass={cn('text-center', transClass)}
              translationBelow
              scaleSubtitleLeading
              translationFontSize={0.875 * SINGLELINE_TEXT_SCALE * textZoomFactor}
              noMargin
            >
              <div className={cn('text-center', textClass)}>
                <TokenizedText
                  text={bandActiveText}
                  highlightForms={highlightTerms}
                  l2Code={l2.code}
                  textScale={SINGLELINE_TEXT_SCALE}
                  textColor={textClass}
                  karaokeProgress={bandKaraokeProgress}
                  karaokeDimOpacity={overlay ? 0.72 : 0.7}
                  tokenCache={tokenCache}
                  tokenCacheLoaded={tokenCacheLoaded}
                  notes={notes}
                  subtitleContext={{
                    lines: bandLines, index: bandActiveIndex,
                    limit: isPro ? Infinity : FREE_TRANSCRIPT_LINES,
                    notes: !!notes?.length,
                  }}
                  context={webVideoContext(youtubeId,videoTitle,bandActiveLine?.starttime,bandActiveLine?.duration)}
                />
              </div>
            </TextActionMenu>
          ) : (
            <p className={cn('text-sm text-center', placeholderClass)}>...</p>
          )}
        </div>
      </div>
    );
  }

  // ── Empty state ──
  if (l2Lines.length === 0) {
    if (isSingleline) {
      return (
        <div className="min-h-[4.5rem] px-4 py-3">
          <p className="text-xs text-muted-foreground/50 italic">
            {t('subtitle.subtitles_unavailable')}
          </p>
        </div>
      );
    }
    return (
      <div className="rounded-xl border border-border p-8 text-center text-sm text-muted-foreground">
        {t('subtitle.subtitles_unavailable')}
      </div>
    );
  }

  // ── Singleline mode ──
  if (isSingleline) {
    const activeLine = activeIndex >= 0 ? effectiveL2Lines[activeIndex] : null;
    const activeTranslation = activeIndex >= 0 ? translatedLines[activeIndex] : null;
    // Before playback there is no active line — show the caller's default
    // line (e.g. the subs-search match line) instead of a placeholder.
    const shownLine = activeLine ?? defaultLine ?? null;

    return (
      <div className="min-h-[5rem] py-4">
        {error && showTranslation && (
          <div className="mb-3 flex items-center justify-between rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm">
            <span className="text-destructive">{t('msg.translation_failed')}</span>
            <button
              onClick={retry}
              className="rounded-md bg-destructive/20 px-3 py-1 text-xs font-medium text-destructive hover:bg-destructive/30 transition-colors"
            >
              {t('action.retry')}
            </button>
          </div>
        )}
        {shownLine ? (
          <TextActionMenu
            text={shownLine.line}
            l2Code={l2Code}
            l1Code={l1Code}
            centered
            triggerTextScale={singlelineTextScale}
            translation={
              showTranslation && activeTranslation ? (
                // Sizing follows the column's default rule — when `translationFactor`
                // is set the column renders at TRANSLATION_FACTOR × that scale.
                <ReactMarkdown
                  components={{
                    p: ({ children }) => <span>{children}</span>,
                    strong: ({ children }) => (
                      <mark className={`font-semibold ${HIGHLIGHT_CLASS}`}>
                        {children}
                      </mark>
                    ),
                  }}
                >
                  {activeTranslation.line}
                </ReactMarkdown>
              ) : undefined
            }
            translationClass="text-sm text-center"
            translationBelow
            scaleSubtitleLeading
            translationFactor={singlelineTextScale * textZoomFactor}
            loading={showTranslation && translating && !activeTranslation}
            noMargin
          >
            <div
              className="text-center text-xl font-medium leading-relaxed cursor-pointer"
              onClick={(event) => {
                // A dismissing dictionary popup must not replay the line via
                // this click-to-seek surface either (see handleBandRowClick).
                if (canSeekTranscriptRow(event.currentTarget)) onSeekToLine?.(shownLine.starttime);
              }}
            >
              <TokenizedText
                text={shownLine.line}
                l2Code={l2Code}
                textScale={singlelineTextScale}
                tokenCache={tokenCache}
                tokenCacheLoaded={tokenCacheLoaded}
                highlightForms={highlightTerms}
                notes={notes}
                subtitleContext={{
                  lines: effectiveL2Lines, index: activeIndex,
                  limit: isPro ? Infinity : FREE_TRANSCRIPT_LINES,
                  notes: !!notes?.length,
                }}
                selectionDictionary
                context={webVideoContext(youtubeId,videoTitle,shownLine.starttime,shownLine.duration)}
              />
            </div>
          </TextActionMenu>
        ) : (
          <p className="text-center text-sm text-muted-foreground/50 italic">
            {t('subtitle.subtitles_unavailable')}
          </p>
        )}
      </div>
    );
  }

  // ── Multiline mode (default) ──
  return (
    <div>
      {error && showTranslation && (
        <div className="mb-3 flex items-center justify-between rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm">
          <span className="text-destructive">{t('msg.translation_failed')}</span>
          <button
            onClick={retry}
            className="rounded-md bg-destructive/20 px-3 py-1 text-xs font-medium text-destructive hover:bg-destructive/30 transition-colors"
          >
            {t('action.retry')}
          </button>
        </div>
      )}
      <div
        className={`space-y-2 ${styles.panel}`}
        dir={watch ? (isRTL(l2Code) ? 'rtl' : 'ltr') : undefined}
        ref={listRef}
      >
        {(!isPro ? syncedLines.slice(0, FREE_TRANSCRIPT_LINES) : syncedLines).map((line, i) => {
          const isActive = i === activeIndex;
          const hydrated = transcriptWindow.interactive(i, activeIndex);

          // Compute karaoke progress for the active line
          let karaokeProgress: number | undefined;
          if (isActive && playback.karaokeMode) {
            // Duration chain: explicit subtitle duration → next-line gap → 5s fallback for last line
            const lineDuration = line.duration
              ?? (syncedLines[i + 1] ? syncedLines[i + 1]!.starttime - line.starttime : 5);
            karaokeProgress = lineDuration > 0
              ? Math.min(1, Math.max(0, (currentTime - line.starttime + KARAOKE_LEAD_SECONDS) / lineDuration))
              : 0;
          }
          return (
            <TranscriptRow key={i} index={i} source={line.l2Line} translation={line.l1Line}
              l2Code={l2Code} l1Code={l1Code} sourceSize={textZoomFactor} showTranslation={showTranslation}
              active={isActive} watchPage={!!watch} hydrated={hydrated} previousHeight={hydrated ? undefined : transcriptWindow.previousHeight(i)}
              starttime={line.starttime} onSeek={onSeekToLine}>
              {hydrated && <MeasuredTranscriptContent index={i} rememberHeight={transcriptWindow.rememberHeight}>
              <TextActionMenu
                text={line.l2Line}
                l2Code={l2Code}
                l1Code={l1Code}
                translation={
                  showTranslation && line.l1Line ? (
                    // Same markdown treatment as singleline mode: the translate
                    // backend bolds highlighted terms with **…**, rendered here
                    // as the highlighted mark so multiline matches singleline.
                    <ReactMarkdown
                      components={{
                        p: ({ children }) => <span>{children}</span>,
                        strong: ({ children }) => (
                          <mark className={`font-semibold ${HIGHLIGHT_CLASS}`}>
                            {children}
                          </mark>
                        ),
                      }}
                    >
                      {line.l1Line}
                    </ReactMarkdown>
                  ) : undefined
                }
                translationBelow
                contentLayoutClass={showTranslation ? styles.columns : undefined}
                scaleSubtitleLeading
                translationFactor={textZoomFactor}
                translationClass={`text-xs leading-relaxed ${isActive || watch ? 'text-muted-foreground' : 'text-muted-foreground/60'}`}
                loading={
                  showTranslation && !line.l1Line && translating && isLineInTranslationLookahead(i, activeIndex)
                }
                noMargin
              >
                <div
                  className={`text-sm ${isActive ? 'font-semibold text-foreground' : 'text-foreground/80'}`}
                >
                  <TokenizedText
                    text={line.l2Line}
                    l2Code={l2Code}
                    textScale={1}
                    tokenCache={tokenCache}
                    tokenCacheLoaded={tokenCacheLoaded}
                    karaokeProgress={karaokeProgress}
                    karaokeDimOpacity={watch ? 0.7 : undefined}
                    // Highlight the search terms in multiline mode too (like
                    // singleline mode) so the matched line stands out.
                    highlightForms={highlightTerms}
                    notes={notes}
                    subtitleContext={{
                      lines: syncedLines, index: i,
                      limit: isPro ? Infinity : FREE_TRANSCRIPT_LINES,
                      notes: !!notes?.length,
                    }}
                    selectionDictionary
                    context={webVideoContext(youtubeId,videoTitle,line.starttime,line.duration)}
                  />
                </div>
              </TextActionMenu>
              </MeasuredTranscriptContent>}
            </TranscriptRow>
          );
        })}
      </div>
      {(showLimit ?? (!isPro && rawL2Lines.length > FREE_TRANSCRIPT_LINES)) && (
        <ProBanner
          reason={t('msg.free_subtitle_limit_reached')}
          className="mt-4"
        />
      )}
    </div>
  );
}
