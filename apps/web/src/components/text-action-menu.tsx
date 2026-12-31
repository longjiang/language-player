'use client';

import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useT } from '@/hooks/use-t';
import { ReaderPlaybackBlockContext } from '@/components/reader/reader-playback-context';
import { StandaloneTextSpeech, claimStandaloneTextSpeech, dismissStandaloneTextSpeech, releaseStandaloneTextSpeech } from '@/components/reader/standalone-text-speech';
import { useLanguage } from '@/providers/language-provider';
import { useGlyphLang } from '@/hooks/use-glyph-lang';
import { useSettingsContext } from '@/providers/settings-provider';
import { useTextActions } from '@/hooks/use-text-actions';
import { TranslatePanel, renderInlineMarkdown } from '@/components/text-action-panels';
import { AiExplanation } from '@/components/ai-explanation';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  TEXT_ACTION_ASK_AI_PRESETS,
  TEXT_ACTION_ASK_AI_INITIAL_PRESET,
} from '@langplayer/utils';
import { AlignedTranslation, stackedReaderLeading } from '@/components/reader/aligned-translation';
import { SegmentedTranslation } from '@/components/reader/sentence-highlight';
import { TranslationSplitHandle } from '@/components/reader/translation-split-handle';
import { TranslationSkeleton } from '@/components/ui/translation-skeleton';
import { clampTranslationSize } from '@/lib/reader-text-size';
import { ZOOM_TO_REM } from '@/lib/text-scale';
import { isRTL } from '@/lib/language-data';
import type { SentenceMap } from '@langplayer/utils';
import {
  MoreVertical, Copy, Volume2, Square, Sparkles, Languages, Loader2,
} from 'lucide-react';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import {
  ACTION_TRIGGER_DEFAULT_LEADING,
  ACTION_TRIGGER_SIZE_PX,
  actionTriggerBoxPx,
  actionTriggerFontPx,
  actionTriggerIconPx,
} from '@langplayer/utils';

interface TextActionMenuProps {
  /** Plain text of the block/line. */
  text: string;
  /** Target language code for TTS + API calls. */
  l2Code: string;
  /** Native language code for translation target. */
  l1Code?: string;
  /** Surrounding context for AI explanation (full paragraph, previous lines, etc.). */
  context?: string;
  /** Always show the trigger (default: only on hover via group). */
  alwaysShow?: boolean;
  /** Center the content while keeping the action trigger out of the layout
   *  flow. Used by single-line subtitle displays. */
  centered?: boolean;
  /** Extra multiplier on top of the user's zoom for the ⋮ trigger's size.
   *  Must match the `textScale` the adjacent tokenized text renders with
   *  (1.33 for single-line subtitles — SPEC-051's only non-default value);
   *  default 1. */
  triggerTextScale?: number;
  /** Pre-fetched translation to show inline to the right of children. */
  translation?: ReactNode;
  /** Tailwind classes for the translation element (e.g. match heading size). */
  translationClass?: string;
  /** Always render the translation below the content, even on xl screens. */
  translationBelow?: boolean;
  /** Optional layout scoped to the text and translation, excluding the menu. */
  contentLayoutClass?: string;
  /** Include the rendered pronunciation band in stacked subtitle spacing. */
  scaleSubtitleLeading?: boolean;
  /** Remove the default bottom margin (`mb-4`). Used in dense lists (e.g.
   *  per-line subtitles) where the container supplies its own spacing. */
  noMargin?: boolean;
  /** Hide the Speak action (AI Chat narration is scene text, never spoken). */
  hideSpeak?: boolean;
  /** The L2 tokenized text's rendered size (rem). The translation column is
   *  sized at `tokenizedText.translationSize` × this. Omit (defaults to 1)
   *  when the L2 text is at its base size, and also omit for the aligned
   *  readers, which set `translationFontSize` per block or let
   *  AlignedTranslation measure the L2 size itself. */
  translationFactor?: number;
  /** Explicit translation font size (rem). When set, overrides the default
   *  `TRANSLATION_FACTOR × translationFactor` sizing — used by the readers,
   *  which size each aligned block individually (headings vs body text). */
  translationFontSize?: number;
  /** When true and no translation, show skeleton placeholder lines. */
  loading?: boolean;
  /** Readers reserve the same translation column geometry while awaiting text. */
  reserveTranslationColumn?: boolean;
  /** Per-line baseline alignment (readers): the translation column is sliced
   *  into its visual lines and each line is baseline-aligned to the L2
   *  block's line grid (same leading, top-aligned). Replaces `translation`
   *  with a measuring renderer; falls back to a plain paragraph when the
   *  layout can't be measured or the column is stacked below the L2 text. */
  translationAligned?: {
    text: string;
    map: SentenceMap | null;
    active: number | null;
    measureNonce?: string | number;
  } | null;
  /** Fraction (0–1) of the side-by-side row given to the L2 column. When set
   *  with `onTranslationSplitChange`, renders the draggable splitter handle on
   *  wide screens (readers only); otherwise uses the default 3:2 split. */
  translationSplit?: number;
  showSplitGrip?: boolean;
  /** Called with a new L2-column fraction while the splitter is dragged. */
  onTranslationSplitChange?: (ratio: number) => void;
  /** Called ONCE with the final fraction when a splitter drag ends. */
  onTranslationSplitCommit?: (ratio: number) => void;
  /** Breakpoint at which the translation goes side-by-side with the L2 text.
   *  Readers pass 'md' so portrait iPads (>=768px) get the dual-column layout;
   *  everything else keeps 'lg' (>=1024px) so e.g. subtitle rows only split on
   *  genuinely wide screens. Default 'lg'. */
  sideBySideBreakpoint?: 'md' | 'lg';
  /** Visible gap between L2 and translation columns, in CSS pixels. */
  sideBySideGapPx?: number;
  children: ReactNode;
}

export function TextActionMenu({
  text,
  l2Code,
  l1Code,
  context,
  alwaysShow = false,
  centered = false,
  triggerTextScale = 1,
  translation,
  translationClass = '',
  translationBelow = false,
  contentLayoutClass,
  scaleSubtitleLeading = false,
  noMargin = false,
  hideSpeak = false,
  translationFactor,
  translationFontSize,
  loading = false,
  reserveTranslationColumn = false,
  translationAligned = null,
  translationSplit,
  showSplitGrip,
  onTranslationSplitChange,
  onTranslationSplitCommit,
  sideBySideBreakpoint = 'lg',
  sideBySideGapPx,
  children,
}: TextActionMenuProps) {
  const readerBlock = useContext(ReaderPlaybackBlockContext);
  const readerPlayback = readerBlock?.text === text ? readerBlock : null;
  const t = useT();
  const { l1 } = useLanguage();
  const { getL2, tokenizedText } = useSettingsContext();
  const [menuOpen, setMenuOpen] = useState(false);
  const [standaloneRequest, setStandaloneRequest] = useState<{ text: string; language: string } | null>(null);
  const standaloneOpen = standaloneRequest?.text === text && standaloneRequest.language === l2Code;
  const closeStandalone = useCallback(() => {
    setStandaloneRequest(null);
    releaseStandaloneTextSpeech(closeStandalone);
  }, []);
  // A changed review card, subtitle line, or route does not auto-read new text.
  useEffect(() => () => closeStandalone(), [text, l2Code, closeStandalone]);
  const speakBlock = () => {
    if (readerPlayback) {
      dismissStandaloneTextSpeech();
      readerPlayback.start();
      return;
    }
    if (standaloneOpen) { closeStandalone(); return; }
    if (!text.trim()) return;
    claimStandaloneTextSpeech(closeStandalone);
    setStandaloneRequest({ text, language: l2Code });
  };
  const [isSideBySide, setIsSideBySide] = useState(false);
  /** "Ask AI" (the shared AiExplanation chat) open for this text block. */
  const [askAiOpen, setAskAiOpen] = useState(false);
  // The L2 content wrapper — the aligned translation measures its line grid.
  const l2Ref = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const aligned = translationAligned ?? null;
  const hasTranslation = !!(translation || aligned);
  // The translation column must never reserve space when translation is off.
  // Callers gate `translation`/`translationAligned` on the per-L2
  // `display.translation`, but guard here too so a stale/erroneously-passed
  // translation can't render a blank column on wide screens (reported against
  // the web readers).
  const showTranslation = getL2(l2Code).display.translation;
  const renderColumn = showTranslation && hasTranslation;
  // A side column renders either the real translation (`renderColumn`) or the
  // loading skeleton while a translation is in flight.
  const loadingColumn = showTranslation && loading && !translation && !aligned;
  const hasSideColumn = renderColumn || loadingColumn || (showTranslation && reserveTranslationColumn);
  const alignedReaderLayout = !!aligned || reserveTranslationColumn;
  // Translation content is L1, not L2. Tag it explicitly so browsers choose
  // the user's regional glyph domain (e.g. zh-Hans) instead of inheriting the
  // browser/device language, which can make Chinese glyphs render as Japanese.
  const effectiveL1Code = l1Code ?? l1.code;
  const translationGlyphLang = useGlyphLang(effectiveL1Code);
  const sourceDir = isRTL(l2Code) ? 'rtl' : 'ltr';
  const translationDir = isRTL(effectiveL1Code) ? 'rtl' : 'ltr';
  // Translation:tokenized ratio from settings (0.5–1); the caller's
  // `translationFactor` carries the L2 text size (rem) it should scale against
  // (defaults to 1). The aligned readers let AlignedTranslation measure the L2
  // size itself and only needs the ratio.
  const translationRatio = clampTranslationSize(tokenizedText.translationSize);
  const l2Scale = translationFactor ?? 1;
  // Base leading excludes any extra space reserved by ruby.
  const translationLeading = tokenizedText.leading ?? 1.625;
  // Show the draggable splitter only when the caller wired a ratio + handler
  // (readers); everything else keeps the fixed default split and no handle.
  const resizable = translationSplit != null && onTranslationSplitChange != null;
  // L2 column flex-grow factor (basis 0% → grow ratio distributes the row).
  // When a side column renders (translation or its loading skeleton), grow the
  // L2 by `translationSplit` and the side column by `1 - translationSplit`
  // (the resizable 3:2 split). When NO side column renders (translation off),
  // the L2 MUST flex-grow: 1 so it fills the row; a fractional grow (0.6264)
  // with no sibling to absorb the remainder leaves ~37% of the row empty (the
  // reported "blank column" on the web readers).
  const l2Grow = hasSideColumn ? (resizable ? translationSplit! : 3) : 1;
  const trGrow = hasSideColumn ? (resizable ? 1 - translationSplit! : 2) : 0;
  // The split handle occupies 8px of the visible row after its negative
  // margins, so reduce the flex gap by that footprint and keep the requested
  // text-leading gap between the two text columns.
  const sideBySideGap = sideBySideGapPx == null
    ? undefined
    : resizable
      ? Math.max(0, (sideBySideGapPx - 8) / 2)
      : sideBySideGapPx;
  const sideBySideGapClass = sideBySideGap == null
    ? (resizable ? `${sideBySideBreakpoint}:gap-2` : `${sideBySideBreakpoint}:gap-4`)
    : `${sideBySideBreakpoint}:gap-[var(--reader-side-gap)]`;
  const sideBySideGapStyle = sideBySideGap == null
    ? undefined
    : { '--reader-side-gap': `${sideBySideGap}px` } as CSSProperties;

  // ── Trigger geometry (shared rule, see @langplayer/utils/action-trigger) ──
  // The ⋮ trigger scales with the adjacent L2 text: the icon is the text's
  // rendered font size and the tap box spans one line pitch (font × leading),
  // so the icon centers vertically on the first line at any zoom/leading.
  // No `mt-1` — the box top edge IS the first line's top edge.
  const triggerFontPx = actionTriggerFontPx(ZOOM_TO_REM[tokenizedText.zoom] ?? 1, triggerTextScale);
  const triggerBoxPx = actionTriggerBoxPx(triggerFontPx, tokenizedText.leading ?? ACTION_TRIGGER_DEFAULT_LEADING);
  const triggerIconPx = actionTriggerIconPx(triggerFontPx);

  // `translationAligned` is supplied by reader blocks even while their
  // responsive row is stacked. Baseline alignment is meaningful only in the
  // side-by-side reader layout; the stacked layout needs a normal paragraph
  // so its distance from the L2 line is controlled by the row gap alone.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const breakpointPx = sideBySideBreakpoint === 'md' ? 768 : 1024;
    const media = window.matchMedia(`(min-width: ${breakpointPx}px)`);
    const update = () => setIsSideBySide(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [sideBySideBreakpoint]);

  const useAlignedTranslation = !!aligned && !translationBelow && isSideBySide;
  const scaleLeading = renderColumn && !useAlignedTranslation && (!!aligned || scaleSubtitleLeading);
  const [stackedLeading, setStackedLeading] = useState(translationLeading);
  useLayoutEffect(() => {
    const anchor = l2Ref.current;
    if (!scaleLeading || !anchor) return;
    // Tokenization and font loading can change the reading band after mount.
    const measure = () => setStackedLeading(stackedReaderLeading(anchor, translationLeading));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(anchor);
    return () => observer.disconnect();
  }, [scaleLeading, translationLeading, text, aligned?.measureNonce]);

  const {
    activeAction,
    close,
    resetTranslate,
    handleCopy,
    handleTranslate,
    translateText,
    translateError,
    textZoomFactor,
  } = useTextActions({ text, l2Code, l1Code, context });

  const menuItems: { kind: string; icon: typeof Copy; label: string; onClick: () => void; loading?: boolean }[] = [
    { kind: 'copy', icon: Copy, label: t('action.copy'), onClick: handleCopy },
    ...(hideSpeak
      ? []
      : [{ kind: 'speak', icon: standaloneOpen ? Square : Volume2, label: standaloneOpen ? t('action.stop') : t('action.speak'), onClick: speakBlock }]),
    { kind: 'explain', icon: Sparkles, label: t('action.let_ai_explain'), onClick: () => setAskAiOpen(true) },
    { kind: 'translate', icon: Languages, label: t('action.translation'), onClick: handleTranslate, loading: activeAction === 'translate' && !translateText && !translateError },
  ];

  return (
    <div ref={rowRef} dir={sourceDir} className={`group relative ${centered ? 'grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start' : 'flex items-start gap-3'} ${noMargin ? '' : 'mb-4'}`}>
      {/* Content + inline translation */}
      <div
        ref={wrapperRef}
        className={centered
          ? 'col-start-2 min-w-0 max-w-full flex flex-col items-center gap-y-1'
          : contentLayoutClass ?? `flex-1 min-w-0 flex flex-col gap-y-2 ${translationBelow ? '' : `${sideBySideBreakpoint}:flex-row ${sideBySideGapClass}`} ${alignedReaderLayout && !translationBelow ? `${sideBySideBreakpoint}:items-start` : translationBelow ? '' : `${sideBySideBreakpoint}:items-center`}`}
        style={sideBySideGapStyle}
      >
        <div
          className={centered ? 'w-max max-w-full min-w-0 text-center' : 'min-w-0 text-start'}
          dir={sourceDir}
          style={centered ? undefined : { flexBasis: 0, flexGrow: l2Grow, flexShrink: 1 }}
          ref={l2Ref}
          data-reader-speech-active={readerPlayback?.active || undefined}
        >
          {children}
        </div>
        {resizable && hasSideColumn && !translationBelow && (
          <TranslationSplitHandle
            ratio={translationSplit!}
            showGrip={showSplitGrip}
            gap={sideBySideGapPx}
            direction={sourceDir}
            onChange={onTranslationSplitChange!}
            onCommit={onTranslationSplitCommit}
          />
        )}
        {hasSideColumn && (
          <div
            data-reader-translation-column={reserveTranslationColumn || undefined}
            className={centered
              ? `w-full whitespace-pre-line text-center text-muted-foreground ${translationClass}`
              : `min-w-0 whitespace-pre-line text-start ${translationBelow ? '' : `${sideBySideBreakpoint}:pt-0`} text-muted-foreground ${translationClass}`}
            lang={translationGlyphLang}
            dir={translationDir}
            style={
              centered
                ? { fontSize: `${translationFontSize ?? (translationRatio * l2Scale)}rem`, lineHeight: scaleLeading ? stackedLeading : translationLeading }
                : useAlignedTranslation
                ? { flexBasis: 0, flexGrow: trGrow, flexShrink: 1, lineHeight: translationLeading }
                : { fontSize: `${translationFontSize ?? (translationRatio * l2Scale)}rem`, flexBasis: 0, flexGrow: trGrow, flexShrink: 1, lineHeight: scaleLeading ? stackedLeading : translationLeading }
            }
          >
            {useAlignedTranslation && aligned ? (
              <AlignedTranslation
                text={aligned.text}
                map={aligned.map}
                active={aligned.active}
                measureNonce={aligned.measureNonce}
                anchorRef={l2Ref}
                translationFactor={translationRatio}
              />
            ) : renderColumn && aligned ? (
              <SegmentedTranslation text={aligned.text} map={aligned.map} active={aligned.active} />
            ) : renderColumn ? (
              typeof translation === 'string' ? renderInlineMarkdown(translation) : translation
            ) : loadingColumn ? (
              <TranslationSkeleton
                text={text}
                className={translationClass.includes('text-center') ? 'items-center' : ''}
              />
            ) : null}
          </div>
        )}
      </div>

      {/* Action menu dropdown — controlled so any option click closes it
          immediately (Radix popovers don't auto-close on item click). */}
      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverTrigger
          className={`z-10 flex shrink-0 items-center justify-center rounded-md transition-all hover:bg-muted hover:text-foreground opacity-100 ${centered ? 'col-start-3 row-start-1 justify-self-end' : ''}`}
          style={{ width: ACTION_TRIGGER_SIZE_PX, height: triggerBoxPx }}
          aria-label={t('action.more')}
        >
          <MoreVertical style={{ width: triggerIconPx, height: triggerIconPx }} />
        </PopoverTrigger>
        <PopoverContent dir={translationDir} side="bottom" align="end" sideOffset={4} className="min-w-[180px] p-1">
          {menuItems.map((item) => (
            <button
              key={item.kind}
              onClick={() => {
                setMenuOpen(false);
                item.onClick();
              }}
              disabled={item.loading}
              className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground transition-colors hover:bg-muted disabled:opacity-50"
            >
              {item.loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <item.icon className="h-4 w-4 text-muted-foreground" />
              )}
              {item.label}
            </button>
          ))}
        </PopoverContent>
      </Popover>

      {standaloneOpen && !readerPlayback && <StandaloneTextSpeech text={text} language={l2Code} anchor={rowRef.current} onClose={closeStandalone} />}

      {/* "Ask AI" — the shared AiExplanation chat (the "Let DeepSeek Explain"
          component used everywhere else), auto-streaming a concise
          explanation and preloading the summarize / difficult expressions /
          grammar points presets. */}
      <Dialog open={askAiOpen} onOpenChange={setAskAiOpen}>
        <DialogContent className="flex h-[min(70vh,560px)] flex-col sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('action.let_ai_explain')}</DialogTitle>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <AiExplanation
              word={text}
              contextText={undefined}
              contextForm={undefined}
              entryFound={true}
              autoLoad
              followUpPresets={TEXT_ACTION_ASK_AI_PRESETS}
              initialPreset={TEXT_ACTION_ASK_AI_INITIAL_PRESET}
              readerContent={{
                text,
                page: text,
                chapter: null,
                bookUpToChapter: null,
              }}
            />
          </div>
        </DialogContent>
      </Dialog>

      {/* Translate result */}
      {activeAction === 'translate' && (translateText || translateError) && (
        <TranslatePanel
          translateText={translateText}
          translateError={translateError}
          textZoomFactor={textZoomFactor}
          onClose={() => { close(); resetTranslate(); }}
        />
      )}
    </div>
  );
}
