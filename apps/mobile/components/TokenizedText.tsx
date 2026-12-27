import type { TextLayoutEventData, NativeSyntheticEvent as ReaderLayoutEvent } from 'react-native';
import { anchorMobileReaderContext } from '@/lib/saved-source-navigation';
import React, { memo, useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { View, Text, Animated, Alert } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { useColorScheme } from 'nativewind';
import type { TokenCache } from '@langplayer/shared';
import type { DictionaryEntry } from '@langplayer/shared';
import type { VideoNote, SubtitleNoteMarker } from '@langplayer/shared';
import {
  colors,
  decomposeWordId,
  firstGloss,
  readerGloss,
  hslToHex,
  isSameEntryId,
  semanticColorsForMobile,
} from '@langplayer/shared';
import {
  baseCode,
  buildRuby,
  isPhoneticsEligible,
  kanaFormsForEntries,
  mergePhraseTokens,
  splitFootnotes,
  resolveByeonggi,
  rubyReading,
  type SubtitleContext,
  popupSelectionContext,
  sentenceForToken,
  readerContextTranslation,
  tokenMatchesAnyTerm,
  tokenMatchesReviewTarget,
  extractInlineMarkers,
} from '@langplayer/utils';
import type { RubySegment } from '@langplayer/utils';
import type { LemmatizedToken } from '@langplayer/shared';
import { lemmatizeText, prewarmLocalLemmatizer } from '@/lib/tokenizer';
import { enqueueLemmatize } from '@/lib/lemmatize-queue';
import { lookupOfflineManyByL2 } from '@/lib/dictionary-db';
import { isOfflineModeEnabled } from '@/lib/offline-mode';
import { transcriptSpacing } from '@/lib/transcript-spacing';
import { computeRubyLayout, typeFaceFontFamily, useMobileRubyColors } from '@/lib/ruby-layout';
import { isSavedQuizBlank } from '@/lib/quiz-blanking';
import { getWordDifficulty, type WordDifficulty } from '@/lib/word-difficulty';
import { PlainTokenSpan, RubyTextParagraphBlock, RubyTokenFlat, RubyTokenSpan, type ParagraphRun, type ParagraphTapAction, type PressWordHandler } from '@/components/tokenized-text-spans';
import { lineOffsets, type GridLine } from '@/lib/aligned-translation';
import { logPhoneticsSummary, logRubyRenderPath, logRenderedTokens, scheduleTreeLog } from '@/lib/tokenized-text-log';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { RareGlyphText } from '@/components/RareGlyphText';
import { useEffectiveOffline } from '@/contexts/SyncStatusContext';
import { useSpeech } from '@/hooks/use-speech';
import { useSavedWords } from '@/hooks/use-saved-words';
import { useOfflineDictionaryAvailable } from '@/hooks/use-offline-dictionary';
import { useProgressLevel } from '@/hooks/use-progress-level';
import { useT } from '@/hooks/use-t';
import { DictionaryPopup } from '@/components/dictionary/DictionaryPopup';
import {
  RubyText,
  RubyTextParagraph,
  isNativeRubyActive,
  isNativeRubyParagraphActive,
} from '@/components/RubyText';
import { tokenizedTextLogger, log as appLog } from '@/lib/logger';
import { PYTHON_API_URL } from '@/lib/api-url';
import { ZOOM_TO_REM } from '@/lib/text-scale';
import {
  enqueueLookupWords,
  getCachedEntries,
  getCacheVersion,
  getCachedEntryById,
  setCachedEntries,
} from '@/lib/dictionary-cache';
import { useEffectiveHighlightTerms, useHighlightKanaForms, getSavedFormIndex } from '@/hooks/use-highlight-forms';
import { fetchL1Gloss, getL1Gloss } from '@/lib/l1-gloss';
import { getConverter, getSimplifiedConverter, detectChineseScript } from '@/lib/chinese-script';
import { collectRareCodePoints, glyphLangTag, isHanLanguage } from '@langplayer/shared';
// (glyphFontFamily from '@/lib/glyph-font' no longer used — the base uses the
// system font and the L2 language tag drives the correct CJK fallback.)
import { buildSelectionMap, selectionSourceOffset, selectionTermAt } from '@/lib/selection-map';
import type { SavedWordMeta } from '@/contexts/SavedWordsContext';
import type { EpubFormatRange } from '@/lib/epub-parser';
import { NoteBadge, NotePopup } from '@/components/note-popup';
import { BlankField, InlineBlankText } from '@/components/textbook/BlankField';
import { useTextbookTask } from '@/components/textbook/task-provider';

const { log, logwarn } = tokenizedTextLogger;
const NATIVE_RUBY_ACTIVE = isNativeRubyActive();
const NATIVE_PARAGRAPH_ACTIVE = isNativeRubyParagraphActive();

/** Dev-only one-shot ruby line-pitch log keys (see RUBY-PITCH below). */
const rubyPitchLoggedRef = { current: new Set<string>() };


export interface TokenizedTextProps {
  text: string;
  l2Code: string;
  /** Video annotations referenced by `[n]` markers in subtitles (SPEC-093).
   *  When provided, `[n]` markers are stripped from the rendered text and each
   *  renders as a solid-circle badge that opens a note dialog on tap. */
  notes?: VideoNote[];
  subtitleContext?: SubtitleContext;
  highlightTerms?: string[];
  /** Exact UTF-16 source range for an occurrence in dictionary Context. */
  highlightSourceRange?: { start: number; end: number };
  /** Entry ids (e.g. the saved word's id) to highlight by dictionary
   *  resolution, matching web's tokenized-text.tsx. Catches inflected
   *  surfaces whose lemma resolves to the target entry even when the exact
   *  surface form isn't in `highlightTerms`. */
  highlightEntryIds?: string[];
  /** Pre-computed lemmatized tokens — when set, skips all API calls. */
  tokens?: LemmatizedToken[];
  /** Video-level token cache from /lemmatize-video-normalized (optional optimization). */
  tokenCache?: TokenCache;
  /** Whether the token cache has finished loading. When false and tokenCache
   *  is provided, the component shows plain text without calling the API. */
  tokenCacheLoaded?: boolean;
  /** When true, skip this component's own lemmatization queue — the parent
   *  (e.g. reader pagination) is the lemmatization authority and supplies
   *  tokens via the `tokens` prop once a block is near the viewport
   *  (SPEC-019 O2 lazy loading). */
  /**
   * How a `{{bN}}` blank answered from a pictureSet is printed (SPEC-095): `slot` is
   * the illustration box a passage prints (B ➎/➏), `cell` the small tappable blank a
   * map pin, numbered row or table cell prints (A ➊/➋/➌, C ➊/➋). The caller knows
   * which printing the workbook used; both variants open the same picture-choice
   * dialog.
   */
  blankVariant?: 'slot' | 'cell';
  deferTokenization?: boolean;
  /** Karaoke progress for the active subtitle line: 0 (start) to 1 (end).
   *  When undefined, karaoke is off. */
  karaokeProgress?: number;
  /** Opacity for words not reached yet by karaoke. Band mode uses a higher
   *  value so unspoken words remain readable over the dark overlay. */
  karaokeDimOpacity?: number;
  /**
   * Line-height (leading) multiplier for tokenized text (1–2). Defaults to
   * the display-settings value (1.625×).
   */
  leading?: number;
  /** testID for the outermost container — enables E2E selectors like "subtitle-line-0". */
  testID?: string;
  /** When true, highlighted (target) words show their phonetics too. Used by
   *  the review card to reveal phonetics on the highlighted word when the
   *  card is flipped (SPEC-049 §6.1). Default false. */
  phoneticsOnHighlight?: boolean;
  /** EPUB inline link ranges mapped onto `text` (SPEC-049 §9.7). */
  formats?: EpubFormatRange[];
  /** Follow an in-book link when a linked token is tapped. */
  onOpenLink?: (href: string) => void;
  /** When false, forces phonetics/furigana off (AI explanation plain spans). */
  phonetics?: boolean;
  /** When false, saved words are not highlighted (no yellow background).
   *  Defaults to true — saved words highlight as usual. Used by AI explanations. */
  highlightSaved?: boolean;
  /** Review target matching must not treat unrelated words as substrings. */
  strictReviewHighlight?: boolean;
  /** Overrides the user's quick-gloss setting when provided. */
  glossTranslation?: string | null;
  /** Translated reader block. Null means the block translation is pending. */
  readerTranslation?: string | null;
  quickGloss?: boolean;
  /** Overrides the user's interlinear-definition setting when provided. */
  showDefinition?: boolean;
  /** Overrides the user's byeonggi (hanja/hán tự) setting when provided. */
  byeonggi?: boolean;
  /** Overrides the tokenized-text mode. AI explanations pass 'normal' so
   *  quiz blanking never appears. */
  mode?: 'normal' | 'quiz';
  /** When true, highlighted tokens render as a blank instead of their text
   *  (e.g. the SRS spell-mode context, "highlighted term as blank"). The blank
   *  width matches the token's text length. Defaults to false. */
  blankHighlighted?: boolean;
  /** When true, the quick gloss still renders after a blanked highlighted token
   *  (SRS spell/scrabble card front — the blank hides the spelling, not the
   *  meaning). Ignored unless the learner's quick-gloss setting is on. Defaults
   *  to false, so quiz blanks keep hiding their gloss. */
  quickGlossOnBlank?: boolean;
  /** When true, renders the L2 token text bold (AI explanation spans). */
  bold?: boolean;
  /** Extra multiplier on top of the user's zoom setting. Defaults to 1 (user
   *  zoom alone); only single-line subtitles pass 1.33. SPEC-051: this is the
   *  only allowed non-default value. */
  textScale?: number;
  /** Horizontal alignment for the rendered token block. This is passed
   *  through to the internal ruby/plain/native renderers instead of relying
   *  on a parent View's alignment. */
  textAlign?: 'left' | 'center' | 'right';
  /** Inline tokenized text (e.g. AI explanation spans): no user-zoom scaling
   *  and no leading — inherit from the parent text. SPEC-051 §Target behavior. */
  inline?: boolean;
  /** Explicit font size (px) for inline text. Inline normally inherits the
   *  parent Text's size, but the ruby/definition path renders tokens inside
   *  Views where inheritance can't reach them — pass the parent's size here
   *  (e.g. the settings preview scaled by the user's zoom). */
  inlineFontSize?: number;
  /** Tailwind text color class for the L2 text. Defaults to `text-foreground`
   *  (used by the on-video subtitle band to render white text). */
  textColor?: string;
  /** Called with the char range (in `text`) of the tapped token, or null when
   *  the range can't be reconstructed. Web parity of onTokenHover, adapted to
   *  touch (SPEC-082 Task 4: reader translation-sentence highlight). */
  onTokenPress?: (range: { start: number; end: number } | null) => void;
  /** When true, enables native drag-selection on the tokenized text: a
   *  non-collapsed selection opens the dictionary popup with the selected
   *  text as the lookup term (SPEC-033 port — SPEC-084 Task 4, web parity of
   *  the `selectionDictionary` prop). Selection supersedes the token popup
   *  and vice versa. In selection-enabled contexts the paragraph/plain
   *  render paths suppress byeonggi/quick-gloss so selection offsets map
   *  exactly to the source text. */
  selectionDictionary?: boolean;
  /** Notify the transcript while a native phrase selection is being adjusted. */
  onSelectionActivity?: () => void;
  /** Align native text with the transcript or preview action menu. */
  alignWithActionMenu?: boolean;
  /** When true, indents the first line by one em (U+3000 ideographic space
   *  prefix) — EPUB paragraph typography (SPEC-082 Task 5, web
   *  `[&_p]:indent-[1em]` parity). Rendering-only: `text`/`tokens` unchanged. */
  leadingIndent?: boolean;
  /** Reports the rendered L2 line grid (paragraph and plain-text render
   *  paths only) — readers use it to baseline-align the translation column
   *  (SPEC-082 web AlignedTranslation parity). Must be identity-stable: the
   *  component is memoized and this prop is compared by reference. */
  onLineGrid?: (lines: GridLine[]) => void;
  /** Diagnostic (SPEC-087): override the BASE text font for this block, so the
   *  tokenizer test can compare scripts. Passed straight to the native view. */
  debugFontFamily?: string | null;
  /** Diagnostic (SPEC-087): override the READING (furigana) font separately so
   *  the ruby's line contribution can be compared across fonts. */
  debugRubyFontFamily?: string | null;
  /** Diagnostic (SPEC-087): paint base runs yellow and readings cyan so the
   *  vertical space each takes is visible. */
  debugRubyMetrics?: boolean;
  /** When true, token taps do NOT open the dictionary popup. Used for
   *  tokenized text rendered inside the popup itself (the context-sentence
   *  card) where a nested popup would stack on top. */
  disablePopup?: boolean;
  /** Delegate a word tap to an existing dictionary dialog. */
  /** Reader-only opt-in to clear its lookup-linked translation on dismissal. */
  clearTokenHighlightOnDismiss?: boolean;
  onWordLookup?: (word: string, lemmas: string[], pronunciation: string | null, range?: { start: number; end: number } | null) => void;
  onSelectionLookup?: (selection: string, range?: { start: number; end: number } | null) => void;
  onReadFromHere?: (offset: number) => void;
  /** Reader/video attribution context threaded to the dictionary popup's save
   *  flow: saved words carry `ctx.textTitle` (book/chapter/webpage/image
   *  title) and, from a video surface, `ctx.starttime`/`youtube_id`/
   *  `videoTitle` — web parity of the `context` prop on apps/web
   *  TokenizedText (apps/web/src/components/tokenized-text.tsx), which is a
   *  `Partial<SavedWordContext>`. */
  ctx?: Partial<import('@langplayer/shared').SavedWordContext>;
}

/**
 * Renders text as tappable word tokens with lemmatization via `lemmatizeText()`.
 *
 * Lemma resolution pipeline (SPEC-018):
 *   1. Pre-computed `tokens` prop (skip all resolution)
 *   2. Video token cache (`tokenCache` prop, for playback optimization)
 *   3. `lemmatizeText()` — server-first (POST /lemmatize-normalized, 3s timeout),
 *      falls back to local regex split + surface-as-lemma / arabic-stem
 *
 * Includes a built-in dictionary popup — tapping any word opens the
 * dictionary lookup. No `onWordPress` prop needed (matches Next.js).
 *
 * While loading, shows plain undivided text.
 */
function TokenizedTextImpl({ text: rawText, subtitleContext, l2Code, highlightTerms, highlightSourceRange, highlightEntryIds, tokens: preloadedTokens, tokenCache, tokenCacheLoaded, deferTokenization = false, blankVariant = 'slot', karaokeProgress, karaokeDimOpacity = 0.4, leading, testID, phoneticsOnHighlight = false, formats, onOpenLink, phonetics: phoneticsOverride, highlightSaved, strictReviewHighlight = false, glossTranslation, readerTranslation, quickGloss: quickGlossOverride, showDefinition: showDefinitionOverride, byeonggi: byeonggiOverride, mode: modeOverride, blankHighlighted = false, quickGlossOnBlank = false, bold, textScale, textAlign = 'left', inline = false, inlineFontSize, textColor = 'text-foreground', onTokenPress, clearTokenHighlightOnDismiss = false, onWordLookup, onSelectionLookup, onReadFromHere, alignWithActionMenu = false, selectionDictionary = false, onSelectionActivity, leadingIndent = false, onLineGrid, debugFontFamily, debugRubyFontFamily, debugRubyMetrics, disablePopup = false, ctx, notes }: TokenizedTextProps) {
  const t = useT();
  // SPEC-093 / SPEC-095: strip inline markers from the text *before*
  // tokenization so the lemmatizer never sees marker junk, recording each
  // marker's char offset in the clean text. Each marker then becomes an inline
  // element at exactly that offset (see renderItems + render loop below).
  //
  // Notes (`[n]`, opt-in via the `notes` prop) and textbook blanks (`{{bN}}`,
  // opt-in via a task context) are extracted in a SINGLE pass: running the two
  // extractors in sequence would leave the first one's offsets stale as soon as
  // a marker of the other kind preceded it.
  //
  // The task context is read directly rather than through a prop, which is why
  // this feature needed no change to `tokenizedTextPropsEqual` below. That is
  // only safe because the provider's value is stable for the life of an
  // attempt — see the note on the comparator at the bottom of this file.
  const textbook = useTextbookTask();
  const wantBlanks = textbook !== null;
  const inlineContext = useMemo(
    () => extractInlineMarkers(rawText, { notes: Boolean(notes?.length), blanks: wantBlanks }),
    [rawText, notes, wantBlanks],
  );
  const noteById = useMemo(
    () => new Map((notes ?? []).map((n) => [n.id, n])),
    [notes],
  );
  const noteMarkers = useMemo<SubtitleNoteMarker[]>(
    () => inlineContext.noteMarkers.map((m) => ({ id: m.id, index: m.index, note: noteById.get(m.id)?.note ?? '' })),
    [inlineContext.noteMarkers, noteById],
  );
  const blankMarkers = inlineContext.blankMarkers;
  const text = inlineContext.cleanText;
  const reportPlainLineGrid = useCallback((event: ReaderLayoutEvent<TextLayoutEventData>) => {
    if (!onLineGrid) return;
    const lines = event.nativeEvent.lines;
    const offsets = lineOffsets(rawText, lines);
    onLineGrid(lines.map((l, i) => ({ y: l.y, height: l.height, ascender: l.ascender, ...offsets[i] })));
  }, [onLineGrid, rawText]);
  const [selectedNote, setSelectedNote] = useState<SubtitleNoteMarker | null>(null);
  const [rawTokens, setTokens] = useState<LemmatizedToken[]>(preloadedTokens ?? []);
  const tokens = useMemo(() => splitFootnotes(rawTokens), [rawTokens]);
  const [loading, setLoading] = useState(!preloadedTokens && !deferTokenization);
  const captureKey = JSON.stringify([text,l2Code,ctx?.readerKind,ctx?.textTitle,ctx?.youtube_id,ctx?.videoTitle,ctx?.starttime,ctx?.source]);
  const [popupCapture, setPopupCapture] = useState<{key:string;sentence?:string;anchor?:ReturnType<typeof anchorMobileReaderContext>}|null>(null);
  const captureCurrent = popupCapture?.key === captureKey;
  const [selectedWord, setSelectedWord] = useState<string | null>(null);
  const [selectedLemma, setSelectedLemma] = useState<string | null>(null);
  // Every lemma analysis of the tapped token (SPEC-132) — the popup looks all
  // of them up, so a French "fréquente" shows both "fréquent" (adj) and
  // "fréquenter" (verb). `selectedLemma` stays the primary one for other uses.
  const [selectedLemmas, setSelectedLemmas] = useState<string[] | null>(null);
  const [selectedTokenPron, setSelectedTokenPron] = useState<string | null>(null);
  const [selectedLinkUrl, setSelectedLinkUrl] = useState<string | null>(null);
  const [selectedTokenIndex, setSelectedTokenIndex] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const popupOpenStartRef = useRef<number | null>(null);
  const popupCloseStartRef = useRef<number | null>(null);
  const popupRenderStartLoggedRef = useRef(false);

  // ── Selection dictionary (SPEC-084 Task 4) ──
  // Native selection events (RN Text onSelectionChange / native paragraph
  // onSelection) fire continuously while selection handles are dragged. The
  // popup opens only after the selection has been quiet for
  // SELECTION_SETTLE_MS so the user can finalize their drag handles first.
  // Web uses a 400 ms touch settle window (use-selection-popup.ts), but on
  // touch, 400 ms fires while you are still adjusting a handle — we want the
  // selection to feel finalized before the popup appears. ~1 s gives room to
  // read the highlighted span and nudge the handles without feeling laggy.
  const SELECTION_SETTLE_MS = 1000;
  const [textSelection, setTextSelection] = useState<{ start: number; end: number } | null>(null);
  const [clearSelectionNonce, setClearSelectionNonce] = useState(0);
  const pendingSelectionRef = useRef<{ start: number; end: number } | null>(null);
  const selectionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // DIAGNOSTIC (iOS single-char selection report, 2026-09-11): the dictionary
  // popup has exactly two triggers — a token tap (handlePressWord) and the
  // native "Look up" menu action (handleSelectionAction). Timestamping every
  // native selection event lets the token-tap log state how long ago the user
  // finished selecting, which distinguishes "the release tap opened the token
  // popup over the native menu" from "the menu action was invoked".
  const lastSelectionAtRef = useRef<number | null>(null);
  const lastSelectionRangeRef = useRef<{ start: number; end: number } | null>(null);
  const { speak } = useSpeech();

  // Clear any pending settle timer on unmount.
  useEffect(() => {
    return () => {
      if (selectionTimerRef.current) clearTimeout(selectionTimerRef.current);
    };
  }, []);

  // Reused blocks must never carry a previous tap onto another source/page.
  useEffect(() => {
    setTextSelection(null);
    setSelectedWord(null);
    setSelectedTokenIndex(null);
    pendingSelectionRef.current=null;
    if(selectionTimerRef.current)clearTimeout(selectionTimerRef.current);
  }, [captureKey]);
  const loadingRef = useRef(false);
  const lastTextRef = useRef(text);
  const tokenCacheRef = useRef(tokenCache); // stable access without deps churn
  tokenCacheRef.current = tokenCache;
  const effectiveOffline = useEffectiveOffline();
  const dictAvailable = useOfflineDictionaryAvailable(l2Code);
  // Offline + no downloaded dictionary: words can't be interactive. Render
  // plain text immediately (no pulsing tokenization) and explain on tap.
  const offlineNoDict = effectiveOffline && dictAvailable === false;

  // Warm the per-language SQLite handle (including its one-time schema
  // migration) as early as possible — on mount and again once availability
  // resolves — so the first popup tap doesn't pay the open cost on the hot
  // path. openOfflineDictionaryDB is a no-op when no file exists yet.
  useEffect(() => {
    void import('@/lib/dictionary-db')
      .then(({ openOfflineDictionaryDB }) => openOfflineDictionaryDB(l2Code))
      .catch(() => {});
  }, [l2Code, dictAvailable]);

  // Opacity pulse shown while lemmatization is in flight.
  const pulseAnim = useRef(new Animated.Value(0.4)).current;

  useEffect(() => {
    if (!loading || selectionDictionary) {
      pulseAnim.setValue(0.4);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1, duration: 650, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 0.4, duration: 650, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [loading, pulseAnim, selectionDictionary]);

  const { l1Lang } = useLanguage();



  // ── Settings (matches Next.js) ──
  const { getL2, tokenizedText: tokenSettings } = useSettingsContext();
  const rubyColors = useMobileRubyColors();
  const overlayText = textColor === 'text-primary-foreground';
  const rubyForeground = overlayText ? rubyColors.primaryForeground : rubyColors.foreground;
  const rubyMutedForeground = overlayText ? rubyColors.primaryForeground : rubyColors.mutedForeground;
  // Highlighted text (SPEC-046 §1.4): the same two tokens the className paths
  // use, resolved to hex for the native paragraph runs.
  const highlightForegroundHex = overlayText ? rubyColors.primaryForeground : rubyColors.highlightForeground;
  const l2Settings = getL2(l2Code);
  const phonetics = l2Settings.tokenSpan.phonetics;
  // Spanish and every other suppressed language keep a stored phonetics mode
  // (the default is "ruby") even though the settings UI is hidden for them.
  // Gate the display mode, not just the reading itself: without this the
  // layout still enters ruby mode and reserves its reading band above every
  // line, leaving top-only spacing with no readings to show for it.
  const phoneticsEligible = isPhoneticsEligible(l2Code);
  const showPhonetics = phoneticsOverride === false
    ? false
    : phoneticsEligible && phonetics.show !== false;
  const replaceWithPhonetics = phoneticsOverride === false
    ? false
    : phoneticsEligible && phonetics.show === 'word';
  const popupEnabled = disablePopup ? false : tokenSettings.enabled;
  const quizMode = modeOverride === undefined ? tokenSettings.mode === 'quiz' : modeOverride === 'quiz';

  // ── hardWords filter + quickGloss (Phase 2: SPEC-019) ──
  const quickGlossEnabled = quickGlossOverride ?? tokenSettings.quickGloss;
  const showDefinition = showDefinitionOverride ?? l2Settings.tokenSpan.definition.show;
  // SPEC-084: in selection-enabled contexts, byeonggi/quick-gloss are hidden
  // in the selectable render paths (paragraph + plain, both require
  // !showDefinition) so the native selection string equals displayTexts +
  // indent exactly — the selection map depends on that equality. The ruby
  // View path (showDefinition on) has no native selection, so it keeps its
  // decorations.
  const suppressSelectionDecorations = selectionDictionary && !showDefinition;
  const phoneticsConditions = phonetics.conditions;
  const userLevel = useProgressLevel(l2Code);
  const { savedWords } = useSavedWords();
  const { matchToken, phrasesIn } = getSavedFormIndex(savedWords[l2Code]);

  // ── Chinese script conversion (Phase 3: SPEC-019) ──
  const isChinese = baseCode(l2Code) === 'zh';
  const useTraditional = isChinese && l2Settings.display.traditional;
  const glyphLang = glyphLangTag(l2Code, isHanLanguage(l2Code) && l2Settings.display.traditional);

  // Pre-convert all unique token texts to the preferred script (OpenCC is
  // lazy-loaded). Bidirectional per ADR-0019: traditional when
  // useTraditional, simplified otherwise.
  const [convertedTexts, setConvertedTexts] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    if (!isChinese || tokens.length === 0) {
      setConvertedTexts(new Map());
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        // Detect the source script so we SKIP conversion when the source
        // already matches the user's preference. OpenCC's script-level t→cn
        // is NOT idempotent on already-simplified text — it over-simplifies
        // the ambiguous 乾 → 干 (the "dry/gān" reading), corrupting an
        // already-simplified name like 孙乾. Detecting the dominant source
        // script (ties resolve to simplified) avoids re-simplifying it.
        // ADR-0019.
        const detected = await detectChineseScript(text);
        if (cancelled) return;
        const preferred = useTraditional ? 'traditional' : 'simplified';
        if (detected === preferred) {
          // Source already matches preference — keep the original token text
          // (empty map → lookup falls back to the original), so ambiguous
          // characters like 乾 are not needlessly re-simplified.
          setConvertedTexts(new Map());
          return;
        }
        // Otherwise convert toward the preferred script. cn→t when traditional
        // is preferred; t→cn when simplified is preferred.
        const converter = useTraditional ? await getConverter() : await getSimplifiedConverter();
        if (cancelled) return;
        const uniqueTexts = [...new Set(tokens.map(t => t.text))];
        const mapping = new Map<string, string>();
        for (const tokenText of uniqueTexts) {
          mapping.set(tokenText, converter(tokenText));
        }
        if (!cancelled) setConvertedTexts(mapping);
      } catch {
        logwarn(`[LP Mobile] ⚠️ Chinese script conversion failed — falling back to original text`);
        // OpenCC failed to load — fall back to original text (map stays empty)
      }
    })();
    return () => { cancelled = true; };
  }, [tokens, useTraditional, isChinese, l2Code, text]);

  const byeonggiEnabled = byeonggiOverride ?? (l2Settings.display.byeonggi !== false);

  // Quiz mode: track which tokens have been revealed
  const [revealedTokens, setRevealedTokens] = useState<Set<number>>(new Set());
  // Plain-text branch: pressed-token index for immediate touch feedback.
  const [pressedTokenIndex, setPressedTokenIndex] = useState<number | null>(null);
  // Batch dictionary lookup layer (matches web's tokenized-text.tsx)
  const [cacheVersion, setCacheVersion] = useState(0);
  // L1-translated quick glosses keyed by lookup text (non-English UI only).
  const [l1Definitions, setL1Glosses] = useState<Record<string, string[]>>({});
  const l1Glosses = useMemo(() => Object.fromEntries(
    Object.entries(l1Definitions).map(([key, defs]) => [key, readerGloss(defs, glossTranslation)]),
  ), [l1Definitions, glossTranslation]);

  // ── Computed text styles from zoom + typeFace settings ──
  const textStyle = useMemo(() => {
    const zoom = tokenSettings.zoom;
    const zoomRem = ZOOM_TO_REM[zoom] ?? 1;
    // Matches web: block-level text is user zoom × textScale (1 default,
    // 1.33 for single-line subtitles). Inline text has no size of its own —
    // it inherits from the parent Text.
    const effectiveScale = (textScale ?? 1) * zoomRem;
    const style: { fontSize?: number; fontFamily?: string; lineHeight?: number; fontWeight?: 'normal' | 'bold'; textAlign?: 'left' | 'center' | 'right' } = { textAlign };
    if (inlineFontSize !== undefined) {
      style.fontSize = inlineFontSize;
    } else if (!inline) {
      style.fontSize = 16 * effectiveScale;
    }

    // Resolved per-script family (serif → Songti/Noto Serif CJK for Han,
    // Georgia/'serif' otherwise). The resolved glyphLang tag picks the
    // regional face so the serif setting applies to CJK scripts too
    // (best-effort on Android — no built-in CJK serif there).
    const family = typeFaceFontFamily(tokenSettings.typeFace, glyphLang);
    if (family) style.fontFamily = family;
    // else: no fontFamily → the __system__ font. The L2 language tag (the
    // `language`/`lang` attributes on the paragraph and RN Text) drives Core
    // Text's CJK font fallback, which picks the correct script font and glyph
    // variants per language (SPEC-087). We do NOT force a per-script glyph
    // font here anymore — forcing Hiragino for ja made the line pitch grow
    // (45px vs the 39px pin) and broke consistent spacing across languages.
    // The system font's tighter metrics keep all languages on the same pitch.
    if (bold) {
      style.fontWeight = 'bold';
    }

    return style;
  }, [tokenSettings.zoom, tokenSettings.typeFace, textScale, inline, inlineFontSize, bold, glyphLang, textAlign]);

  // ── Leading ratio from prop (default: relaxed = 1.625) ──
  const effectiveLeading = leading ?? tokenSettings.leading ?? 1.625;
  const leadingRatio: number | undefined = inline ? undefined : effectiveLeading;
  // The plain render (loading / offline / rapid page flipping) must keep the
  // SAME line pitch the tokenized render will use — otherwise the page jumps
  // the moment readings appear. In ruby mode the reading band is added to the
  // base leading — the FULL band for the native paragraph (whose pinned line
  // box is baseLeading + readingBand = linePitch, see render below), and the
  // narrower View-column band (readingSize − rubyPull) when the JS column
  // fallback renders (Expo Go / native module missing — its columns are
  // baseLeading + readingSize − rubyPull tall).
  const baseFontSize = textStyle.fontSize ?? 16;
  const plainRubyLayout = computeRubyLayout(baseCode(l2Code), {
    fontSize: baseFontSize,
    lineHeight: leadingRatio ? Math.round(baseFontSize * leadingRatio) : undefined,
    showPhonetics,
    phoneticsShow: phonetics.show,
  });
  const fallbackBand = plainRubyLayout.isRubyMode
    ? (NATIVE_PARAGRAPH_ACTIVE ? plainRubyLayout.readingBand : plainRubyLayout.readingSize - plainRubyLayout.rubyPull)
    : 0;
  const fallbackLineHeight = leadingRatio
    ? Math.round(baseFontSize * leadingRatio) + fallbackBand
    : undefined;
  const fallbackStyle = fallbackLineHeight ? { lineHeight: fallbackLineHeight } : undefined;


  const savedRecordForToken = useCallback((token: LemmatizedToken): SavedWordMeta | undefined => {
    const base = baseCode(l2Code);
    return matchToken(token, base === 'es' ? text => getCachedEntries(base, text) : undefined);
  }, [matchToken, l2Code, cacheVersion]);

  // Resolve the exact dictionary entry behind a saved word record, from the
  // shared cache (the popup, review page, and offline hydration all index
  // entries by id) or the enriched canonicalEntry stored on the record.
  const resolveSavedEntry = useCallback((savedRecord: SavedWordMeta): DictionaryEntry | undefined => {
    const base = baseCode(l2Code);
    // Enriched entry stored on the record (saved-word cards) — only accept it
    // when it really is the saved entry (the API may return a scoped id).
    if (savedRecord.canonicalEntry && isSameEntryId(savedRecord.id, savedRecord.canonicalEntry.id, base)) {
      return savedRecord.canonicalEntry;
    }
    const tryIds = (id: string | undefined): DictionaryEntry | undefined => {
      if (!id) return undefined;
      return getCachedEntryById(l2Code, id) ?? getCachedEntryById(base, id);
    };
    const decomposed = decomposeWordId(savedRecord.id, base);
    return (
      tryIds(savedRecord.id) ??
      tryIds(savedRecord.entryId) ??
      (decomposed ? tryIds(decomposed.id) : undefined)
    );
  }, [l2Code]);

  // ── Per-token data from dictionary cache (byeonggi, gloss, reading) ──
  // When the token is a saved word, the definition/byeonggi/reading come from
  // the exact entry the user saved — multiple dictionary entries can match one
  // surface form, and the saved record pins the one the user chose. Falls
  // back to the first cached match for unsaved words (or when the saved
  // entry isn't resolvable yet).
  const getTokenEntryData = useCallback((token: LemmatizedToken) => {
    const base = baseCode(l2Code);
    if (!token.lemmas.length) {
      return {
        byeonggiText: null as string | null,
        firstDef: null as string | null,
        savedWordId: undefined as string | undefined,
        reading: null as string | null,
      };
    }

    const savedRecord = savedRecordForToken(token);
    const savedEntry = savedRecord ? resolveSavedEntry(savedRecord) : undefined;

    // Reading used for ruby / word-replace phonetics. One shared rule
    // (SPEC-136, @langplayer/utils): phonetics-suppressed languages get no
    // reading even when the saved entry carries IPA; for eligible languages the
    // saved entry's reading wins over the lemmatizer's, which is the fallback.
    const reading = rubyReading({
      tokenPronunciation: token.pronunciation,
      savedEntry,
      surface: token.text,
      l2Code,
    });

    // byeonggi follows the shared rules (packages/utils/han-script.ts):
    // per-language field, nothing when exact matches disagree, the saved entry
    // wins, kengdic comma lists / non-hanja values suppressed.
    const byeonggiFor = (entries: DictionaryEntry[] | null | undefined) =>
      resolveByeonggi({ base, entries, savedEntry });

    if (savedRecord && savedEntry?.definitions?.length) {
      return {
        byeonggiText: byeonggiFor([savedEntry]),
        firstDef: firstGloss(savedEntry.definitions),
        savedWordId: savedRecord.id,
        reading,
      };
    }

    const firstLemma = token.lemmas[0]!.lemma;
    // Cache/backend keys use the base L2 code (e.g. "zh" not "zh-Hans"), but
    // components may be mounted with the regional code. Check both so quick
    // glosses work everywhere (including video subtitles). Also check the
    // lowercase form — the batch lookup is case-sensitive on the server, while
    // Vietnamese lemmatization keeps sentence-initial capitals ("Bạn").
    const entries =
      getCachedEntries(l2Code, firstLemma) ??
      getCachedEntries(baseCode(l2Code), firstLemma) ??
      getCachedEntries(l2Code, firstLemma.toLowerCase()) ??
      getCachedEntries(baseCode(l2Code), firstLemma.toLowerCase());
    if (!entries || entries.length === 0) {
      // Try surface form if lemma didn't match
      const surfaceEntries =
        getCachedEntries(l2Code, token.text) ??
        getCachedEntries(baseCode(l2Code), token.text) ??
        getCachedEntries(l2Code, token.text.toLowerCase()) ??
        getCachedEntries(baseCode(l2Code), token.text.toLowerCase());
      if (surfaceEntries && surfaceEntries.length > 0) {
        const e = surfaceEntries[0]!;
        return {
          byeonggiText: byeonggiFor(surfaceEntries),
          firstDef: e.definitions ? firstGloss(e.definitions) : null,
          reading,
        };
      }
      return {
        byeonggiText: savedEntry ? byeonggiFor([savedEntry]) : null,
        firstDef: null,
        reading,
      };
    }
    const firstEntry = entries[0]!;
    return {
      byeonggiText: byeonggiFor(entries),
      firstDef: firstEntry.definitions ? firstGloss(firstEntry.definitions) : null,
      reading,
    };
  }, [l2Code, cacheVersion, savedRecordForToken, resolveSavedEntry]);

  // Saved phrase candidates — every saved form (head + inflections + per-
  // instance surface) that could span multiple tokens. The merge below
  // collapses exact token-boundary matches into one atomic token so
  // multi-token phrases (e.g. "got even with me" saved under "to get even
  // with someone") highlight as saved in the review context.
  const savedPhraseCandidates = useMemo(() => phrasesIn(text), [phrasesIn, text]);
  const highlightKanaForms = useHighlightKanaForms(highlightTerms, l2Code, cacheVersion);
  const effectiveHighlightTerms = useEffectiveHighlightTerms(highlightTerms, highlightKanaForms);

  // Merge saved multi-token phrases into atomic tokens (web parity): a saved
  // expression like しかるべき that the tokenizer split (しかる + べき) — or a
  // phrase spanning several tokens — becomes one token so it highlights as
  // saved in the source text immediately after saving from the selection
  // popup. mergePhraseTokens returns the SAME `tokens` identity when nothing
  // merges, so downstream memos stay stable. Formats are mapped over
  // displayTokens (tokenFormatMap below), so EPUB format ranges/links stay
  // aligned even when a merge happens.
  const displayTokens = useMemo(
    () => mergePhraseTokens(text, tokens, [...savedPhraseCandidates, ...highlightKanaForms]),
    [text, tokens, savedPhraseCandidates, highlightKanaForms],
  );

  // Sentence containing the tapped token — matches web's Intl.Segmenter
  // context instead of passing the whole block to the dictionary popup.
  const popupContext = popupCapture?.sentence ?? text;

  // Interleave note badges into the render order by the char offset each
  // marker occupies in the clean text (which is exactly what displayTokens
  // concatenate back to). Each badge is drawn at the token boundary where its
  // `[n]` marker was stripped from (SPEC-093).
  const renderItems = useMemo(() => {
    if (noteMarkers.length === 0 && blankMarkers.length === 0) {
      return displayTokens.map((_, i) => ({ kind: 'token' as const, tokenIndex: i }));
    }
    type MobileItem =
      | { kind: 'token'; tokenIndex: number }
      | { kind: 'note'; marker: SubtitleNoteMarker }
      | { kind: 'blank'; blankId: string };

    // Two independent marker streams, merged in offset order.
    const notes = [...noteMarkers].sort((a, b) => a.index - b.index);
    const blanks = [...blankMarkers].sort((a, b) => a.index - b.index);
    const items: MobileItem[] = [];
    let pos = 0;
    let ni = 0;
    let bi = 0;

    const flushUpTo = (limit: number) => {
      for (;;) {
        const note = notes[ni];
        const blank = blanks[bi];
        const noteReady = note !== undefined && note.index <= limit;
        const blankReady = blank !== undefined && blank.index <= limit;
        if (!noteReady && !blankReady) return;
        // At the same offset a note wins, matching the previous behaviour where
        // notes were the only interleaved kind.
        if (noteReady && (!blankReady || note!.index <= blank!.index)) {
          items.push({ kind: 'note', marker: note! });
          ni++;
        } else {
          items.push({ kind: 'blank', blankId: blank!.id });
          bi++;
        }
      }
    };

    for (let ti = 0; ti < displayTokens.length; ti++) {
      flushUpTo(pos);
      items.push({ kind: 'token', tokenIndex: ti });
      pos += displayTokens[ti]!.text.length;
    }
    flushUpTo(Number.POSITIVE_INFINITY);
    return items;
  }, [displayTokens, noteMarkers, blankMarkers]);

  // ── Map format ranges (links, highlights, markdown bold/italic/code) onto
  //    display-token indices. Merged saved phrases keep their exact source
  //    slice, so display tokens still concatenate back to `text`; when that
  //    invariant breaks (e.g. a tokenizer quirk), formats are not applied. ──
  const tokenFormatMap = useMemo<Array<{
    url?: string;
    highlight?: boolean;
    speech?: boolean;
    bold?: boolean;
    italic?: boolean;
    code?: boolean;
    strikethrough?: boolean;
  } | null>>(() => {
    if (!formats?.length || displayTokens.length === 0) return [];
    const total = displayTokens.reduce((sum, t) => sum + t.text.length, 0);
    if (total !== text.length) return [];
    let pos = 0;
    return displayTokens.map((token) => {
      let format: { url?: string; highlight?: boolean; speech?: boolean; bold?: boolean; italic?: boolean; code?: boolean; strikethrough?: boolean } | null = null;
      for (const f of formats) {
        if (pos < f.end && pos + token.text.length > f.start) {
          if (f.type === 'highlight') {
            format = { ...(format ?? {}), highlight: true };
          } else if (f.type === 'speech') {
            format = { ...(format ?? {}), speech: true };
          } else if (f.type === 'link') {
            format = { ...(format ?? {}), url: f.url };
          } else if (f.type === 'bold') {
            format = { ...(format ?? {}), bold: true };
          } else if (f.type === 'italic') {
            format = { ...(format ?? {}), italic: true };
          } else if (f.type === 'code') {
            format = { ...(format ?? {}), code: true };
          } else if (f.type === 'strikethrough') {
            format = { ...(format ?? {}), strikethrough: true };
          }
        }
      }
      pos += token.text.length;
      return format;
    });
  }, [formats, displayTokens, text]);

  // Char ranges of each display token in `text` (tokens concatenate back to
  // `text` or we bail). Only computed when a tap listener is attached
  // (SPEC-082 Task 4 — web tokenRanges parity).
  const tokenRanges = useMemo(() => {
    if (!onTokenPress && !readerTranslation && !highlightSourceRange && !onWordLookup) return null;
    if (highlightSourceRange && displayTokens.map(token => token.text).join('') !== text) return null;
    const total = displayTokens.reduce((sum, t) => sum + t.text.length, 0);
    if (total !== text.length) return null;
    let pos = 0;
    return displayTokens.map((t) => {
      const range = { start: pos, end: pos + t.text.length };
      pos = range.end;
      return range;
    });
  }, [displayTokens, text, onTokenPress, readerTranslation, highlightSourceRange, onWordLookup]);
  const highlightsOccurrence = (index: number) => {
    const range = tokenRanges?.[index];
    return !!(highlightSourceRange && range &&
      highlightSourceRange.start < range.end && range.start < highlightSourceRange.end);
  };

  // ── Rendered token structure (dev-only, once per text) ──
  useEffect(() => {
    logRenderedTokens(displayTokens, l2Code, text);
  }, [displayTokens, l2Code, text]);

  // Entry-id matching (web parity): highlight any token whose lemma (or
  // surface) resolves to one of the requested dictionary entries, so
  // inflected surfaces like 忠実な still highlight for the saved 忠実 entry.
  const highlightEntryIdSet = useMemo(
    () => new Set(highlightEntryIds ?? []),
    [highlightEntryIds],
  );
  const tokenHasTargetEntry = useCallback((token: LemmatizedToken): boolean => {
    if (highlightEntryIdSet.size === 0) return false;
    const base = baseCode(l2Code);
    const matches = (entries: DictionaryEntry[] | undefined): boolean =>
      !!entries?.some((e) =>
        (!strictReviewHighlight || e.match_type === 'exact' || e.match_type === 'lemma') &&
        [...highlightEntryIdSet].some((id) => isSameEntryId(id, e.id, base)),
      );
    for (const lemma of token.lemmas) {
      if (matches(getCachedEntries(base, lemma.lemma))) return true;
    }
    return matches(getCachedEntries(base, token.text));
  }, [highlightEntryIdSet, l2Code, cacheVersion, strictReviewHighlight]);

  // Search terms can appear inside compound tokens (e.g. 武侠 in 武侠片) —
  // highlight the whole token so the L2 matches the translation bold.
  const tokenMatchesOrContainsTerm = useCallback((token: LemmatizedToken): boolean => {
    if (strictReviewHighlight) return tokenMatchesReviewTarget(token, effectiveHighlightTerms, l2Code);
    if (tokenMatchesAnyTerm(token, effectiveHighlightTerms)) return true;
    const surface = token.text.toLowerCase();
    return (effectiveHighlightTerms ?? []).some((t) => {
      const form = t.toLowerCase();
      return form.length > 0 && surface.includes(form);
    });
  }, [effectiveHighlightTerms, strictReviewHighlight, l2Code]);

  // ── Highlight diagnostics (dev-only, once per text) ──
  // Review-card target words (e.g. しかるべき) can fail to highlight when the
  // lemmatizer splits them (しかる + べき). Two logs, both fired only in
  // target-highlight contexts (review card / entry-id highlight):
  //   1. HIGHLIGHT-MERGE — raw tokens, saved phrase candidates, and which
  //      candidates appear in the text but never become an atomic display
  //      token (the merge step in mergePhraseTokens failed or the form is
  //      missing from savedPhraseCandidates).
  //   2. HIGHLIGHT-VERDICT — per display-token predicates exactly as the
  //      render computes them (isSaved / isHighlighted / isSavedWord), so a
  //      missing highlight is traceable to either the merge or the match.
  const loggedHighlightDiagTexts = useRef(new Set<string>());
  useEffect(() => {
    if (!__DEV__) return;
    const key = `merge:${l2Code}:${text}`;
    if (loggedHighlightDiagTexts.current.has(key)) return;
    const terms = highlightTerms ?? [];
    if (terms.length === 0 && (highlightEntryIds?.length ?? 0) === 0) return;
    loggedHighlightDiagTexts.current.add(key);

    const mergedSurfaces = new Set(displayTokens.map((t) => t.text.toLowerCase()));
    const lowerText = text.toLowerCase();
    const missedPhrases = savedPhraseCandidates.filter((p) => {
      const lp = p.toLowerCase();
      return lp.length >= 2 && lowerText.includes(lp) && !mergedSurfaces.has(lp);
    });
    appLog(
      `[TokenizedText] 🔎 HIGHLIGHT-MERGE l2=${l2Code} text="${text.slice(0, 100)}"`,
      {
        rawTokens: tokens.map((t) => ({ text: t.text, lemmas: t.lemmas.map((l) => l.lemma) })),
        displayTokens: displayTokens.map((t) => ({ text: t.text, lemmas: t.lemmas.map((l) => l.lemma) })),
        highlightTerms: terms,
        highlightEntryIds: highlightEntryIds ?? [],
        savedPhraseCandidates: savedPhraseCandidates.slice(0, 50),
        missedPhrases,
      },
    );
  }, [displayTokens, tokens, savedPhraseCandidates, highlightTerms, highlightEntryIds, l2Code, text]);

  useEffect(() => {
    if (!__DEV__) return;
    const key = `verdict:${l2Code}:${text}`;
    if (loggedHighlightDiagTexts.current.has(key)) return;
    const terms = highlightTerms ?? [];
    if (terms.length === 0 && (highlightEntryIds?.length ?? 0) === 0) return;
    loggedHighlightDiagTexts.current.add(key);
    const verdicts = displayTokens.map((token) => {
      const isSaved = highlightSaved !== false && !!savedRecordForToken(token);
      const isHighlighted = tokenMatchesOrContainsTerm(token) || tokenHasTargetEntry(token);
      return {
        text: token.text,
        lemmas: token.lemmas.map((l) => l.lemma),
        isSaved,
        isHighlighted,
        isSavedWord: isSaved && !isHighlighted,
      };
    });
    appLog(
      `[TokenizedText] 🎯 HIGHLIGHT-VERDICT l2=${l2Code} text="${text.slice(0, 100)}"`,
      { highlightSaved, verdicts },
    );
  }, [displayTokens, savedRecordForToken, highlightTerms, highlightEntryIds, highlightSaved, tokenMatchesOrContainsTerm, tokenHasTargetEntry, l2Code, text]);

  // ── Phonetics filter: per-token hardWords check ──
  const shouldShowPhonetics = useCallback((token: LemmatizedToken): boolean => {
    if (token.lemmas.length === 0) return false;
    if (phoneticsConditions === 'always') return true;
    // hardWords — only show if word difficulty ≥ user level
    if (!userLevel || userLevel < 1) return true; // no level set → show all
    const diff = getWordDifficulty(l2Code, token.lemmas);
    if (diff.kind === 'not_cached') return false; // wait for async bulk lookup
    if (diff.kind === 'unclassified') return true; // unknown → treat as hard
    return diff.value >= userLevel;
  }, [phoneticsConditions, userLevel, l2Code]);

  // ── Selection dictionary (SPEC-084 Task 4) ──
  // Rendered→source map: reconstructs the exact string the selectable render
  // shows (displayTexts + optional indent) so native selection offsets produce
  // the displayed lookup term + a source offset for sentence context. The
  // per-token displayText logic MUST stay in sync with the render paths below
  // (script conversion, phonetics-replace, quiz blank).
  const selectionMap = useMemo(() => {
    if (!selectionDictionary) return null;
    return buildSelectionMap(
      displayTokens.map((token, i) => {
        const word = token.text;
        const tokenDisplayText = convertedTexts.get(word) ?? word;
        const isWordToken = token.lemmas.length > 0;
        const isHighlightedToken = highlightsOccurrence(i) || tokenMatchesOrContainsTerm(token) || tokenHasTargetEntry(token);
        // Effective reading: the saved entry's own reading when its head word is
        // exactly this surface form, otherwise the lemmatizer pronunciation.
        const { firstDef: tokenFirstDef, savedWordId: tokenSavedWordId, reading: tokenReading } =
          getTokenEntryData(token);
        const isSavedToken = highlightSaved !== false && !!savedRecordForToken(token);
        const quizBlanking = isSavedQuizBlank(quizMode, isSavedToken, isWordToken, revealedTokens.has(i));
        const isBlanked = quizBlanking || (isWordToken && blankHighlighted && isHighlightedToken);
        let displayText = tokenDisplayText;
        if (isBlanked) {
          displayText = '＿'.repeat(Math.max(1, word.length));
        } else if (
          replaceWithPhonetics && isWordToken && shouldShowPhonetics(token)
          && tokenReading && (!isHighlightedToken || phoneticsOnHighlight)
        ) {
          displayText = tokenReading;
        }
        // Path 1 (quick gloss shown in selection-enabled contexts): the native
        // paragraph now renders the gloss inline as a run, so `rendered` must
        // reproduce ` (‘def’) ` byte-for-byte to keep selection offsets correct.
        // Mirrors the paragraph path's showQuickGloss + gloss-run text exactly.
        if (isSavedToken && quickGlossEnabled && !quizBlanking && (!isHighlightedToken || quickGlossOnBlank)) {
          const firstLemma = token.lemmas[0]?.lemma;
          const firstDef = tokenFirstDef;
          const savedWordId = tokenSavedWordId;
          if (firstDef) {
            const l1GlossDef =
              l1Glosses[`${firstLemma ?? word}:${savedWordId ?? ''}`] ??
              l1Glosses[firstLemma ?? word] ??
              l1Glosses[word] ??
              null;
            const q = l1GlossDef ?? firstDef;
            displayText = `${displayText} (‘${q}’) `;
          }
        }
        return { text: token.text, displayText };
      }),
      !!leadingIndent,
    );
  }, [
    selectionDictionary, displayTokens, convertedTexts, quizMode, blankHighlighted, revealedTokens,
    replaceWithPhonetics, shouldShowPhonetics, phoneticsOnHighlight,
    tokenMatchesOrContainsTerm, tokenHasTargetEntry, leadingIndent,
    highlightSaved, savedRecordForToken, quickGlossEnabled, quickGlossOnBlank, l1Glosses, getTokenEntryData, tokenRanges, highlightSourceRange,
  ]);

  // Lookup term for the selection popup — the selected text as displayed
  // (web parity: visible glyphs/pronunciation are used as-is).
  const selectionTerm = textSelection && selectionMap
    ? selectionTermAt(selectionMap, textSelection.start, textSelection.end)
    : null;

  // Immediate-sentence context for the selection (mirrors the token path and
  // web's selectedTextContext: offset map first, substring-search fallback).
  const selectionContext = useMemo(() => {
    if (!textSelection || !selectionMap) return null;
    const term = selectionTermAt(selectionMap, textSelection.start, textSelection.end);
    if (!term.trim()) return null;
    const offset = selectionSourceOffset(selectionMap, textSelection.start);
    return popupSelectionContext(text,term,offset,baseCode(l2Code),subtitleContext);
  }, [textSelection, selectionMap, text, l2Code, subtitleContext]);
  const selectionAnchor=useMemo(()=>{
    const start=textSelection&&selectionMap?selectionSourceOffset(selectionMap,textSelection.start):null;
    return anchorMobileReaderContext(ctx,rawText,text,selectionTerm??'',selectionContext?.text??text,start==null||!selectionTerm?undefined:{start,end:start+selectionTerm.length});
  },[ctx,rawText,text,selectionTerm,selectionContext,textSelection,selectionMap]);

  // ── Phonetics debug summary (Japanese/Korean) — why is ruby/romanization missing? ──
  // Logged through the GLOBAL logger (appLog), not the tokenized-text domain:
  // defaultOff('tokenized-text') silences that domain unless
  // EXPO_PUBLIC_LOG_LEVEL_TOKENIZED_TEXT=3 is set, which made this summary
  // invisible by default.
  useEffect(() => {
    logPhoneticsSummary({
      tokens,
      l2Code,
      showPhonetics,
      phoneticsShow: phonetics.show,
      phoneticsConditions,
      userLevel,
      shouldShowPhonetics,
    });
  }, [tokens, l2Code, showPhonetics, phonetics.show, phoneticsConditions, userLevel, shouldShowPhonetics]);

  // ── Preloaded tokens: use directly ──
  useEffect(() => {
    if (preloadedTokens) {
      if (__DEV__ && preloadedTokens.length > 0) {
        const wordTokens = preloadedTokens.filter(t => t.lemmas.length > 0);
        const lemmaSample = wordTokens.slice(0, 10).map(t => `${t.text}→${t.lemmas[0]?.lemma}`).join(', ');
        log(`[TokenizedText] 📥 PRELOADED l2=${l2Code} total=${preloadedTokens.length} words=${wordTokens.length} lemmas=\"${lemmaSample}\"`);
      }
      setTokens(preloadedTokens);
      setLoading(false);
    }
  }, [preloadedTokens]);

  // ── Auto-fetch tokens when no preloaded tokens ──
  useEffect(() => {
    // Skip if tokens were preloaded externally
    if (preloadedTokens) return;
    // Parent-driven tokenization (reader pages): don't start our own queue
    // request — the parent only tokenizes blocks near the viewport and hands
    // tokens back through the `tokens` prop. Render plain text until then.
    if (deferTokenization) {
      setTokens([]);
      setLoading(false);
      loadingRef.current = false;
      return;
    }
    // Offline + no dictionary: don't attempt tokenization at all — plain
    // text immediately, no pulsing (a tap explains why).
    if (offlineNoDict) {
      setTokens([]);
      setLoading(false);
      loadingRef.current = false;
      return;
    }

    const effectiveText = text;
    if (!effectiveText.trim()) {
      setTokens([]);
      setLoading(false);
      return;
    }

    // Skip if text hasn't changed AND we already have real tokens (not the
    // placeholder set below while waiting for the video token cache to load).
    // Placeholder tokens have lemmas: [] for the whole line — no word is
    // interactive. When tokenCacheLoaded flips from false→true, this guard
    // must NOT block re-processing so the now-populated cache (or
    // lemmatizeText fallback) can replace the placeholder with real tokens.
    const hasRealTokens = tokens.length > 0 && tokens.some(t => t.lemmas.length > 0);
    if (effectiveText === lastTextRef.current && hasRealTokens) return;
    lastTextRef.current = effectiveText;

    // If a video-level token cache is provided but hasn't finished loading yet,
    // keep the pulsing state — don't fall back to API calls yet. When
    // tokenCacheLoaded flips to true, this effect re-fires and proceeds to the
    // cache / queued-batch pipeline (imported videos are already "loaded" with
    // an empty cache, so they skip straight to the queue).
    if (tokenCacheRef.current && tokenCacheLoaded === false) {
      setLoading(true);
      return;
    }

    const cacheKey = `${l2Code}:${effectiveText}`;

    // 1. Check video token cache (via stable ref to avoid dep churn)
    const tc = tokenCacheRef.current;
    if (tc) {
      const cached = tc.get(effectiveText);
      if (cached && cached.length > 0) {
        setTokens(cached);
        setLoading(false);
        return;
      }
    }

    // Cancel previous in-flight request
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    let cancelled = false;
    setLoading(true);

    // 2. Queued batch pipeline: visible lines flush together through
    //    /lemmatize-normalized/batch, falling back to lemmatizeText()
    //    (server-first, then local regex/stem fallback) on failure.
    enqueueLemmatize(effectiveText, l2Code)
      .then((result) => {
        if (!cancelled) {
          setTokens(result);
          setLoading(false);
          loadingRef.current = false;
        }
      })
      .catch(() => {
        // Batch and per-line fallback both failed — show plain text.
        if (!cancelled) {
          setTokens([{ text: effectiveText, lemmas: [] }]);
          setLoading(false);
          loadingRef.current = false;
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
      loadingRef.current = false;
    };
  }, [text, l2Code, preloadedTokens, tokenCacheLoaded, offlineNoDict, deferTokenization]);

  // ── Abort on unmount ──
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // ── Popup timing diagnostics ──
  useEffect(() => {
    if (selectedWord) {
      if (popupOpenStartRef.current !== null) {
        log(`[TokenizedText] ⏱ POPUP-OPEN render=${Date.now() - popupOpenStartRef.current}ms word="${selectedWord}"`);
        popupOpenStartRef.current = null;
        popupRenderStartLoggedRef.current = false;
      }
    } else if (popupCloseStartRef.current !== null) {
      log(`[TokenizedText] ⏱ POPUP-CLOSE render=${Date.now() - popupCloseStartRef.current}ms`);
      popupCloseStartRef.current = null;
    }
  }, [selectedWord]);

  // ── Stable token-press handlers (memoized tokens call these) ──
  const handlePressWord = useCallback<PressWordHandler>((index, word, lemma, pron, linkUrl) => {
    if (onWordLookup) {
      onWordLookup(word, displayTokens[index]?.lemmas.map(l => l.lemma) ?? (lemma ? [lemma] : []), pron, tokenRanges?.[index] ?? null);
      return;
    }
    popupOpenStartRef.current = Date.now();
    // SPEC-082 Task 4: report the tapped token's char range (or null when the
    // reconstruction guard fails) so the reader can highlight the paired
    // translation sentence.
    onTokenPress?.(tokenRanges?.[index] ?? null);
    // DEBUG (context segmentation): which path the popup context takes.
    const token = displayTokens[index];
    const context = token
      ? sentenceForToken(text, displayTokens, token, baseCode(l2Code), subtitleContext)
      : text;
    const sinceSelectionMs = lastSelectionAtRef.current === null
      ? null
      : Date.now() - lastSelectionAtRef.current;
    // DIAGNOSTIC, global logger on purpose (the `tokenized-text` domain is
    // default-OFF, so a domain line would never reach the Metro log).
    appLog(
      `[TokenizedText] 🖱 POPUP-TRIGGER=tap word="${word}" index=${index} sinceSelectionMs=${sinceSelectionMs ?? 'none'} lastSelection=${lastSelectionRangeRef.current ? `${lastSelectionRangeRef.current.start}-${lastSelectionRangeRef.current.end}` : 'none'}`,
    );
    log(
      `[TokenizedText] 📝 POPUP-OPEN word="${word}" index=${index} tokens=${displayTokens.length} textLen=${text.length} contextLen=${context.length} segmented=${context.length < text.length} context="${context.slice(0, 40)}"`,
    );
    setPopupCapture({key:captureKey,sentence:context,anchor:anchorMobileReaderContext(ctx,rawText,text,word,context,tokenRanges?.[index])});
    setSelectedWord(word);
    setSelectedTokenIndex(index);
    setSelectedLemma(lemma);
    setSelectedLemmas(
      displayTokens[index]?.lemmas.map((l) => l.lemma) ?? (lemma ? [lemma] : []),
    );
    setSelectedTokenPron(pron);
    setSelectedLinkUrl(linkUrl);
    // A token press supersedes the selection popup (web parity).
    setTextSelection(null);
    setClearSelectionNonce((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayTokens, text, onTokenPress, onWordLookup, tokenRanges, subtitleContext, l2Code,captureKey,ctx,rawText]);

  const handleReveal = useCallback((index: number) => {
    setRevealedTokens(prev => new Set(prev).add(index));
  }, []);

  // ── Selection dictionary (SPEC-084 Task 4) ──
  // The native selection context menu (Copy / Read Aloud / Look Up) is now the
  // tooltip (SPEC-033 revision): drag-selecting no longer auto-opens the popup.
  // onSelection just tracks the live range (so "Look up" can open the popup
  // with it) and dismisses a token popup while a non-collapsed selection is
  // active. The popup opens only when the user taps "Look up".
  const handleNativeSelection = useCallback((range: { start: number; end: number }) => {
    if (!selectionDictionary) return;
    if (range.start !== range.end) onSelectionActivity?.();
    pendingSelectionRef.current = range;
    lastSelectionAtRef.current = Date.now();
    lastSelectionRangeRef.current = range;
    // Global logger on purpose — see the POPUP-TRIGGER note.
    appLog(
      `[TokenizedText] 🖱 SELECTION-TRACK start=${range.start} end=${range.end} len=${range.end - range.start} t=${lastSelectionAtRef.current}`,
    );
    // A live selection supersedes the token popup (web parity).
    if (range.start !== range.end) {
      setSelectedWord(null);
      setSelectedTokenIndex(null);
      setSelectedLemma(null);
      setSelectedLemmas(null);
      setSelectedTokenPron(null);
      setSelectedLinkUrl(null);
    }
  }, [selectionDictionary, onSelectionActivity]);

  // Native context-menu action (SPEC-033 revision): "Look up" opens the popup;
  // "Read aloud" speaks the selected text. Copy is handled natively.
  const handleSelectionAction = useCallback((
    action: 'readAloud' | 'readFromHere' | 'lookUp',
    range: { start: number; end: number },
  ) => {
    if (!selectionDictionary || !selectionMap) return;
    // Global logger on purpose — see the POPUP-TRIGGER note.
    appLog(
      `[TokenizedText] 🖱 SELECTION-ACTION action=${action} start=${range.start} end=${range.end} len=${range.end - range.start}`,
    );
    if (action === 'readFromHere') {
      const start = selectionSourceOffset(selectionMap, Math.min(range.start, range.end));
      if (start !== null && onReadFromHere) {
        setClearSelectionNonce(n => n + 1);
        onReadFromHere(start);
      }
      return;
    }
    if (action === 'lookUp') {
      if (onSelectionLookup) {
        const term = selectionTermAt(selectionMap, range.start, range.end);
        if (term.trim()) {
          const start = selectionSourceOffset(selectionMap, range.start);
          onSelectionLookup(term, start !== null && text.slice(start, start + term.length) === term
            ? { start, end: start + term.length } : null);
          setClearSelectionNonce(n => n + 1);
        }
        return;
      }
      setPopupCapture({key:captureKey});
      setTextSelection(range);
      return;
    }
    // readAloud
    const term = selectionTermAt(selectionMap, range.start, range.end);
    if (term.trim()) speak(term, l2Code);
  }, [selectionDictionary, selectionMap, speak, l2Code, onSelectionLookup, onReadFromHere, text,captureKey]);

  // A new text selection supersedes the token dictionary popup (web parity).
  useEffect(() => {
    if (textSelection) {
      setSelectedWord(null);
      setSelectedTokenIndex(null);
      setSelectedLemma(null);
      setSelectedLemmas(null);
      setSelectedTokenPron(null);
      setSelectedLinkUrl(null);
    }
  }, [textSelection]);

  // Close the selection popup + collapse the native selection so a dismissed
  // popup cannot be re-triggered by a stray gesture on the highlight (web
  // clear() parity — SPEC-084 Task 1.3/2).
  const closeTextSelection = useCallback(() => {
    setTextSelection(null);
    setClearSelectionNonce((n) => n + 1);
  }, []);

  // ── Batch dictionary lookup after tokens are loaded ──
  // Gathers all unique lemmas and fetches dictionary entries in one request,
  // populating the shared cache for instant popups + byeonggi/gloss data.
  useEffect(() => {
    if (!tokens.length || loading) return;
    if (offlineNoDict) return;

    const uniqueLemmas = new Map<string, string>();
    for (const token of tokens) {
      for (const lemma of token.lemmas) {
        const t = lemma.lemma?.trim();
        if (!t || t.length === 0 || /^[\s\p{P}]+$/u.test(t)) continue;
        if (!uniqueLemmas.has(t)) {
          uniqueLemmas.set(t, lemma.part_of_speech ?? '');
        }
        // Batch lookup is case-sensitive, but Vietnamese (and other Latin
        // script) lemmatization keeps sentence-initial capitals. Enqueue the
        // lowercase form too so dictionary entries populate for "Bạn"/"bạn".
        const lower = t.toLowerCase();
        if (lower !== t && !uniqueLemmas.has(lower)) {
          uniqueLemmas.set(lower, lemma.part_of_speech ?? '');
        }
      }
      // Also include surface form if different from lemmas
      const surface = token.text.trim();
      if (surface && surface.length > 0 && !/^[\s\p{P}]+$/u.test(surface) && !uniqueLemmas.has(surface)) {
        uniqueLemmas.set(surface, '');
      }
      const surfaceLower = surface.toLowerCase();
      if (surfaceLower !== surface && !uniqueLemmas.has(surfaceLower)) {
        uniqueLemmas.set(surfaceLower, '');
      }
    }

    if (uniqueLemmas.size === 0) return;

    const words = Array.from(uniqueLemmas.keys()).map((text) => ({
      text,
      l2Code: baseCode(l2Code),
    }));
    const uncachedWords = words.filter((w) => !getCachedEntries(w.l2Code, w.text));

    // Offline-first: hydrate the shared cache from the downloaded dictionary
    // so popups and quick glosses work when Offline Mode blocks the network.
    // One batched exact-match query per language instead of one SQLite
    // round-trip per word (the popup still runs the full lookup on tap).
    const byL2 = new Map<string, string[]>();
    for (const w of uncachedWords) {
      const group = byL2.get(w.l2Code);
      if (group) group.push(w.text);
      else byL2.set(w.l2Code, [w.text]);
    }
    void Promise.all([...byL2.entries()].map(async ([l2, texts]) => {
      try {
        const hits = await lookupOfflineManyByL2(l2, texts);
        for (const [text, entries] of hits) {
          if (entries.length > 0) {
            setCachedEntries(l2, text, entries);
          }
        }
      } catch (e) {
        logwarn('[TokenizedText] ❌ offline batch cache hydration failed — l2:', l2, 'error:', (e as Error)?.message ?? e);
      }
    })).then(() => setCacheVersion(v => v + 1));

    // Queue with other visible lines' lemmas so one flush covers many lines
    // (still lazy — only lemmatized, i.e. visible, lines enqueue anything).
    // Offline Mode skips this: the local hydration above already filled the
    // cache, and the popup runs a full offline lookup on tap.
    if (!isOfflineModeEnabled()) {
      enqueueLookupWords(words, PYTHON_API_URL).then((queued) => { if (queued) setCacheVersion(v => v + 1); });
    }
  }, [tokens, loading, l2Code]);

  // Enqueue lookups for the highlight terms themselves, so their dictionary
  // entries (alternate / phonetic_detail.kana — e.g. しかるべき for 然るべき)
  // land in the cache and highlightKanaForms can bridge kanji-head ↔ kana-
  // surface matching in the context sentence.
  useEffect(() => {
    const terms = effectiveHighlightTerms ?? [];
    if (terms.length === 0 || isOfflineModeEnabled()) return;
    const base = baseCode(l2Code);
    enqueueLookupWords(
      terms.map((text) => ({ text, l2Code: base })),
      PYTHON_API_URL,
    ).then((queued) => { if (queued) setCacheVersion(v => v + 1); });
  }, [effectiveHighlightTerms, l2Code]);

  // ── Pre-warm local tokenizer machinery ──
  // Start loading the kuromoji data pack / dictionary headword set as soon
  // as tokenized text becomes visible, so the first line doesn't pay the
  // full one-time initialization cost (singletons dedupe concurrent calls).
  useEffect(() => {
    void prewarmLocalLemmatizer(l2Code);
  }, [l2Code]);

  // ── L1-translated quick gloss (matches web token-span) ──
  useEffect(() => {
    if (l1Lang.code === 'en' || !quickGlossEnabled) return;
    let cancelled = false;

    const pending: Array<{ lookupText: string; l1Key: string; preferredId?: string }> = [];
    const seen = new Set<string>();
    for (const token of tokens) {
      const lower = token.text.toLowerCase();
      if (!savedRecordForToken(token)) continue;
      const { firstDef, savedWordId } = getTokenEntryData(token);
      if (!firstDef) continue;
      const lookupText = token.lemmas[0]?.lemma || token.text;
      // Dedupe by (surface form, saved entry) — the same surface form can be
      // saved under two different entries, each needing its own L1 gloss.
      const dedupeKey = `${lower}:${savedWordId ?? ''}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      // Key the state by lookup text + saved entry so tokens of the same text
      // but different saved entries don't share a gloss.
      const l1Key = `${lookupText}:${savedWordId ?? ''}`;
      const cached = getL1Gloss(lookupText, l2Code, l1Lang.code, savedWordId);
      if (cached !== null) {
        setL1Glosses((prev) => (prev[l1Key] ? prev : { ...prev, [l1Key]: cached }));
      } else {
        pending.push({ lookupText, l1Key, preferredId: savedWordId });
      }
    }

    for (const { lookupText, l1Key, preferredId } of pending) {
      void fetchL1Gloss(lookupText, l2Code, l1Lang.code, preferredId).then((gloss) => {
        if (!cancelled && gloss) {
          setL1Glosses((prev) => (prev[l1Key] ? prev : { ...prev, [l1Key]: gloss }));
        }
      });
    }

    return () => { cancelled = true; };
  }, [tokens, cacheVersion, l1Lang.code, quickGlossEnabled, savedRecordForToken, getTokenEntryData]);

  // ── Popup open render timing (phase 1) ──
  // Log the moment this block's render actually begins after a token press,
  // so POPUP-OPEN splits into "JS thread busy before this render started"
  // (sincePress) vs "render + commit" (POPUP-OPEN minus sincePress).
  if (selectedWord && popupOpenStartRef.current !== null && !popupRenderStartLoggedRef.current) {
    popupRenderStartLoggedRef.current = true;
    log(`[TokenizedText] ⏱ POPUP-RENDER-START word="${selectedWord}" sincePress=${Date.now() - popupOpenStartRef.current}ms`);
  }

  // The reader can begin speaking while dictionary tokens are still loading.
  // Preserve the same foreground-only range in plain and native paragraph fallback.
  const speechFormat = formats?.find(f => f.type === 'speech');
  const plainSpeechSegments = (value: string, indent = 0) => {
    if (!speechFormat) return [{ text: value, speech: false }];
    const start = Math.max(0, Math.min(value.length, speechFormat.start + indent));
    const end = Math.max(start, Math.min(value.length, speechFormat.end + indent));
    return [
      { text: value.slice(0,start), speech: false },
      { text: value.slice(start,end), speech: true },
      { text: value.slice(end), speech: false },
    ].filter(segment => segment.text.length > 0);
  };
  const plainSpeechText = (value: string, indent = 0) => plainSpeechSegments(value, indent).map((segment, i) =>
    segment.speech ? <Text key={i} className="text-highlight-foreground">{segment.text}</Text> : segment.text,
  );

  // Offline without a downloaded dictionary: words can't be interactive.
  // Render plain text immediately and explain on tap — never show the
  // pulsing tokenization state in this case.
  if (offlineNoDict) {
    return (
      <Text
        lang={glyphLang}
        className={textColor}
        style={[textStyle, fallbackStyle]}
        onPress={() => Alert.alert(t('title.offline_dictionaries'), t('msg.offline_dictionary_required'))}
      >
        {plainSpeechText(text)}
      </Text>
    );
  }

  if (tokens.length > 0) {
    const isWord = (t: LemmatizedToken) => t.lemmas.length > 0;
    const rubyLayout = computeRubyLayout(baseCode(l2Code), {
      fontSize: textStyle.fontSize ?? 16,
      lineHeight: leadingRatio ? Math.round((textStyle.fontSize ?? 16) * leadingRatio) : undefined,
      showPhonetics,
      phoneticsShow: phonetics.show,
    });
    const { isRtl, tokenFontSize, readingSize, baseLeading, rubyPull, isRubyMode } = rubyLayout;
    // ── Line pitch (single source of truth: ruby-layout.ts computeRubyLayout) ──
    // CSS parity: a ruby line box is the base line box PLUS the annotation
    // above it — browsers grow the line to fit the reading instead of keeping
    // `fontSize × leading` and letting the reading overlap the previous line.
    // The native paragraph is pinned to linePitch and every line — ruby or
    // plain — gets the same box, so the grid stays uniform. The line grid the
    // translation column baseline-aligns to reports linePitch too (same value
    // as gridLineHeight below — no divergence between pin and grid).
    const paragraphLineHeight = rubyLayout.linePitch;
    const gridLineHeight = rubyLayout.linePitch;

    // ── Ruby pitch/fit diagnostics (dev, one-shot per layout) ──
    // Logs every input + the pinned box for the native paragraph so the
    // reading fit can be verified from the Metro log: the reading's glyph
    // body (readingBand) must fit inside `linePitch − baseLeading` — if lines
    // ever overlap again, this plus the native `line-grid-tk1` dump pinpoints
    // which side under-reserved. ARCH-030 line-box audit (2026-08-23).
    // Uses the GLOBAL logger: the tokenized-text domain is opt-in by default,
    // and this is exactly the log needed when text looks mis-pitched.
    if (__DEV__) {
      const pitchKey = `pitch:${l2Code}:${tokenFontSize}:${baseLeading}:${leadingRatio ?? ''}:${isRubyMode}`;
      if (!rubyPitchLoggedRef.current.has(pitchKey)) {
        rubyPitchLoggedRef.current.add(pitchKey);
        appLog(
          `[TokenizedText] 🔡 RUBY-PITCH l2=${l2Code} fontSize=${tokenFontSize} leading=${leadingRatio ?? 'inherit'} baseLeading=${baseLeading} readingSize=${readingSize} readingBand=${rubyLayout.readingBand} linePitch=${rubyLayout.linePitch} paragraphLineHeight=${paragraphLineHeight} gridLineHeight=${gridLineHeight} rubyMode=${isRubyMode}`,
        );
      }
    }

    // ── Karaoke: precompute spoken word count ──
    let wordCount = 0;
    let spokenWordCount = 0;
    if (karaokeProgress !== undefined) {
      wordCount = tokens.filter(t => isWord(t)).length;
      spokenWordCount = Math.floor(karaokeProgress * wordCount);
    }

    return (
      <>
        {/* View-based flex row: used for ruby readings-above-characters or
            interlinear definitions. SPEC-084: selectionDictionary also routes
            through here (and on to the native paragraph view) — RN's Text has
            no selection-change event, so the native paragraph is the only
            selection host for both ruby and plain render paths. */}
        {(showPhonetics && phonetics.show === 'ruby') || showDefinition || selectionDictionary ? (
          <View
            testID={testID}
            className="flex-row flex-wrap items-end"
            style={[
              isRtl ? { direction: 'rtl' } : undefined,
              textAlign === 'center' ? { justifyContent: 'center' } : textAlign === 'right' ? { justifyContent: 'flex-end' } : undefined,
            ]}
          >
            {(() => {
              let wordIndexSoFar = 0;
              // SPEC-093: when notes are present, bypass the single native
              // attributed-string paragraph (which cannot draw interactive
              // badges inline) and use the JS flex path so note badges render
              // as flex items between words.
              const hasNotes = noteMarkers.length > 0;
              // Textbook blanks are interactive inline widgets, so like note
              // badges they force the JS flex path: a single native attributed
              // string cannot host them.
              const hasBlanks = blankMarkers.length > 0;
              // Rare Han codepoints need the JS flex path: the native
              // attributed-string paragraph cannot host an inline chip, and a
              // missing glyph would render as a blank (SPEC-104).
              const hasRareGlyphs = displayTokens.some(
                (t) => collectRareCodePoints(t.text).length > 0,
              );
              const useParagraph =
                NATIVE_PARAGRAPH_ACTIVE && !showDefinition && !hasNotes && !hasBlanks && !hasRareGlyphs;
              // Dev-only: log the ruby render path once per change, so the
              // Metro log shows which path this build actually takes (native
              // paragraph / native per-token / JS fallback).
              logRubyRenderPath(
                NATIVE_RUBY_ACTIVE,
                NATIVE_PARAGRAPH_ACTIVE,
                useParagraph,
                showDefinition,
                isRubyMode,
              );
              const runs: ParagraphRun[] = [];
              // SPEC-082 Task 5: first-line indent as a leading non-tappable
              // run (U+3000 ideographic space = 1 em in CJK fonts).
              if (leadingIndent) {
                runs.push({
                  tokenId: -1,
                  text: '\u3000',
                  fontSize: tokenFontSize,
                  tappable: false,
                  color: rubyForeground,
                  readingColor: rubyForeground,
                  bold: false,
                  underline: false,
                  opacity: 1,
                });
              }
              const taps: Array<ParagraphTapAction | null> = [];
              const treeLines: string[] = [
                'TokenizedText',
                useParagraph
                  ? '└─ RubyTextParagraph (single native attributed string)'
                  : '└─ View flex-row flex-wrap items-end (line container)',
              ];
              const rendered = renderItems.map((item) => {
              // ── Textbook blank (SPEC-095): render the interactive blank
              // where its `{{bN}}` marker was stripped from the clean text.
              // Rendered as a sibling of the token views so the words on either
              // side stay tappable for the dictionary. ──
              if (item.kind === 'blank') {
                const blank = textbook?.task.blanks?.[item.blankId];
                // A marker with no matching blank spec renders nothing rather
                // than throwing; the content validator catches that case.
                if (!blank) return null;
                return (
                  <BlankField
                    key={`blank-${item.blankId}`}
                    blank={blank}
                    variant={blankVariant}
                  />
                );
              }
              // ── Note badge (SPEC-093): render the solid-circle marker where
              // a `[n]` note was stripped from the clean text. ──
              if (item.kind === 'note') {
                return (
                  <NoteBadge
                    key={`note-${item.marker.id}`}
                    id={item.marker.id}
                    muted={!item.marker.note}
                    onPress={() => { setSelectedWord(null); setSelectedTokenIndex(null); setSelectedNote(item.marker); }}
                  />
                );
              }
              const i = item.tokenIndex;
              const token = displayTokens[i]!;
              if (!isWord(token)) {
                const rangeHighlighted = !!tokenFormatMap[i]?.highlight;
                const speechHighlighted = !!tokenFormatMap[i]?.speech;
                // Whitespace gap tokens must get explicit dimensions: in this
                // View-based (ruby/definition) path every token is a flex
                // item, and Yoga collapses whitespace-only <Text> items to
                // zero width — words would render flush together (regression
                // surfaced with space-separated non-Latin text, e.g. Greek).
                const isSpace = token.text === ' ';
                const isTab = token.text === '\t';
                const isNewline = token.text === '\n';
                const whitespaceStyle = isSpace
                  ? { width: Math.max(2, Math.round(tokenFontSize * 0.28)) }
                  : isTab
                    ? { width: Math.max(2, Math.round(tokenFontSize * 1.1)) }
                    : isNewline
                      ? { flexBasis: '100%' as const, height: 0 }
                      : undefined;
                treeLines.push(`├─ [${i}] plain-Text "${token.text}" (non-word, bypasses RubyText)`);
                if (useParagraph) {
                  treeLines[treeLines.length - 1] = `├─ [${i}] plain-Text "${token.text}" (non-word, paragraph run)`;
                  runs.push({
                    tokenId: i,
                    text: isTab ? '  ' : token.text,
                    tappable: false,
                    color: rangeHighlighted || speechHighlighted ? highlightForegroundHex : rubyForeground,
                    ...(rangeHighlighted ? { background: rubyColors.highlight, backgroundAlpha: 1 } : {}),
                    readingColor: rubyMutedForeground,
                    bold: false,
                    underline: false,
                    opacity: 1,
                  });
                  taps.push(null);
                  return null;
                }
                return (
                  <View key={i} className={`items-center ${rangeHighlighted && !isNewline ? "bg-highlight" : ""}`} style={whitespaceStyle}>
                    {isRubyMode && !isNewline && (
                      <View style={{ height: readingSize, marginBottom: -rubyPull }} />
                    )}
                    {!isNewline && (
                      <Text lang={glyphLang} style={[textStyle, { lineHeight: baseLeading }]} className={rangeHighlighted || speechHighlighted ? "text-highlight-foreground" : textColor}><RareGlyphText text={token.text} /></Text>
                    )}
                    {/* Universal definition slot: when showDefinition is on, every token
                        gets a slot of the same height so all word texts share a baseline.
                        Punctuation gets an empty spacer. */}
                    {showDefinition && !isNewline && (
                      <View style={{ height: readingSize + 2 }} />
                    )}
                  </View>
                );
              }

              // Karaoke dimming for non-spoken words
              wordIndexSoFar++;
              const isKaraokeSpoken = karaokeProgress !== undefined ? wordIndexSoFar <= spokenWordCount : undefined;
              const isKaraokeDimmed = isKaraokeSpoken === false;

              const word = token.text;
              // Script conversion map is populated for both directions
              // (simplified or traditional preference); empty map = identity.
              const traditionalText = convertedTexts.get(word) ?? word;
              const isHighlighted =
                highlightsOccurrence(i) || tokenMatchesOrContainsTerm(token) || tokenHasTargetEntry(token);
              const firstLemma = token.lemmas[0]?.lemma;
              // `reading` is the saved entry's own reading when its head word is
              // exactly this surface form, otherwise the lemmatizer pronunciation.
              const { byeonggiText, firstDef, savedWordId, reading: tokenReading } = getTokenEntryData(token);
              // In word-replace phonetics mode, use the reading as the display text.
              // When interlinear definition is on, always show the original word
              // (with optional ruby) — matching web's token-span.tsx behavior.
              // Highlighted (target) words keep their written form unless
              // phoneticsOnHighlight is set (review card flip, SPEC-049 §6.1).
              const displayText = replaceWithPhonetics && !showDefinition && shouldShowPhonetics(token) && tokenReading
                && (!isHighlighted || phoneticsOnHighlight)
                ? tokenReading
                : traditionalText;
              const isSaved = highlightSaved !== false && !!savedRecordForToken(token);
              const isQuizBlanking = isSavedQuizBlank(quizMode, isSaved, true, revealedTokens.has(i));
              const isBlanked = isQuizBlanking || (blankHighlighted && isHighlighted);
              // L1 glosses are keyed by lookup text + saved entry id so two
              // tokens of the same text saved under different entries each get
              // their own gloss; the bare-text fallback covers older state.
              const l1GlossDef = l1Glosses[`${firstLemma ?? word}:${savedWordId ?? ''}`] ?? l1Glosses[firstLemma ?? word] ?? l1Glosses[word] ?? null;
              const quickGlossDef = l1GlossDef ?? firstDef;
              const showByeonggi = !isBlanked && byeonggiEnabled && !!byeonggiText && !suppressSelectionDecorations;
              const showTokenPhonetics = shouldShowPhonetics(token);

              // Trim the interlinear definition to the word's length + 2 chars
              // (one extra character on each side), scaled up because definition
              // text is ~0.55x font size (so ~1.8x more chars fit per unit width).
              const trimmedDef = (() => {
                if (!firstDef) return null;
                const maxDefChars = Math.round((displayText.length + 2) * 1.8);
                return firstDef.length > maxDefChars ? firstDef.slice(0, maxDefChars - 1) + '…' : firstDef;
              })();

              // Quick gloss and interlinear definition coexist (matching web).
              // Quick gloss: 'def' marker inline after saved words.
              // Interlinear: definition stacked below all words.
              // NOTE (quick-gloss vs SPEC-084): the gloss is no longer suppressed
              // in selection-enabled contexts. The native paragraph string now
              // includes the gloss run, so the selection map (selectionMap below)
              // reproduces it byte-for-byte to keep drag-select offsets correct.
              // Byeonggi stays suppressed in selection contexts (see showByeonggi).
              const showQuickGloss = !isQuizBlanking && isSaved && quickGlossEnabled && !!quickGlossDef && (!isHighlighted || quickGlossOnBlank);
              const showInterlinear = showDefinition && !!trimmedDef && !isBlanked;

              // Ruby only in actual ruby mode (not when View-based is triggered by showDefinition alone)
              // Suppress ruby for the highlighted (target) word unless
              // phoneticsOnHighlight is set (review card flip, SPEC-049 §6.1).
              const hasRuby = !!(isRubyMode && showTokenPhonetics && tokenReading && tokenReading !== word
                && (!isHighlighted || phoneticsOnHighlight));

              const isSavedWord = isSaved && !isHighlighted && !isBlanked;
              const tokenFormat = tokenFormatMap[i] ?? null;
              const isLink = !!tokenFormat?.url;
              const isSearchHighlight = !!tokenFormat?.highlight;
              const isSpeechHighlight = !!tokenFormat?.speech;
              const isBoldFormat = !!tokenFormat?.bold;
              const isItalicFormat = !!tokenFormat?.italic;
              const isCodeFormat = !!tokenFormat?.code;
              const isStrikethroughFormat = !!tokenFormat?.strikethrough;
              const isTokenSelected = selectedTokenIndex === i;
              const rawUrl = tokenFormat?.url ?? null;
              const linkUrl = rawUrl && (onOpenLink || /^https?:\/\//i.test(rawUrl)) ? rawUrl : null;

                const debugSegs = isBlanked
                  ? [{ text: '＿'.repeat(Math.max(1, word.length)) }]
                  : hasRuby && tokenReading
                    ? buildRuby(displayText, tokenReading, l2Code)
                    : [{ text: displayText }];

                // ── Dev tree logging ──
                {
                  const flatPath = NATIVE_RUBY_ACTIVE && !showDefinition;
                  if (useParagraph) {
                    const readingForLog = tokenReading ?? '';
                    const syllableCount = readingForLog.split(' ').filter(Boolean).length;
                    treeLines.push(
                      `├─ [${i}] word="${word}" display="${displayText}" hasRuby=${hasRuby} [paragraph runs ×${debugSegs.length}]${hasRuby ? ` readingLen=${readingForLog.length} syllables=${syllableCount}` : ''}${isBlanked ? ' blanked' : ''}${isKaraokeDimmed ? ' dimmed' : ''}`,
                    );
                  } else if (flatPath) {
                  const segLinesFlat = debugSegs.map((s, j) => {
                    const leaf = j === debugSegs.length - 1;
                    return `${leaf ? '└─' : '├─'} RubyText seg="${s.text}"${
                      s.reading ? ` reading="${s.reading}"` : ' (no reading)'
                    } [native]`;
                  });
                  treeLines.push(
                    `├─ [${i}] word="${word}" display="${displayText}" hasRuby=${hasRuby} [flat fragment]${isBlanked ? ' blanked' : ''}`,
                    ...segLinesFlat,
                    ...(showByeonggi ? [`└─ Text byeonggi="${byeonggiText}"`] : []),
                    ...(showQuickGloss ? [`└─ Text quickGloss="‘${quickGlossDef}’"`] : []),
                  );
                } else {
                  const segLines = debugSegs.map((s, j) => {
                    const leaf = j === debugSegs.length - 1;
                    return `│       ${leaf ? '└─' : '├─'} RubyText seg="${s.text}"${
                      s.reading ? ` reading="${s.reading}"` : ' (no reading)'
                    } [fallback]`;
                  });
                  treeLines.push(
                    `├─ [${i}] RubyTokenSpan word="${word}" display="${displayText}" hasRuby=${hasRuby}${isBlanked ? ' blanked' : ''}`,
                    '│   └─ Pressable → View flex-row items-end',
                    ...segLines,
                    ...(showByeonggi ? [`│       └─ Text byeonggi="${byeonggiText}"`] : []),
                    ...(showQuickGloss ? [`│       └─ Text quickGloss="‘${quickGlossDef}’"`] : []),
                    ...(showDefinition ? [`└─ View definitionSlot ${showInterlinear ? `"${trimmedDef}"` : '(empty spacer)'}`] : []),
                  );
                }
              }

              if (useParagraph) {
                for (const seg of debugSegs) {
                  runs.push({
                    tokenId: i,
                    text: seg.text,
                    ...(seg.reading ? { reading: seg.reading } : {}),
                    tappable: true,
                    color: isTokenSelected
                      ? highlightForegroundHex
                      : isHighlighted || isSearchHighlight || isSpeechHighlight
                        ? highlightForegroundHex
                        : rubyForeground,
                    readingColor: isTokenSelected
                      ? highlightForegroundHex
                      : rubyMutedForeground,
                    bold: (!isBlanked && (isHighlighted || isBoldFormat)) || textStyle.fontWeight === 'bold',
                    underline: !isBlanked && isLink,
                    italic: !isBlanked && isItalicFormat,
                    ...(isTokenSelected
                      ? { background: rubyColors.primary, backgroundAlpha: 0.2 }
                      : isHighlighted || isSearchHighlight
                        ? { background: rubyColors.highlight, backgroundAlpha: 1 }
                        : isSavedWord
                          ? { background: rubyColors.savedWord, backgroundAlpha: 1 }
                          : {}),
                    opacity: isKaraokeDimmed ? karaokeDimOpacity : 1,
                  });
                }
                if (showByeonggi) {
                  runs.push({
                    tokenId: i,
                    text: ` ${byeonggiText}`,
                    fontSize: readingSize,
                    tappable: false,
                    color: rubyMutedForeground,
                    readingColor: rubyMutedForeground,
                    bold: false,
                    underline: false,
                    opacity: (isKaraokeDimmed ? karaokeDimOpacity : 1) * 0.7,
                  });
                }
                if (showQuickGloss) {
                  log(`[TokenizedText] 📎 quick gloss run token=${i} text="${quickGlossDef}"`);
                  runs.push({
                    tokenId: i,
                    text: ` (‘${quickGlossDef}’) `,
                    tappable: false,
                    color: rubyMutedForeground,
                    readingColor: rubyMutedForeground,
                    bold: false,
                    underline: false,
                    opacity: isKaraokeDimmed ? karaokeDimOpacity : 1,
                  });
                }
                taps.push({
                  word,
                  lemma: firstLemma,
                  pronunciation: tokenReading ?? null,
                  linkUrl,
                  quizBlanking: isQuizBlanking,
                  isBlanked,
                });
                return null;
              }

              const tokenSpanProps = {
                index: i,
                word,
                displayText,
                pronunciation: tokenReading ?? null,
                hasRuby,
                reserveRubySlot: isRubyMode,
                isBlanked,
                isHighlighted,
                isBoldFormat,
                isItalicFormat,
                isCodeFormat,
                isStrikethroughFormat,
                isLink,
                isSearchHighlight,
                isSpeechHighlight,
                isSavedWord,
                isTokenSelected,
                isKaraokeDimmed,
                karaokeDimOpacity,
                showByeonggi,
                byeonggiText,
                showQuickGloss,
                quickGlossDef,
                quickGlossLang: l1Lang.code,
                showDefinition,
                showInterlinear,
                trimmedDef,
                firstLemma,
                linkUrl,
                l2Code,
                textColor,
                quizBlanking: isQuizBlanking,
                popupEnabled,
                rubyPull,
                readingSize,
                baseLeading,
                textStyle,
                onOpenLink,
                onPressWord: handlePressWord,
                onReveal: handleReveal,
              };

              // Flat native path: fragment children, no wrapper View/Pressable.
              // Legacy path when the native module is missing (Expo Go) or
              // interlinear definition slots need a token column.
              if (NATIVE_RUBY_ACTIVE && !showDefinition) {
                return <RubyTokenFlat key={i} {...tokenSpanProps} />;
              }
              return (
                <RubyTokenSpan key={i} {...tokenSpanProps} />
              );
            });
              if (__DEV__) scheduleTreeLog(text, treeLines);
              if (useParagraph) {
                const paragraph = (
                  <RubyTextParagraphBlock
                    testID={testID}
                    runs={runs}
                    taps={taps}
                    fontSize={tokenFontSize}
                    lineHeight={paragraphLineHeight}
                    gridLineHeight={gridLineHeight}
                    readingSize={readingSize}
                    fontFamily={debugFontFamily ?? textStyle.fontFamily ?? null}
                    language={glyphLang}
                    rubyFontFamily={debugRubyFontFamily ?? null}
                    diagnosticMetrics={debugRubyMetrics}
                    isRtl={isRtl}
                    textAlign={textAlign}
                    fontWeight={textStyle.fontWeight === 'bold' ? 'bold' : 'normal'}
                    popupEnabled={popupEnabled}
                    onOpenLink={onOpenLink}
                    onPressWord={handlePressWord}
                    onReveal={handleReveal}
                    onSelectionChange={selectionDictionary ? handleNativeSelection : undefined}
                    onSelectionAction={selectionDictionary ? handleSelectionAction : undefined}
                    selectionActionLabels={selectionDictionary
                      ? { copy: t('action.copy'), readAloud: t('action.read_aloud'), ...(onReadFromHere ? { readFromHere: t('action.read_from_here') } : {}), lookUp: t('action.look_up') }
                      : undefined}
                    clearSelection={clearSelectionNonce}
                    onLineGrid={onLineGrid}
                  />
                );
                const spacing = alignWithActionMenu && transcriptSpacing(rubyLayout, runs);
                return spacing ? <View style={[{ width: '100%' }, spacing]}>{paragraph}</View> : paragraph;
              }
              // SPEC-082 Task 5: first-line indent as a leading flex item
              // (U+3000 ideographic space = 1 em) in the wrapping token row.
              return leadingIndent
                ? [<Text key="indent">{'\u3000'}</Text>, ...rendered]
                : rendered;
            })()}
          </View>
        ) : (
          /* Word-replace or no-phonetics mode: plain inline Text.
             Line-height is controlled by the `leading` prop (default: relaxed). */
          <Text lang={glyphLang} testID={testID} style={[textStyle, leadingRatio ? { lineHeight: Math.round(textStyle.fontSize! * leadingRatio) } : undefined]} className={textColor} onTextLayout={onLineGrid ? reportPlainLineGrid : undefined}>
            {(() => {
              let wordIndexSoFar = 0;
              // SPEC-082 Task 5: first-line indent (U+3000 = 1 em).
              const indentNode = leadingIndent ? '\u3000' : '';
              const spans = renderItems.map((item) => {
              // ── Textbook blank (SPEC-095): read-only in this path, because a
              // TextInput/Pressable cannot live inside an RN <Text>. ──
              if (item.kind === 'blank') {
                const blank = textbook?.task.blanks?.[item.blankId];
                if (!blank) return null;
                return <InlineBlankText key={`blank-${item.blankId}`} blank={blank} />;
              }
              // ── Note badge (SPEC-093): a nested tappable Text in the plain
              // inline path (a Pressable cannot live inside an RN <Text>). ──
              if (item.kind === 'note') {
                return (
                  <Text
                    key={`note-${item.marker.id}`}
                    onPress={() => { setSelectedWord(null); setSelectedTokenIndex(null); setSelectedNote(item.marker); }}
                    className={`h-[1.1em] w-[1.1em] rounded-full text-center ${item.marker.note ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}
                    style={{ fontSize: textStyle.fontSize ? textStyle.fontSize * 0.62 : 10 }}
                  >
                    {item.marker.id}
                  </Text>
                );
              }
              const i = item.tokenIndex;
              const token = displayTokens[i]!;
              const isWordToken = isWord(token);
              if (isWordToken) wordIndexSoFar++;
              const isKaraokeSpoken = karaokeProgress !== undefined ? wordIndexSoFar <= spokenWordCount : undefined;
              const isKaraokeDimmed = isKaraokeSpoken === false;

              const word = token.text;
              // Script conversion map is populated for both directions
              // (simplified or traditional preference); empty map = identity.
              const tokenDisplayText = convertedTexts.get(word) ?? word;
              const isHighlighted =
                highlightsOccurrence(i) || tokenMatchesOrContainsTerm(token) || tokenHasTargetEntry(token);
              const firstLemma = token.lemmas[0]?.lemma;
              const { byeonggiText, firstDef, savedWordId, reading: tokenReading } = getTokenEntryData(token);
              // Highlighted (target) words keep their written form unless
              // phoneticsOnHighlight is set (review card flip, SPEC-049 §6.1).
              const displayText = replaceWithPhonetics && isWordToken && shouldShowPhonetics(token) && tokenReading
                && (!isHighlighted || phoneticsOnHighlight)
                ? tokenReading
                : tokenDisplayText;
              const isSaved = highlightSaved !== false && !!savedRecordForToken(token);
              const isQuizBlanking = isSavedQuizBlank(quizMode, isSaved, isWordToken, revealedTokens.has(i));
              const isBlanked = isQuizBlanking || (isWordToken && blankHighlighted && isHighlighted);
              // L1 glosses are keyed by lookup text + saved entry id so two
              // tokens of the same text saved under different entries each get
              // their own gloss; the bare-text fallback covers older state.
              const l1GlossDef = l1Glosses[`${firstLemma ?? word}:${savedWordId ?? ''}`] ?? l1Glosses[firstLemma ?? word] ?? l1Glosses[word] ?? null;
              const quickGlossDef = l1GlossDef ?? firstDef;
              const showByeonggi = !isBlanked && byeonggiEnabled && !!byeonggiText && !suppressSelectionDecorations;
              const showQuickGloss = !isQuizBlanking && isSaved && quickGlossEnabled && !!quickGlossDef && (!isHighlighted || quickGlossOnBlank);
              const isSavedWord = isSaved && !isHighlighted && !isBlanked;
              const tokenFormat = tokenFormatMap[i] ?? null;
              const isLink = !!tokenFormat?.url;
              const isSearchHighlight = !!tokenFormat?.highlight;
              const isSpeechHighlight = !!tokenFormat?.speech;
              const isBoldFormat = !!tokenFormat?.bold;
              const isItalicFormat = !!tokenFormat?.italic;
              const isCodeFormat = !!tokenFormat?.code;
              const isStrikethroughFormat = !!tokenFormat?.strikethrough;
              const isTokenSelected = selectedTokenIndex === i;
              const isPressed = pressedTokenIndex === i;

              const rawUrl = tokenFormat?.url ?? null;
              const linkUrl = rawUrl && (onOpenLink || /^https?:\/\//i.test(rawUrl)) ? rawUrl : null;
              const tokenPron = tokenReading ?? null;

              return (
                <PlainTokenSpan
                  key={i}
                  index={i}
                  word={word}
                  displayText={displayText}
                  isWordToken={isWordToken}
                  isBlanked={isBlanked}
                  isHighlighted={isHighlighted}
                  isBoldFormat={isBoldFormat}
                  isItalicFormat={isItalicFormat}
                  isCodeFormat={isCodeFormat}
                  isStrikethroughFormat={isStrikethroughFormat}
                  isLink={isLink}
                  isSearchHighlight={isSearchHighlight}
                  isSpeechHighlight={isSpeechHighlight}
                  isSavedWord={isSavedWord}
                  isTokenSelected={isTokenSelected}
                  isPressed={isPressed}
                  isKaraokeDimmed={isKaraokeDimmed}
                  karaokeDimOpacity={karaokeDimOpacity}
                  showByeonggi={showByeonggi}
                  byeonggiText={byeonggiText}
                  showQuickGloss={showQuickGloss}
                  quickGlossDef={quickGlossDef}
                  quickGlossLang={l1Lang.code}
                  firstLemma={firstLemma}
                  tokenPron={tokenPron}
                  linkUrl={linkUrl}
                  quizBlanking={isQuizBlanking}
                  popupEnabled={popupEnabled}
                  textColor={textColor}
                  textStyle={textStyle}
                  onOpenLink={onOpenLink}
                  onPressWord={handlePressWord}
                  onReveal={handleReveal}
                  onPressIn={setPressedTokenIndex}
                  onPressOut={setPressedTokenIndex}
                />
              );
            });
              return indentNode ? [indentNode, ...spans] : spans;
          })()}
          </Text>
        )}

        {popupEnabled && !onWordLookup && (
          <DictionaryPopup
            visible={captureCurrent && !!selectedWord}
            word={selectedWord ?? ''}
            lemma={selectedLemma ?? undefined}
            lemmas={selectedLemmas ?? undefined}
            tokenPron={selectedTokenPron ?? undefined}
            linkUrl={selectedLinkUrl}
            onOpenLink={onOpenLink}
            // Immediate-sentence context (SPEC-049 §8.4 equivalent): the
            // popup's AI explanation, image search, and saved-word context
            // are limited to the sentence the token was tapped in.
            context={popupContext}
            readerTranslation={selectedTokenIndex === null ? undefined : readerContextTranslation(
              text, readerTranslation, tokenRanges?.[selectedTokenIndex]?.start)}
            // Reader attribution (book/chapter/page title) for saved words.
            ctx={popupCapture?.anchor?.ctx??ctx}
            sourceAnchorRange={popupCapture?.anchor?.anchorRange}
            contextHighlightRange={popupCapture?.anchor?.anchorRange}
            onClose={() => { if(clearTokenHighlightOnDismiss)onTokenPress?.(null); popupCloseStartRef.current = Date.now(); setSelectedWord(null); setSelectedTokenIndex(null); setSelectedLemma(null); setSelectedLemmas(null); setSelectedTokenPron(null); setSelectedLinkUrl(null); }}
          />
        )}

        {/* Selection dictionary popup (SPEC-084 Task 4/5) — the selected text
            becomes the lookup term, lemma-less, with the /extract-phrases
            Phrases section (web parity). */}
        {selectionDictionary && !onSelectionLookup && captureCurrent && textSelection && selectionTerm && selectionTerm.trim() !== '' && (
          <DictionaryPopup
            visible
            word={selectionTerm}
            context={selectionContext?.text ?? text}
            contextHighlightRange={selectionContext?.range}
            readerTranslation={readerContextTranslation(text, readerTranslation,
              (selectionMap && textSelection ? selectionSourceOffset(selectionMap, textSelection.start) : null) ?? undefined)}
            ctx={selectionAnchor.ctx??ctx}
            sourceAnchorRange={selectionAnchor.anchorRange}
            extractPhrases
            onClose={closeTextSelection}
          />
        )}

        {/* Note popup — opened by tapping a note badge (SPEC-093) */}
        {selectedNote && (
          <NotePopup note={selectedNote} onClose={() => setSelectedNote(null)} />
        )}
      </>
    );
  }

  // ── Loading: pulsing undivided text while lemmatization is in flight ──
  if (loading && !selectionDictionary) {
    return (
      <Animated.Text
        testID={testID}
        className={textColor}
        style={[textStyle, fallbackStyle, { opacity: pulseAnim }]}
        onTextLayout={onLineGrid ? reportPlainLineGrid : undefined}
      >
        {plainSpeechText(text)}
      </Animated.Text>
    );
  }

  // ── Plain render (no tokens yet) ──
  // While flipping/loading the reader shows plain text. The metrics below
  // (fontSize/linePitch/fontWeight/fontFamily) already match the tokenized
  // render by construction, but the plain RN <Text> and the native paragraph
  // engine disagree on CJK glyph weight/size at identical numbers — the
  // visible size/weight jump when the tokens arrive. Route the plain render
  // through the SAME native paragraph engine (one non-tappable run) exactly
  // when the tokenized path uses it (ruby mode or selection, definitions off,
  // non-inline), so the two states are identical (and no layout change
  // flashes). Everywhere else the RN <Text> fallback stands.
  const plainText = leadingIndent ? `\u3000${text}` : text;
  if (NATIVE_PARAGRAPH_ACTIVE && !inline && !showDefinition && (plainRubyLayout.isRubyMode || selectionDictionary)) {
    const plainRuns: ParagraphRun[] = plainSpeechSegments(plainText, leadingIndent ? 1 : 0).map((segment, index) => ({
      tokenId: index,
      text: segment.text,
      tappable: false,
      color: segment.speech ? highlightForegroundHex : rubyForeground,
      readingColor: rubyForeground,
      bold: false,
      underline: false,
      opacity: 1,
    }));
    if (__DEV__) {
      log(`[TokenizedText] plain-fallback → native paragraph fontSize=${plainRubyLayout.tokenFontSize} linePitch=${plainRubyLayout.linePitch} fontFamily=${String(textStyle.fontFamily)}`);
    }
    const paragraph = (
      <RubyTextParagraphBlock
        testID={testID}
        runs={plainRuns}
        taps={[]}
        fontSize={plainRubyLayout.tokenFontSize}
        lineHeight={plainRubyLayout.linePitch}
        gridLineHeight={plainRubyLayout.linePitch}
        readingSize={plainRubyLayout.readingSize}
        fontFamily={debugFontFamily ?? textStyle.fontFamily ?? null}
        language={glyphLang}
        rubyFontFamily={debugRubyFontFamily ?? null}
        diagnosticMetrics={debugRubyMetrics}
        isRtl={plainRubyLayout.isRtl}
        textAlign={textAlign}
        fontWeight={textStyle.fontWeight === 'bold' ? 'bold' : 'normal'}
        popupEnabled={false}
        onPressWord={() => {}}
        onReveal={() => {}}
        onLineGrid={onLineGrid}
      />
    );
    const spacing = alignWithActionMenu && transcriptSpacing(plainRubyLayout, plainRuns);
    return spacing ? <View style={spacing}>{paragraph}</View> : paragraph;
  }
  return <Text lang={glyphLang} testID={testID} className={textColor} style={[textStyle, fallbackStyle]} onTextLayout={onLineGrid ? reportPlainLineGrid : undefined}>{plainSpeechText(plainText, leadingIndent ? 1 : 0)}</Text>;
}

// Memoized export: the reader re-renders its whole page on every scroll-window
// change, tokenCache batch, and sync-status update. Without memoization that
// re-renders every block's full token tree (thousands of NativeWind Views),
// which blocked the JS thread for up to ~47s (popup opens queued behind it).
// The comparator ignores the `tokenCache` object identity — it is read through
// a ref and only gets a new identity when `tokenCacheLoaded` flips (the video
// cache's useMemo is keyed on `loaded`), which the comparator does include.
function tokenizedTextPropsEqual(prev: TokenizedTextProps, next: TokenizedTextProps): boolean {
  // Settings (tokenizedText.typeFace / zoom / leading / mode…) are read via
  // useSettingsContext() inside the component — context updates re-render
  // consumers directly and are NOT blocked by this comparator, so the serif
  // toggle applies to mounted blocks without any prop change.
  return (
    prev.text === next.text &&
    prev.highlightSaved === next.highlightSaved &&
    prev.strictReviewHighlight === next.strictReviewHighlight &&
    prev.glossTranslation === next.glossTranslation &&
    prev.readerTranslation === next.readerTranslation &&
    prev.l2Code === next.l2Code &&
    prev.tokens === next.tokens &&
    prev.notes === next.notes &&
    prev.deferTokenization === next.deferTokenization &&
    prev.blankVariant === next.blankVariant &&
    prev.karaokeProgress === next.karaokeProgress &&
    prev.karaokeDimOpacity === next.karaokeDimOpacity &&
    prev.leading === next.leading &&
    prev.testID === next.testID &&
    prev.phoneticsOnHighlight === next.phoneticsOnHighlight &&
    prev.formats === next.formats &&
    prev.onOpenLink === next.onOpenLink &&
    prev.phonetics === next.phonetics &&
    prev.textScale === next.textScale &&
    prev.textAlign === next.textAlign &&
    prev.inline === next.inline &&
    prev.inlineFontSize === next.inlineFontSize &&
    prev.textColor === next.textColor &&
    prev.onTokenPress === next.onTokenPress &&
    prev.clearTokenHighlightOnDismiss === next.clearTokenHighlightOnDismiss &&
    prev.onWordLookup === next.onWordLookup &&
    prev.onSelectionLookup === next.onSelectionLookup &&
    prev.onReadFromHere === next.onReadFromHere &&
    prev.selectionDictionary === next.selectionDictionary &&
    prev.onSelectionActivity === next.onSelectionActivity &&
    prev.leadingIndent === next.leadingIndent &&
    prev.highlightTerms === next.highlightTerms &&
    prev.highlightSourceRange?.start === next.highlightSourceRange?.start &&
    prev.highlightSourceRange?.end === next.highlightSourceRange?.end &&
    prev.tokenCacheLoaded === next.tokenCacheLoaded &&
    prev.onLineGrid === next.onLineGrid &&
    prev.debugFontFamily === next.debugFontFamily &&
    prev.debugRubyFontFamily === next.debugRubyFontFamily &&
    prev.debugRubyMetrics === next.debugRubyMetrics &&
    prev.subtitleContext?.lines === next.subtitleContext?.lines &&
    prev.subtitleContext?.index === next.subtitleContext?.index &&
    prev.subtitleContext?.limit === next.subtitleContext?.limit &&
    prev.subtitleContext?.notes === next.subtitleContext?.notes &&
    prev.ctx?.starttime === next.ctx?.starttime &&
    prev.ctx?.textTitle === next.ctx?.textTitle &&
    prev.ctx?.readerKind === next.ctx?.readerKind &&
    prev.ctx?.youtube_id === next.ctx?.youtube_id &&
    prev.ctx?.videoTitle === next.ctx?.videoTitle &&
    JSON.stringify(prev.ctx?.source) === JSON.stringify(next.ctx?.source)
  );
}

export const TokenizedText = memo(TokenizedTextImpl, tokenizedTextPropsEqual);
