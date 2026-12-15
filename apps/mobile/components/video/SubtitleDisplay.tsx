import React, { useMemo } from 'react';
import { View, Text, FlatList, ScrollView } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useSubscription } from '@/contexts/SubscriptionContext';
import { useSubtitleTranslation } from '@/hooks/use-subtitle-translation';
import { useT } from '@/hooks/use-t';
import { isReaderTapSuppressed } from '@/lib/reader-tap-guard';
import { TokenizedText } from '../TokenizedText';
import { ProBanner } from '@/components/pro-banner';
import { TextActionMenu } from '@/components/TextActionMenu';
import { renderInlineMarkdown } from '@/lib/inline-markdown';
import { ICON_MUTED } from '@/lib/theme-colors';
import { ZOOM_TO_REM } from '@/lib/text-scale';
import { stackedTranslationHeight } from '@/lib/stacked-translation';
import { baseCode, translationSizeFactor } from '@langplayer/utils';
import { useTranscriptAutoScroll } from '@/hooks/use-transcript-auto-scroll';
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
  onWordPress?: () => void;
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
  /** When true (single-line mode), renders in a fixed-height vertically
   *  scrollable area. Used by surfaces where growing the subtitle box would
   *  move the video (the subs-search playback modal). Default false: the band
   *  grows with its content, letting the watch page use the space below. */
  singleLineScroll?: boolean;
  /** YouTube id of the video being watched — stored on a word's save context so
   *  the review card can replay the exact scene (web parity: apps/web's
   *  `SubtitleDisplay` passes the same value as `context.youtube_id`). */
  youtubeId?: string;
  /** Title of the video being watched — stored on a word's save context so the
   *  saved-word source line reads "🎬 Show Title · Jul 18" instead of the date
   *  alone (SPEC-066 §Card front). */
  videoTitle?: string;
}

// Native paragraph taps can arrive just after the enclosing row press.
function useSubtitleTap(onWordPress?: () => void, onSeek?: (time: number) => void) {
  const pending = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastWord = React.useRef(0);
  React.useEffect(() => () => clearTimeout(pending.current), []);
  const word = React.useCallback(() => {
    lastWord.current = Date.now();
    clearTimeout(pending.current);
    onWordPress?.();
  }, [onWordPress]);
  function seek(time: number) {
    if (isReaderTapSuppressed() || Date.now() - lastWord.current < 180) return;
    clearTimeout(pending.current);
    pending.current = setTimeout(() => onSeek?.(time), 120);
  }
  return { word, seek };
}

export const SubtitleDisplay = React.memo(function SubtitleDisplay({ lines, activeLineIndex, currentTime, tokenCache, tokenCacheLoaded, onWordPress, onSeekToLine, notes, highlightTerms, defaultLine, singleLine = false, singlelineTextScale = SINGLELINE_TEXT_SCALE, overlay = false, singleLineScroll = false, youtubeId, videoTitle }: SubtitleDisplayProps) {
  const { l1Lang, l2Lang } = useLanguage();
  const t = useT();
  const tap = useSubtitleTap(onWordPress, onSeekToLine);
  const { display, playback, tokenizedText, getL2 } = useSettingsContext();
  const zoomRem = ZOOM_TO_REM[tokenizedText.zoom] ?? 1;
  // SPEC-082 Task 1: the translation renders at `translationSize` × the L2
  // text size (clamped to [0.5, 1], default 0.8).
  const translationFactor = translationSizeFactor({ tokenizedText });
  const translationHeight = stackedTranslationHeight(
    l2Lang.code, 16 * zoomRem * (singleLine ? singlelineTextScale : 1),
    translationFactor, tokenizedText.leading ?? 1.625, getL2(l2Lang.code).tokenSpan.phonetics.show,
  );
  const { isPro } = useSubscription();
  // Convert SyncedLine[] → SubtitleLine[] for the translation hook
  const subtitleLines: SubtitleLine[] = useMemo(
    () => lines.map((l) => ({ line: l.l2Line, starttime: l.starttime })),
    [lines],
  );

  // Translation lines are PER-L2 (`l2[code].display.translation`).
  const [panelWidth, setPanelWidth] = React.useState(0);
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

  // ADR-0034 limits the rendered list for free accounts.
  const rows = isPro ? displayLines : displayLines.slice(0, FREE_TRANSCRIPT_LINES);
  const scroll = useTranscriptAutoScroll<(typeof rows)[number]>(
    singleLine ? -1 : activeLineIndex, rows.length, playback.smoothScroll, youtubeId,
  );
  // When the caller opts into `singleLineScroll` (the playback modal), the
  // subtitle scrolls inside a fixed-height area so a long line (or large text
  // zoom) can never grow the box and move the video. Reset to the top whenever
  // the shown line changes.
  const singleLineScrollRef = React.useRef<ScrollView>(null);
  const singleLineKey = singleLine
    ? (activeLineIndex >= 0
        ? lines[activeLineIndex]?.starttime
        : (defaultLine?.starttime ?? lines[0]?.starttime))
    : undefined;
  React.useEffect(() => {
    if (singleLine && singleLineScroll && !overlay) {
      singleLineScrollRef.current?.scrollTo({ y: 0, animated: false });
    }
  }, [singleLine, singleLineScroll, overlay, singleLineKey]);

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

    const activeLineContent = (
      <>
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
                    onTokenPress={tap.word}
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
                      lineHeight: translationHeight,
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
      </>
    );

    const scrollSingleLine = singleLineScroll && !overlay;
    return (
      <View className={overlay ? 'min-h-0' : scrollSingleLine ? 'h-32 w-full' : 'min-h-32 w-full'}>
        {/* Active line */}
        {overlay ? (
          <Pressable
            className="min-h-0 flex-col justify-start px-0 pt-2 pb-0"
            onPress={() => { if (shownLine) tap.seek(shownLine.starttime); }}
          >
            {activeLineContent}
          </Pressable>
        ) : scrollSingleLine ? (
          <ScrollView
            ref={singleLineScrollRef}
            className="flex-1 w-full"
            showsVerticalScrollIndicator
          >
            <Pressable
              className="flex-col justify-start pt-4 pb-2"
              onPress={() => { if (shownLine) tap.seek(shownLine.starttime); }}
            >
              {activeLineContent}
            </Pressable>
          </ScrollView>
        ) : (
          <Pressable
            className="flex-col justify-start pt-4 pb-2"
            onPress={() => { if (shownLine) tap.seek(shownLine.starttime); }}
          >
            {activeLineContent}
          </Pressable>
        )}
      </View>
    );
  }

  // ── Full transcript list mode ──
  return (
    <View className="flex-1 bg-background" onLayout={event => setPanelWidth(event.nativeEvent.layout.width)}>
      <FlatList
        {...scroll}
        data={rows}
        // A row mounts native text, lookups and a menu. Fill one viewport
        // either side in small batches so playback can run between batches.
        windowSize={3}
        maxToRenderPerBatch={2}
        updateCellsBatchingPeriod={80}
        keyExtractor={(_, i) => String(i)}
        // Web-parity: the transcript container (`space-y-2`) has no horizontal
        // padding — the panel's p-4 plus each row's px-3 supply the inset. The
        // FlatList content padding only pushed the multiline subs inward, so
        // remove it entirely (scoped to this multiline FlatList; the single-line
        // band and the shared p-4 panel padding are untouched).
        contentContainerStyle={{ paddingHorizontal: 0 }}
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
            <TranscriptRow
              columns={showTranslation && panelWidth >= 640}
              item={item} index={index} lines={lines} isActive={isActive} isPro={isPro}
              l1Code={baseCode(l1Lang.code)} l2Code={l2Lang.code}
              onWordPress={onWordPress} karaokeProgress={karaokeProgress} onSeekToLine={onSeekToLine}
              tokenCache={tokenCache} tokenCacheLoaded={tokenCacheLoaded}
              notes={notes} highlightTerms={highlightTerms} youtubeId={youtubeId} videoTitle={videoTitle}
              translationFactor={translationFactor} translationHeight={translationHeight} zoomRem={zoomRem}
            />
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
});

type TranscriptRowProps = Pick<SubtitleDisplayProps,
  'lines' | 'onWordPress' | 'onSeekToLine' | 'tokenCache' | 'tokenCacheLoaded' | 'notes' |
  'highlightTerms' | 'youtubeId' | 'videoTitle'
> & {
  columns: boolean;
  item: SubtitleSyncedLine;
  index: number;
  isActive: boolean;
  isPro: boolean;
  l1Code: string;
  l2Code: string;
  karaokeProgress?: number;
  translationFactor: number;
  translationHeight: number;
  zoomRem: number;
};

// Keep the per-word context objects inside the memo boundary. Only the
// active row receives changing karaoke progress on playback ticks.
const TranscriptRow = React.memo(function TranscriptRow({
  columns, item, index, lines, isActive, isPro, l1Code, l2Code, karaokeProgress,
  onWordPress, onSeekToLine, tokenCache, tokenCacheLoaded, notes, highlightTerms,
  youtubeId, videoTitle, translationFactor, translationHeight, zoomRem,
}: TranscriptRowProps) {
  const tap = useSubtitleTap(onWordPress, onSeekToLine);
  return (
    <Pressable
      onPress={() => tap.seek(item.starttime)}
      className={`rounded-lg px-3 py-2 mb-1 ${isActive ? 'bg-primary/10 border border-primary/30' : ''}`}
    >
      <TextActionMenu
        className="w-full"
        text={item.l2Line}
        l2Code={l2Code}
        l1Code={l1Code}
      >
        <View className={columns ? 'w-full flex-row items-start gap-5' : 'w-full flex-col'}>
          <View className={columns ? 'min-w-0 flex-[3]' : 'w-full'}>
            <TokenizedText
              onTokenPress={tap.word}
              alignWithActionMenu
              text={item.l2Line}
              l2Code={l2Code}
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
          {columns || item.l1Line ? (
            <Text
              className="text-left text-sm text-muted-foreground"
              style={{
                fontSize: translationFactor * 16 * zoomRem,
                lineHeight: translationHeight,
                // Web transcript rows use a small gap (gap-y-2 = 8px);
                // the old value was a full L2 line pitch (16 × zoom ×
                // leading ≈ 26px). Match web, scaled by zoom.
                ...(columns ? { flex: 2 } : { marginTop: Math.ceil(8 * zoomRem) }),
              }}
            >
              {item.l1Line && renderInlineMarkdown(item.l1Line, { markBold: true })}
            </Text>
          ) : null}
        </View>
      </TextActionMenu>
    </Pressable>
  );
});
