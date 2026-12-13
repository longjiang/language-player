import React, { useCallback, useRef, useEffect, useMemo, useState } from 'react';
import { View, Text, FlatList, Animated, Easing } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useSubscription } from '@/contexts/SubscriptionContext';
import { useSubtitleTranslation } from '@/hooks/use-subtitle-translation';
import { useT } from '@/hooks/use-t';
import { log } from '@/lib/logger';
import { TokenizedText } from '../TokenizedText';
import { ProBanner } from '@/components/pro-banner';
import { TextActionMenu } from '@/components/TextActionMenu';
import { renderInlineMarkdown } from '@/lib/inline-markdown';
import { ICON_MUTED } from '@/lib/theme-colors';
import { ZOOM_TO_REM } from '@/lib/text-scale';
import { baseCode, translationSizeFactor } from '@langplayer/utils';
import { SCROLL } from '@langplayer/shared';
import type { SubtitleLine, SubtitleSyncedLine, TokenCache, VideoNote } from '@langplayer/shared';

/** ADR-0034: free users see the first 10 transcript lines. */
const FREE_TRANSCRIPT_LINES = 10;
/** Single-line subtitles render at 1.33× the user's zoom; multiline transcript
 *  rows at 1× (SPEC-051 §Target behavior). */
const SINGLELINE_TEXT_SCALE = 1.33;

interface SubtitleDisplayProps {
  lines: SubtitleSyncedLine[];
  activeLineIndex: number;
  currentTime: number;
  tokenCache?: TokenCache;
  tokenCacheLoaded?: boolean;
  onSeekToLine?: (time: number) => void;
  /** Video annotations referenced by `[n]` markers in the subtitle lines
   *  (SPEC-093). TokenizedText uses these to render note badges. */
  notes?: VideoNote[];
  /** Terms to highlight in the subtitle text. */
  highlightTerms?: string[];
  /** In single-line mode, shown until playback reaches the first line (e.g. the subs-search match line). */
  defaultLine?: SubtitleSyncedLine;
  /** When true, shows only the active line (single-line subtitle mode). Default false (full transcript list). */
  singleLine?: boolean;
  /** Single-line text scale — 1.33× by default (SPEC-051), but callers that
   *  show the single line in a compact surface (e.g. the subs-search playback
   *  modal) can pass 1 to keep the text at the user's zoom scale. */
  singlelineTextScale?: number;
  /** When true (single-line mode), renders transparent/white for an on-video band. */
  overlay?: boolean;
  /** YouTube id of the video being watched — stored on a word's save context so
   *  the review card can replay the exact scene (web parity: apps/web's
   *  `SubtitleDisplay` passes the same value as `context.youtube_id`). */
  youtubeId?: string;
  /** Title of the video being watched — stored on a word's save context so the
   *  saved-word source line reads "🎬 Show Title · Jul 18" instead of the date
   *  alone (SPEC-066 §Card front). */
  videoTitle?: string;
}

export function SubtitleDisplay({ lines, activeLineIndex, currentTime, tokenCache, tokenCacheLoaded, onSeekToLine, notes, highlightTerms, defaultLine, singleLine = false, singlelineTextScale = SINGLELINE_TEXT_SCALE, overlay = false, youtubeId, videoTitle }: SubtitleDisplayProps) {
  const { l1Lang, l2Lang } = useLanguage();
  const t = useT();
  const { display, playback, tokenizedText, getL2 } = useSettingsContext();
  const zoomRem = ZOOM_TO_REM[tokenizedText.zoom] ?? 1;
  // SPEC-082 Task 1: the translation renders at `translationSize` × the L2
  // text size (clamped to [0.5, 1], default 0.8).
  const translationFactor = translationSizeFactor({ tokenizedText });
  const { isPro } = useSubscription();
  const flatListRef = useRef<FlatList>(null);
  const userScrolledUntil = useRef(0);
  const lastScrolledIdx = useRef(-1);
  const lastAutoScrollTime = useRef(0);
  const isInitialLoad = useRef(true);

  // ── Animated scroll offset (used when smoothScroll is enabled) ──
  const scrollAnim = useRef(new Animated.Value(0)).current;
  const scrollPosRef = useRef(0);
  const targetOffsetRef = useRef(0);
  const isAnimatingRef = useRef(false);

  // Convert SyncedLine[] → SubtitleLine[] for the translation hook
  const subtitleLines: SubtitleLine[] = useMemo(
    () => lines.map((l) => ({ line: l.l2Line, starttime: l.starttime })),
    [lines],
  );

  // Translation lines are PER-L2 (`l2[code].display.translation`).
  const showTranslation = getL2(l2Lang.code).display.translation;

  // Per-line highlight form: the first highlight term present in each line.
  // Sent to /translate_array so the server bolds it in the translation
  // (SPEC-049 §7.3) instead of pre-marking the text.
  const highlightFormsForLines = useMemo(
    () => lines.map((l) =>
      (highlightTerms ?? []).find((f) => f && l.l2Line.includes(f)) ?? null,
    ),
    [lines, highlightTerms],
  );

  // ── Scroll-position-based visibility ──
  const scrollYRef = useRef(0);
  const [containerHeight, setContainerHeight] = useState(0);
  // Conservative item height estimate for visibility math
  const estimatedItemHeight = showTranslation ? 100 : 56;

  const { translatedLines, loading, progress } = useSubtitleTranslation(
    subtitleLines,
    l1Lang.code,
    l2Lang.code,
    showTranslation,
    activeLineIndex,
    highlightFormsForLines,
  );

  // Merge translations into SyncedLine shape
  const displayLines = useMemo(
    () => lines.map((l, i) => ({
      ...l,
      l1Line: showTranslation ? (translatedLines[i]?.line ?? '') : '',
    })),
    [lines, translatedLines, showTranslation],
  );

  // ── Drive FlatList scroll from Animated.Value when smoothScroll is on ──
  useEffect(() => {
    const listenerId = scrollAnim.addListener(({ value }) => {
      flatListRef.current?.scrollToOffset({ offset: value, animated: false });
    });
    return () => scrollAnim.removeListener(listenerId);
  }, [scrollAnim]);

  // ── Smooth scroll helper: timed animation over 3 seconds ──
  const animateToOffset = useCallback(
    (offset: number) => {
      if (isAnimatingRef.current) return;
      isAnimatingRef.current = true;
      targetOffsetRef.current = offset;
      Animated.timing(scrollAnim, {
        toValue: offset,
        duration: 3000,
        useNativeDriver: false,
        easing: Easing.out(Easing.cubic), // ease-out: starts fast, slows near end
      }).start(() => {
        isAnimatingRef.current = false;
        // If another scroll was requested while animating, resume
        if (targetOffsetRef.current !== offset) {
          animateToOffset(targetOffsetRef.current);
        }
      });
    },
    [scrollAnim],
  );

  const onLayout = useCallback(
    (e: any) => {
      const h = e.nativeEvent.layout.height;
      if (h > 0 && h !== containerHeight) {
        setContainerHeight(h);
      }
    },
    [containerHeight],
  );

  const onScrollBeginDrag = useCallback(() => {
    userScrolledUntil.current = Date.now() + SCROLL.USER_COOLDOWN_MS;
    // Stop any in-progress animated scroll; let the user take over
    scrollAnim.stopAnimation();
    isAnimatingRef.current = false;
  }, [scrollAnim]);

  useEffect(() => {
    if (activeLineIndex < 0) return;

    // ADR-0034 pro wall: free users see only the first FREE_TRANSCRIPT_LINES,
    // so the FlatList is shorter than the full transcript. scrollToIndex with
    // an index beyond the rendered items throws the "scrollToIndex out of
    // range" invariant — clamp to the last visible item so the scroll lands
    // on the upgrade banner instead of crashing.
    const listItemCount = isPro
      ? displayLines.length
      : Math.min(displayLines.length, FREE_TRANSCRIPT_LINES);
    if (listItemCount <= 0) return;
    const targetIndex = Math.min(activeLineIndex, listItemCount - 1);
    if (targetIndex !== activeLineIndex) {
      log(`[auto-scroll] ✂️ clamped scroll index ${activeLineIndex} → ${targetIndex} (free tier, ${listItemCount} items)`);
    }

    const now = Date.now();
    const idxDelta = Math.abs(targetIndex - lastScrolledIdx.current);
    const isSeek = idxDelta > SCROLL.SEEK_INDEX_DELTA;

    // Compute isFullyOut from scroll position if containerHeight is known
    let isFullyOut = false;
    if (containerHeight > 0 && estimatedItemHeight > 0) {
      const visibleCount = Math.floor(containerHeight / estimatedItemHeight);
      const firstVisible = Math.floor(scrollYRef.current / estimatedItemHeight);
      const lastVisible = firstVisible + visibleCount - 1;
      isFullyOut = targetIndex < firstVisible || targetIndex > lastVisible;
    } else {
      // Fallback: treat initial load as fully-out
      isFullyOut = lastScrolledIdx.current === -1 && targetIndex > 0;
    }

    // Throttle: skip if we scrolled too recently (unless seek or fully-out)
    if (!isSeek && !isFullyOut && now - lastAutoScrollTime.current < SCROLL.THROTTLE_MS) return;

    // Bypass cooldown on seek or when line is far out of view
    if (!isSeek && !isFullyOut && now < userScrolledUntil.current) return;

    lastScrolledIdx.current = targetIndex;
    lastAutoScrollTime.current = now;

    const targetOffset = targetIndex * estimatedItemHeight - (containerHeight - estimatedItemHeight) / 2;

    if (playback.smoothScroll && !isInitialLoad.current && !isSeek && !isFullyOut) {
      // Smooth: use Animated.spring driven by scrollAnim
      animateToOffset(targetOffset);
    } else {
      // Instant: jump directly
      flatListRef.current?.scrollToIndex({
        index: targetIndex,
        animated: false,
        viewPosition: 0.5,
      });
    }
    isInitialLoad.current = false;
  }, [activeLineIndex, containerHeight, estimatedItemHeight, playback.smoothScroll, animateToOffset, isPro, displayLines.length]);

  // ── Single-line subtitle mode ──
  if (singleLine) {
    const activeLine = activeLineIndex >= 0 ? displayLines[activeLineIndex] : undefined;
    // Before playback there is no active line — show the caller's default
    // line (e.g. the subs-search match line), or the first subtitle line on
    // the watch page, instead of a placeholder.
    const shownLine = activeLine ?? defaultLine ?? displayLines[0];
    const singleLineTranslationFontSize = translationFactor * 16 * singlelineTextScale * zoomRem;
    // Gap between the subtitle line and its translation. Web keeps this tiny
    // (the stacked TextActionMenu row is gap-y-1 = 4px); the old value was a
    // FULL L2 line pitch (16 × scale × zoom × leading ≈ 35px), which pushed the
    // translation far below the subtitle. Match web: a small gap scaled by zoom.
    const singleLineTranslationGap = Math.ceil(4 * zoomRem);

    // Karaoke progress for the active line
    let karaokeProgress: number | undefined;
    if (activeLine && playback.karaokeMode && activeLineIndex >= 0) {
      const nextStart = lines[activeLineIndex + 1]?.starttime;
      const lineDuration = nextStart ? nextStart - activeLine.starttime : 5;
      karaokeProgress = lineDuration > 0
        ? Math.min(1, Math.max(0, (currentTime - activeLine.starttime) / lineDuration))
        : 0;
    }

    return (
      <View className={overlay ? 'min-h-0' : 'min-h-32 flex-1 bg-card border-t border-border'}>
        {/* Active line */}
        <Pressable
          className={`${overlay ? '' : 'flex-1'} flex-col justify-start ${overlay ? 'px-0 pt-2 pb-0' : 'px-4 pt-4 pb-2'} min-h-0`}
          onPress={() => { if (shownLine) onSeekToLine?.(shownLine.starttime); }}
        >
          {shownLine ? (
            <TextActionMenu
              className={overlay ? undefined : 'w-full'}
              centered
              triggerTextScale={singlelineTextScale}
              text={shownLine.l2Line}
              l2Code={l2Lang.code}
              l1Code={baseCode(l1Lang.code)}
            >
              <View className={overlay ? 'items-center' : 'w-full items-center'}>
                <View className={overlay ? 'items-center' : 'w-full items-center'}>
                  <TokenizedText
                    text={shownLine.l2Line}
                    l2Code={l2Lang.code}
                    tokenCache={tokenCache}
                    tokenCacheLoaded={tokenCacheLoaded}
                    karaokeProgress={karaokeProgress}
                    highlightTerms={highlightTerms}
                    notes={notes}
                    subtitleContext={{
                      lines, index: activeLine ? activeLineIndex : defaultLine ? -1 : 0,
                      limit: isPro ? Infinity : FREE_TRANSCRIPT_LINES,
                      notes: !!notes?.length,
                    }}
                    textScale={singlelineTextScale}
                    textAlign="center"
                    textColor={overlay ? 'text-primary-foreground' : undefined}
                    karaokeDimOpacity={overlay ? 0.72 : 0.7}
                    // SPEC-084: selection on the transcript single-line mode,
                    // not the on-video band.
                    selectionDictionary={!overlay}
                    // Where this line came from, carried onto a saved word so
                    // its review card can name the video and replay the scene
                    // (SPEC-066 §Card front / §Context playback, web parity).
                    ctx={{ starttime: shownLine.starttime, youtube_id: youtubeId, videoTitle }}
                  />
                </View>
                {showTranslation && shownLine.l1Line ? (
                  <Text
                    className={`w-full text-sm text-center leading-relaxed ${overlay ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}
                    style={{
                      fontSize: singleLineTranslationFontSize,
                      lineHeight: Math.ceil(singleLineTranslationFontSize * 1.625),
                      marginTop: singleLineTranslationGap,
                    }}
                  >
                    {renderInlineMarkdown(shownLine.l1Line, { markBold: true })}
                  </Text>
                ) : null}
              </View>
            </TextActionMenu>
          ) : (
            <Text className={`text-sm ${overlay ? 'text-primary-foreground/70' : 'text-muted-foreground'}`}>...</Text>
          )}
        </Pressable>
      </View>
    );
  }

  // ── Full transcript list mode ──
  return (
    <View className="flex-1 bg-background">
      <FlatList
        ref={flatListRef}
        data={!isPro ? displayLines.slice(0, FREE_TRANSCRIPT_LINES) : displayLines}
        keyExtractor={(_, i) => String(i)}
        // Web-parity: the transcript container (`space-y-2`) has no horizontal
        // padding — the panel's p-4 plus each row's px-3 supply the inset. The
        // FlatList content padding only pushed the multiline subs inward, so
        // remove it entirely (scoped to this multiline FlatList; the single-line
        // band and the shared p-4 panel padding are untouched).
        contentContainerStyle={{ paddingHorizontal: 0 }}
        onScroll={(e) => { scrollYRef.current = e.nativeEvent.contentOffset.y; }}
        onLayout={onLayout}
        onScrollBeginDrag={onScrollBeginDrag}
        onScrollToIndexFailed={(info) => {
          flatListRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: true });
        }}
        // Keep one line of space between translation batches. Removing the
        // header shifts every visible row even when the scroll offset is fixed.
        ListHeaderComponent={showTranslation ? (
          <View className="py-1" accessibilityElementsHidden={!loading}>
            <Text numberOfLines={1} className="text-xs text-muted-foreground">
              {loading ? `${t('msg.translating')} ${progress}/${lines.length}` : '\u00a0'}
            </Text>
          </View>
        ) : null}
        renderItem={({ item, index }) => {
          const isActive = index === activeLineIndex;

          // Karaoke progress for active line
          let karaokeProgress: number | undefined;
          if (isActive && playback.karaokeMode) {
            const nextStart = lines[index + 1]?.starttime;
            const lineDuration = nextStart ? nextStart - item.starttime : 5;
            karaokeProgress = lineDuration > 0
              ? Math.min(1, Math.max(0, (currentTime - item.starttime) / lineDuration))
              : 0;
          }

          return (
            <Pressable
              onPress={() => {
                log(`[LP Mobile] [subs-multiline] row press → seek ${item.starttime} text="${item.l2Line.slice(0, 40)}"`);
                onSeekToLine?.(item.starttime);
              }}
              className={`rounded-lg px-3 py-2 mb-1 ${isActive ? 'bg-primary/10 border border-primary/30' : ''}`}
            >
              <TextActionMenu
                className="w-full"
                text={item.l2Line}
                l2Code={l2Lang.code}
                l1Code={baseCode(l1Lang.code)}
              >
                <View className="w-full flex-col">
                  <View className="w-full">
                    <TokenizedText
                      text={item.l2Line}
                      l2Code={l2Lang.code}
                      tokenCache={tokenCache}
                      tokenCacheLoaded={tokenCacheLoaded}
                      karaokeProgress={karaokeProgress}
                      highlightTerms={highlightTerms}
                      notes={notes}
                      subtitleContext={{
                        lines, index,
                        limit: isPro ? Infinity : FREE_TRANSCRIPT_LINES,
                        notes: !!notes?.length,
                      }}
                      textScale={1}
                      // Per-line attribution for a saved word — see the
                      // single-line call above (SPEC-066 §Card front).
                      ctx={{ starttime: item.starttime, youtube_id: youtubeId, videoTitle }}
                      // NOTE: selectionDictionary is intentionally OFF here.
                      // It routes the text through the native paragraph
                      // (RubyTextParagraphView), whose tap handler maps an
                      // empty-space tap (past the last glyph) to the LAST
                      // token, opening the last word's popup instead of
                      // seeking the line. With per-token pressables the
                      // empty-space tap bubbles to the row's seek Pressable,
                      // while word taps still open the dictionary. So native
                      // drag-select lives only on the single-line subtitles,
                      // not the multiline transcript.
                    />
                  </View>
                  {item.l1Line ? (
                    <Text
                      className="w-full text-left text-sm text-muted-foreground"
                      style={{
                        fontSize: translationFactor * 16 * zoomRem,
                        // Web transcript rows use a small gap (gap-y-2 = 8px);
                        // the old value was a full L2 line pitch (16 × zoom ×
                        // leading ≈ 26px). Match web, scaled by zoom.
                        marginTop: Math.ceil(8 * zoomRem),
                      }}
                    >
                      {renderInlineMarkdown(item.l1Line, { markBold: true })}
                    </Text>
                  ) : null}
                </View>
              </TextActionMenu>
            </Pressable>
          );
        }}
        ListFooterComponent={!isPro && displayLines.length > FREE_TRANSCRIPT_LINES ? (
          <ProBanner
            reason={t('msg.free_subtitle_limit_reached')}
            className="py-4 px-2"
          />
        ) : null}
      />
    </View>
  );
}
