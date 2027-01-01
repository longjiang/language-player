'use client';
import { useReviewPanel } from '@/lib/review-bridge';

import { webLookupContext } from '@/lib/saved-source-navigation';

import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  isSameEntryId,
  type DictionaryEntry,
  type LemmatizedToken,
  type SavedWordContext,
  type VideoNote,
  type SubtitleNoteMarker,
} from '@langplayer/shared';
import { DictionaryPopup } from './dictionary-popup';
import { NoteBadge, NotePopup } from './note-popup';
import { RareGlyphText } from './rare-glyph-text';
import { SelectionTooltip } from './selection-tooltip';
import { useLanguage } from '@/providers/language-provider';
import { useSavedWordsContext } from '@/providers/saved-words-provider';
import { useT } from '@/hooks/use-t';
import { useSpeech } from '@/hooks/use-speech';
import { copyText } from '@/lib/clipboard';
import { baseCode, isRTL } from '@/lib/language-data';
import { useGlyphLang } from '@/hooks/use-glyph-lang';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log } from '@/lib/logger';
import { useSettingsContext } from '@/providers/settings-provider';
import { getSavedFormIndex, useHighlightKanaForms } from '@/hooks/use-highlight-forms';
import { useProgressLevel } from '@/hooks/use-progress';
import type { TokenCache } from '@langplayer/shared';
import { enqueueLookupWords, getCachedEntries } from '@/lib/dictionary-cache';
import { enqueueLemmatize, lemmatizeCache, lemmatizeInflight } from '@/lib/lemmatize-queue';
import { isSeparatorToken, karaokeWordWeight } from '@/lib/tokenized-text-helpers';
import { canBreakBetweenHan } from '@/lib/cjk-line-break';
import { isRubyTokenizedMode, tokenizedLineHeightStyle } from '@/lib/tokenized-line-height';
import { addExtraForm } from '@/hooks/use-inflected-search-terms';
import {
  isPhoneticsEligible,
  kanaFormsForEntries,
  mergePhraseTokens,
  splitFootnotes,
  type SubtitleContext,
  popupSelectionContext,
  sentenceForToken,
  readerContextTranslation,
  splitPhraseTokens,
  tokenMatchesAnyTerm,
  tokenMatchesReviewTarget,
  extractInlineMarkers,
} from '@langplayer/utils';
import { TokenSpan } from './token-span';
import { BlankField } from './textbook/blank-field';
import { useTextbookTask } from './textbook/task-provider';
import type { FormatRange } from '@/lib/parse-markdown';
import { useSelectionPopup, type TextSelectionInfo } from '@/hooks/use-selection-popup';
import { ZOOM_TO_REM } from '@/lib/text-scale';
import { HIGHLIGHT_CLASS } from '@/lib/highlight';

// Re-exported for callers that imported the constant from this component
// before it moved to lib/text-scale.
export { ZOOM_TO_REM };

/**
 * Plain-text fallback with search-highlight ranges applied. The tokenized
 * render only shows once lemmatization resolves, but a search match must be
 * visible immediately — whether or not the text was previously seen, loaded,
 * or tokenized (EPUB search). Other format types (bold/italic/code/…) are
 * left for the tokenized render, matching pre-tokenization behavior.
 */
function highlightPlainText(text: string, formats: FormatRange[] | undefined): React.ReactNode {
  const ranges = (formats ?? []).filter(f => (f.type === 'highlight' || f.type === 'speech') && f.end > f.start);
  if (!ranges.length) return <RareGlyphText text={text} />;
  const boundaries = [...new Set([0, text.length, ...ranges.flatMap(f => [f.start, f.end].map(x => Math.max(0, Math.min(text.length, x))))])].sort((a,b) => a-b);
  return boundaries.slice(0,-1).map((start,i) => {
    const end = boundaries[i+1]!;
    const search = ranges.some(f => f.type === 'highlight' && f.start < end && f.end > start);
    const speech = ranges.some(f => f.type === 'speech' && f.start < end && f.end > start);
    const body = <RareGlyphText text={text.slice(start,end)} />;
    return search
      ? <mark key={start} data-reader-range-highlight data-reader-speech-range={speech || undefined} className={HIGHLIGHT_CLASS}>{body}</mark>
      : speech ? <span key={start} data-reader-speech-range className="text-highlight-foreground">{body}</span>
      : <RareGlyphText key={start} text={text.slice(start,end)} />;
  });
}

export interface TokenizedTextProps {
  text: string;
  l2Code: string;
  /**
   * Video annotations referenced by `[n]` markers in subtitles (SPEC-093).
   * When provided, `[n]` markers are stripped from the rendered text and each
   * renders as a solid-circle badge that opens a note dialog on tap.
   */
  notes?: VideoNote[];
  subtitleContext?: SubtitleContext;
  /**
   * Extra multiplier on top of the user's zoom setting from SettingsContext
   * (tokenizedText.zoom). Defaults to 1 (user zoom alone). Only single-line
   * subtitles pass 1.33. SPEC-051: this is the only allowed non-default value.
   */
  textScale?: number;
  /**
   * Inline tokenized text (e.g. AI explanation spans inside a markdown
   * paragraph): no user-zoom scaling and no leading — inherit from parent.
   * SPEC-051 §Target behavior.
   */
  inline?: boolean;
  /**
   * Block-level text whose size must come from the parent (reader headings).
   * Keeps the parent's font-size (so heading classes still apply) without
   * dropping leading. SPEC-051: headings scale via the parent container's
   * zoom instead of an inline rem size.
   */
  inheritSize?: boolean;
  /** Font family override: 'default' (inherit), 'serif', or 'sans-serif'. */
  typeFace?: 'default' | 'serif' | 'sans-serif';
  /**
   * Line-height (leading) multiplier for tokenized text (1–2). Defaults to
   * the display-settings value (1.625×). Ignored when `inline` is set.
   */
  leading?: number;
  /** Extra contextual info for word saving (video title, timestamp, book title, etc.).
   *  `text` and `form` cannot be overridden — `form` is the clicked surface
   *  form, and `text` is the sentence (Intl.Segmenter) the clicked token
   *  appears in, derived from this component's own text. */
  context?: Partial<SavedWordContext>;
  /** Pre-populated token cache from /lemmatize-video-normalized */
  tokenCache?: TokenCache;
  /** Whether the token cache has finished loading. When false and tokenCache
   *  is provided, the component shows plain text without calling the API. */
  tokenCacheLoaded?: boolean;
  /**
   * How a `{{bN}}` blank answered from a pictureSet is printed (SPEC-095):
   * `slot` is the illustration box a passage prints (B ➎/➏), `cell` the small
   * tappable blank a map pin, numbered row or table cell prints (A ➊/➋/➌,
   * C ➊/➋). The caller knows which printing the workbook used; both variants
   * open the same picture-choice dialog.
   */
  blankVariant?: 'slot' | 'cell';
  /** When true, skip the lazy batch-lemmatize pipeline entirely — the parent
   *  (e.g. ReaderPanel) is the lemmatization authority and supplies tokens via
   *  the `tokens` prop. Prevents duplicate lemmatization of the same lines. */
  deferTokenization?: boolean;
  /** Pre-loaded tokens — when set, skips the API call entirely. */
  tokens?: LemmatizedToken[];
  /**
   * Markdown formatting ranges (bold/italic/code) from parseMarkdown, used to
   * style individual tokens without breaking their interactivity.
   */
  formats?: FormatRange[];
  /**
   * When set (http/https only), the token dictionary popup offers an
   * "Open in Reader" action that navigates to this URL.
   */
  href?: string;
  /** Custom handler for the popup's link action. When set, `href` may be any
   *  scheme (e.g. an internal EPUB chapter/anchor link). */
  onOpenLink?: (href: string) => void;
  /** Called when an inline image is tapped; includes enclosing link if any. */
  onImageClick?: (image: { url: string; alt?: string; link?: string }) => void;
  /** A specific word form to highlight (e.g. the inflected form that was saved in this context). */
  highlightForm?: string;
  highlightSourceRange?: { start: number; end: number };
  /** Multiple word forms to highlight (e.g. search terms in subs-search). Any token
   *  whose text matches one of these forms gets the highlight ring. */
  highlightForms?: string[];
  /** Dictionary entry ids to highlight by identity (e.g. the entry being
   *  viewed). After the batch dictionary lookup resolves, any token whose
   *  lemma resolves to one of these entries (same id) gets the highlight
   *  ring — more precise than surface-form matching, and immune to
   *  homograph false positives. */
  highlightEntryIds?: string[];
  /** Karaoke progress for the active subtitle line: 0 (start) to 1 (end). When undefined, karaoke is off. */
  karaokeProgress?: number;
  /** Opacity for words not reached yet by karaoke. Band mode uses a higher
   *  value so unspoken words remain readable over the dark overlay. */
  karaokeDimOpacity?: number;
  /** Semantic text color for contexts such as the dark subtitle band. */
  textColor?: string;
  /** When false, phonetics are suppressed on highlighted tokens. Used by the SRS
   *  review page so the target word's reading stays hidden until the card is
   *  revealed. Defaults to true — highlighting alone does not hide readings. */
  phoneticsOnHighlight?: boolean;
  /** When false, the quick gloss is suppressed on highlighted tokens. Used by the
   *  SRS review page so the target word's gloss stays hidden until the card is
   *  revealed. Defaults to true — highlighting alone does not hide a saved word's
   *  gloss. */
  quickGlossOnHighlight?: boolean;
  /** When true, highlighted tokens render as a blank instead of their text
   *  (e.g. the SRS spell-mode context, "highlighted term as blank"). The blank
   *  width matches the token's text length. Defaults to false. */
  blankHighlighted?: boolean;
  /** When true, the quick gloss still renders after a blanked highlighted token
   *  (SRS spell/scrabble card front — the blank hides the spelling, not the
   *  meaning). Ignored unless the learner's quick-gloss setting is on. Defaults
   *  to false, so quiz blanks keep hiding their gloss. */
  quickGlossOnBlank?: boolean;
  /** When false, phonetics/furigana are suppressed entirely. Used by AI
   *  explanations so L2 spans render plain. Defaults to true — the user's
   *  setting applies. */
  phonetics?: boolean;
  /** Overrides the tokenized-text mode. AI explanations pass 'normal' so
   *  saved-word quiz blanking never appears. */
  mode?: 'normal' | 'quiz';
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
  /** When true, selecting text inside the tokenized text opens the dictionary
   *  popup with the selected substring fed in as the lookup term (no lemma). */
  selectionDictionary?: boolean;
  /** When true, token taps do NOT open the dictionary popup. Used for
   *  tokenized text rendered inside the popup itself (the context-sentence
   *  card) where a nested dialog would stack on top of the popup. */
  disablePopup?: boolean;
  /** Delegate a word tap to the surrounding dictionary instead of opening a new dialog. */
  onWordLookup?: (token: LemmatizedToken, range?: { start: number; end: number }) => void;
  /** Delegate the selection menu’s Look up action to the existing dialog. */
  onSelectionLookup?: (selection: string, range?: { start: number; end: number }) => void;
  onReadFromHere?: (offset: number) => void;
  /** Called when the pointer enters/leaves a token: the token's char range in
   *  `text` on enter (null when ranges can't be reconstructed), null on leave.
   *  Used by the readers to highlight the matching translation sentence. */
  onTokenHover?: (range: { start: number; end: number } | null) => void;
}

/**
 * Displays text with each word tokenized and lemmatized.
 * Tokens are clickable — clicking shows lemma info and enables dictionary lookup.
 * Passes context through for word saving (video title, subtitle line, etc.).
 */
export const TokenizedText: React.FC<TokenizedTextProps> = ({
  text: rawText, subtitleContext,
  l2Code,
  textScale,
  inline = false,
  inheritSize = false,
  leading,
  context: externalContext,
  tokenCache,
  tokenCacheLoaded,
  deferTokenization = false,
  blankVariant = 'slot',
  tokens: preloadedTokens,
  formats,
  href,
  onOpenLink,
  onImageClick,
  highlightForm,
  highlightSourceRange,
  highlightForms,
  highlightEntryIds,
  karaokeProgress,
  karaokeDimOpacity = 0.4,
  textColor,
  phoneticsOnHighlight = true,
  quickGlossOnHighlight = true,
  quickGlossOnBlank = false,
  blankHighlighted = false,
  phonetics,
  mode: modeOverride,
  highlightSaved,
  strictReviewHighlight = false,
  quickGloss,
  glossTranslation,
  readerTranslation,
  showDefinition,
  byeonggi,
  selectionDictionary = false,
  onTokenHover,
  typeFace,
  disablePopup = false,
  onWordLookup,
  onSelectionLookup,
  onReadFromHere,
  notes,
}) => {
  const { l1 } = useLanguage();
  // SPEC-093 / SPEC-095: strip inline markers from the text *before*
  // tokenization so the lemmatizer never sees marker junk, recording each one's
  // char offset in the clean text. Each marker then becomes an inline element
  // at exactly that offset (see renderItems + render loop below).
  //
  // Notes (`[n]`, opt-in via the `notes` prop) and textbook blanks (`{{bN}}`,
  // opt-in via a task context) are extracted in a SINGLE pass. Running the two
  // extractors in sequence would leave the first one's offsets stale as soon as
  // a marker of the other kind preceded it.
  const textbook = useTextbookTask();
  const wantBlanks = textbook !== null;
  const inlineContext = useMemo(
    () =>
      extractInlineMarkers(rawText, {
        notes: Boolean(notes?.length),
        blanks: wantBlanks,
      }),
    [rawText, notes, wantBlanks],
  );
  const noteById = useMemo(
    () => new Map((notes ?? []).map((n) => [n.id, n])),
    [notes],
  );
  const noteMarkers = useMemo<SubtitleNoteMarker[]>(
    () =>
      inlineContext.noteMarkers.map((m) => ({
        id: m.id,
        index: m.index,
        note: noteById.get(m.id)?.note ?? '',
      })),
    [inlineContext.noteMarkers, noteById],
  );
  const blankMarkers = inlineContext.blankMarkers;
  // All downstream logic (tokenization, offsets, sentence context, karaoke,
  // selection, format mapping) operates on the clean text.
  const text = inlineContext.cleanText;
  const { savedWords } = useSavedWordsContext();
  const { matchToken, phrasesIn } = getSavedFormIndex(savedWords[l2Code]);
  // SPEC-080: tag L2 content with a glyph-safe `lang` and its matching `dir`
  // so CJK renders with the correct regional glyph variants.
  const glyphLang = useGlyphLang(l2Code);
  const contentDir = isRTL(l2Code) ? 'rtl' : 'ltr';
  // An inline RTL run inside an LTR paragraph can be reordered when it wraps.
  // Own the block formatting context for standalone RTL text; preserve inline
  // embeddings, where the surrounding paragraph controls the line box.
  const directionClass = contentDir === 'rtl' ? (inline ? 'rtl-token-text' : 'rtl-token-text block') : '';
  // Each Chinese token is rendered as a sequence of inline ruby bases so its
  // pinyin stays attached to the matching character. Keep `word-break: normal`
  // so the browser's native kinsoku rules still own punctuation boundaries (no
  // closing punctuation at line start, no opening quote/paren at line end),
  // and `overflow-wrap: break-word` for a long non-CJK loanword. Adjacent
  // rubies are unbreakable in Chromium (ADR-0039), so TokenizedText and
  // TokenSpan restore explicit <wbr/> opportunities only between two Han
  // characters; punctuation boundaries remain the composer's job.
  const cjkWrap = ['zh', 'yue'].includes(baseCode(l2Code));
  const cjkWrapClass = cjkWrap ? 'break-normal break-words' : '';
  const { getL2, tokenizedText: settingsTokenizedText } = useSettingsContext();
  const userLevel = useProgressLevel(l2Code);

  // Serif/sans-serif preference from display settings applies everywhere a
  // call site doesn't pass an explicit typeFace override (mobile parity).
  const effectiveTypeFace = typeFace ?? settingsTokenizedText.typeFace ?? 'default';
  const fontClass =
    effectiveTypeFace === 'serif' ? 'font-serif' :
    effectiveTypeFace === 'sans-serif' ? 'font-sans' : '';

  // Resolve effective font size (rem). The user's zoom setting from
  // SettingsContext always applies to block-level TokenizedText:
  //   - textScale provided → textScale × user zoom (1.33 only for subtitles)
  //   - textScale omitted  → user zoom alone
  //   - inline / inheritSize → no inline font-size; parent controls size
  // Inline text also skips leading; inheritSize keeps leading.
  const zoomRem = ZOOM_TO_REM[settingsTokenizedText.zoom] ?? 1;
  const effectiveScale = inline || inheritSize ? 0 : (textScale ?? 1) * zoomRem;
  const effectiveLeading = leading ?? settingsTokenizedText.leading ?? 1.625;
  // SPEC-142 Task 11: ruby-mode blocks reserve the reading band on every line
  // (uniform pitch across lines, scripts, browsers and devices). The block
  // line height is derived from the shared formula; non-inherit blocks get an
  // exact rounded px pitch matching mobile, while inheritSize headings use an
  // em-based expression because the parent's font size is not known here.
  const rubyTokenizedMode = isRubyTokenizedMode(
    l2Code,
    getL2(l2Code).tokenSpan.phonetics.show,
    phonetics === false,
  );
  const textStyle = inline
    ? undefined
    : {
        ...(effectiveScale ? { fontSize: `${effectiveScale}rem` } : {}),
        lineHeight: tokenizedLineHeightStyle(
          effectiveScale > 0 ? 16 * effectiveScale : null,
          effectiveLeading,
          rubyTokenizedMode,
        ),
      };
  const [rawTokens, setTokens] = useState<LemmatizedToken[]>(preloadedTokens ?? []);
  const tokens = useMemo(() => splitFootnotes(rawTokens), [rawTokens]);
  const [loading, setLoading] = useState(!preloadedTokens);
  const [error, setError] = useState<string | null>(null);
  const [selectedToken, setSelectedToken] = useState<LemmatizedToken | null>(null);
  const [selectedNote, setSelectedNote] = useState<SubtitleNoteMarker | null>(null);
  const [popupPosition, setPopupPosition] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [hasBeenVisible, setHasBeenVisible] = useState(false);
  const [cacheVersion, setCacheVersion] = useState(0);
  const { containerRef, selection: textSelection, clear: clearTextSelection } = useSelectionPopup<HTMLSpanElement>();
  // SPEC-033 (tooltip revision): when a selection is made, show a custom
  // tooltip (Copy / Read aloud / Look up) instead of opening the dictionary
  // popup immediately. Only "Look up" pushes the selection into the popup.
  const [selectionLookup, setSelectionLookup] = useState<TextSelectionInfo | null>(null);
  const t = useT();
  const { speak: speakTts, stop: stopTts, isSpeaking } = useSpeech();

  const copySelection = useCallback(async () => {
    if (!textSelection) return;
    await copyText(textSelection.text);
    // Keep the selection active — the tooltip remains until the user clicks
    // elsewhere (native behavior) or dismisses it.
  }, [textSelection]);

  const speakSelection = useCallback(() => {
    if (isSpeaking) stopTts();
    else if (textSelection) speakTts(textSelection.text, l2Code);
  }, [isSpeaking, stopTts, speakTts, textSelection, l2Code]);

  const readFromSelection = useCallback(() => {
    if (!onReadFromHere || !textSelection) return;
    const selected = textSelection.text;
    let start = textSelection.startOffset;
    if (start === null || text.slice(start, start + selected.length) !== selected) {
      const found = text.indexOf(selected);
      if (found < 0 || text.indexOf(selected, found + 1) !== -1) return;
      start = found;
    }
    clearTextSelection();
    onReadFromHere(start);
  }, [textSelection, text, onReadFromHere, clearTextSelection]);

  const openSelectionLookup = useCallback(() => {
    if (!textSelection) return;
    if (onSelectionLookup) {
      const start = textSelection.startOffset;
      const end = start === null ? null : start + textSelection.text.length;
      onSelectionLookup(textSelection.text, start !== null && end !== null && text.slice(start, end) === textSelection.text ? { start, end } : undefined);
      clearTextSelection();
      return;
    }
    setSelectionLookup(textSelection);
  }, [textSelection, onSelectionLookup, clearTextSelection, text]);

  const closeSelectionLookup = useCallback(() => {
    setSelectionLookup(null);
    clearTextSelection();
  }, [clearTextSelection]);

  const abortRef = useRef<AbortController | null>(null);
  const loadingRef = useRef(false); // prevent concurrent fetches
  const lastTextRef = useRef(text); // avoid redundant tokenize re-triggers
  const tokenCacheRef = useRef(tokenCache); // stable access without deps churn
  tokenCacheRef.current = tokenCache;

  // ── ADR-0019: detect the source script to avoid re-simplifying
  // already-simplified Chinese. OpenCC's script-level t→cn is not idempotent:
  // it over-simplifies the ambiguous 乾 → 干 (the "dry/gān" reading),
  // corrupting an already-simplified name like 孙乾. When the source's
  // dominant script already matches the user's preference, tell each
  // TokenSpan to skip its per-token conversion entirely.
  const isChineseL2 = baseCode(l2Code) === 'zh';
  const scriptL2Settings = getL2(l2Code);
  const useScriptTraditional = isChineseL2 && scriptL2Settings.display.traditional;
  // Start by skipping (render the source as-is) so the common already-matched
  // case never shows a corrupt flash; flip to convert only once detection
  // confirms the source genuinely differs from the user's preference. Mirrors
  // the mobile TokenizedText, which also starts with an empty conversion map.
  // ADR-0019.
  const [skipScriptConversion, setSkipScriptConversion] = useState(true);
  useEffect(() => {
    // Non-Chinese L2s never convert in TokenSpan, so skip detection there.
    if (!isChineseL2) {
      setSkipScriptConversion(true);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const { detectChineseScript } = await import('@/lib/chinese-script');
        const detected = await detectChineseScript(text);
        if (cancelled) return;
        const preferred = useScriptTraditional ? 'traditional' : 'simplified';
        setSkipScriptConversion(detected === preferred);
      } catch {
        // Detection failed (e.g. OpenCC not loaded) — fall back to converting
        // (the pre-detection behaviour) rather than silently keeping the source.
        if (!cancelled) setSkipScriptConversion(false);
      }
    })();
    return () => { cancelled = true; };
  }, [text, useScriptTraditional, isChineseL2]);

  // Saved phrase candidates — every saved form (head + inflections) that could
  // span multiple tokens. The merge below collapses exact token-boundary
  // matches into one atomic token so multi-token phrases highlight as saved.
  const savedPhraseCandidates = useMemo(() => phrasesIn(text), [phrasesIn, text]);
  const highlightKanaForms = useHighlightKanaForms(highlightForm, highlightForms, l2Code, cacheVersion);

  // Tokens with saved multi-token phrases merged into single atomic tokens
  // (pure client-side retokenization — total length is preserved, so format
  // offsets, karaoke pacing, and sentence context stay aligned).
  //
  // SPEC-033 cross-boundary retokenization runs first: saved/search forms
  // that cross a token boundary (掘藏 inside 想掘|藏) or sit inside one token
  // (革命 inside 抓革命促) split their tokens into an atomic phrase token plus
  // placeholder fragments; mergePhraseTokens then collapses boundary-aligned
  // phrases as before. Fragments carry `lemmas: []` (non-interactive until
  // re-lemmatized) and are spliced back once their own lemmatization
  // resolves — the splice only applies when the results tile the fragment
  // exactly, so reconstruction can never break.
  const splitForms = useMemo(
    () => [...savedPhraseCandidates, ...highlightKanaForms, ...(highlightForm ? [highlightForm] : []), ...(highlightForms ?? [])],
    [savedPhraseCandidates, highlightKanaForms, highlightForm, highlightForms],
  );
  const splitResult = useMemo(
    () => splitPhraseTokens(text, tokens, splitForms),
    [text, tokens, splitForms],
  );
  const splitPlaceholders = splitResult.placeholders;

  // Re-lemmatize the placeholder fragments (e.g. 想 from 想掘) so they regain
  // their own lemma + pronunciation and become interactive again. Queued
  // through the shared batch queue; results land in a keyed map that the
  // splice memo reads. Cache-first: the fragment key is the same
  // `${l2Code}:${text}` key the line tokenizer uses. `attemptedRef` keeps
  // fragments that already resolved (successfully or empty) from being
  // re-requested when the effect re-runs for a sibling fragment.
  const [fragmentLemmas, setFragmentLemmas] = useState<Map<string, LemmatizedToken[]>>(new Map());
  const attemptedFragmentsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (splitPlaceholders.length === 0) return;
    let cancelled = false;
    for (const p of splitPlaceholders) {
      const key = `${l2Code}:${p.text}`;
      if (fragmentLemmas.has(key) || attemptedFragmentsRef.current.has(key)) continue;
      const cached = lemmatizeCache.get(key);
      if (cached && cached.length > 0) {
        attemptedFragmentsRef.current.add(key);
        setFragmentLemmas((prev) => new Map(prev).set(key, cached));
        continue;
      }
      attemptedFragmentsRef.current.add(key);
      enqueueLemmatize(p.text, l2Code)
        .then((result) => {
          if (cancelled || result.length === 0) return;
          setFragmentLemmas((prev) => new Map(prev).set(key, result));
        })
        .catch(() => { /* fragment stays non-interactive — same as before */ });
    }
    return () => { cancelled = true; };
  }, [splitPlaceholders, l2Code, fragmentLemmas]);

  const displayTokens = useMemo(() => {
    const { tokens: splitTokens } = splitResult;
    if (splitTokens === tokens) return mergePhraseTokens(text, tokens, splitForms);
    // Splice re-lemmatized fragments back in place of the placeholders. Each
    // splice clones the replacement tokens so identical fragments (想 twice)
    // never share object identity — TokenSpan's `selectedToken === token`
    // check and the isSaved/highlight memos key off object identity.
    let spliced = splitTokens;
    for (const p of splitPlaceholders) {
      const replacement = fragmentLemmas.get(`${l2Code}:${p.text}`);
      // Only splice when the re-lemmatized tokens tile the fragment exactly —
      // otherwise the fragment stays a non-interactive placeholder.
      if (!replacement) continue;
      const total = replacement.reduce((sum, t) => sum + t.text.length, 0);
      if (total !== p.text.length) continue;
      const cloned = replacement.map((t) => ({ ...t }));
      spliced = spliced.flatMap((t) => (t === p ? cloned : [t]));
    }
    return mergePhraseTokens(text, spliced, splitForms);
  }, [splitResult, splitPlaceholders, fragmentLemmas, l2Code, text, splitForms, tokens]);

  // Map markdown format ranges onto token indices by reconstructing character
  // offsets from the surface tokens (they concatenate back to `text`). Bails
  // out entirely when the reconstruction doesn't match, so formatting can
  // never corrupt token alignment.
  const tokenFormatStyles = useMemo(() => {
    if (!formats?.length) return null;
    const total = displayTokens.reduce((sum, t) => sum + t.text.length, 0);
    if (total !== text.length) return null;
    let pos = 0;
    const out: Array<'bold' | 'italic' | 'code' | 'link' | 'highlight' | 'strikethrough' | 'image' | null> = [];
    for (const token of displayTokens) {
      let fmt: 'bold' | 'italic' | 'code' | 'link' | 'highlight' | 'strikethrough' | 'image' | null = null;
      for (const f of formats) {
        if (pos < f.end && pos + token.text.length > f.start) {
          // Link styling wins over bold/italic/code so linked tokens always
          // read as links (their action lives in the dictionary popup).
          if (f.type === 'link') { fmt = 'link'; break; }
          // Text-range highlights are painted around the entire inline run below.
          if (f.type !== 'highlight' && f.type !== 'speech' && fmt === null) fmt = f.type;
        }
      }
      out.push(fmt);
      pos += token.text.length;
    }
    return out;
  }, [displayTokens, formats, text]);

  // Token index → inline-image URI for tokens inside an `image` format range.
  // The image replaces its alt text in the flow, so only the first token of a
  // contiguous image run actually draws the image (the rest collapse to it).
  const imageTokenMap = useMemo(() => {
    if (!formats?.some((f) => f.type === 'image')) return null;
    const total = displayTokens.reduce((sum, t) => sum + t.text.length, 0);
    if (total !== text.length) return null;
    let pos = 0;
    const map: Record<number, { url: string; alt?: string; link?: string }> = {};
    for (let i = 0; i < displayTokens.length; i++) {
      const token = displayTokens[i];
      if (!token) continue;
      const start = pos;
      const end = pos + token.text.length;
      const imgFmt = formats.find((f) => f.type === 'image' && f.start < end && f.end > start);
      if (imgFmt?.url) {
        const linkFmt = formats.find((f) => (
          f.type === 'link' && f.url && f.start <= imgFmt.start && f.end >= imgFmt.end
        ));
        map[i] = {
          url: imgFmt.url,
          ...(imgFmt.alt ? { alt: imgFmt.alt } : {}),
          ...(linkFmt?.url ? { link: linkFmt.url } : {}),
        };
      }
      pos = end;
    }
    return map;
  }, [displayTokens, formats, text]);

  // Char ranges of each display token in `text` (same reconstruction guard as
  // tokenFormatStyles — tokens concatenate back to `text` or we bail). Only
  // computed when a hover listener is attached.
  const tokenRanges = useMemo(() => {
    if (!onTokenHover && !readerTranslation && !onWordLookup && !highlightSourceRange && !formats?.some(f => f.type === 'highlight' || f.type === 'speech')) return null;
    if ((onWordLookup || highlightSourceRange || formats?.some(f => f.type === 'highlight' || f.type === 'speech')) && displayTokens.map(token => token.text).join('') !== text) return null;
    const total = displayTokens.reduce((sum, t) => sum + t.text.length, 0);
    if (total !== text.length) return null;
    let pos = 0;
    return displayTokens.map(t => {
      const range = { start: pos, end: pos + t.text.length };
      pos = range.end;
      return range;
    });
  }, [displayTokens, text, onTokenHover, readerTranslation, onWordLookup, highlightSourceRange, formats]);

  // Interleave inline elements (note badges and textbook blanks) into the
  // render order by the char offset each marker occupies in the clean text
  // (which is exactly what displayTokens concatenate back to). Each element is
  // drawn at the token boundary where its marker was stripped from — before the
  // token that follows it, or at the line end. Mirrors the inline-image
  // mechanism (SPEC-087).
  const renderItems = useMemo(() => {
    type Item =
      | { kind: 'token'; tokenIndex: number }
      | { kind: 'note'; marker: SubtitleNoteMarker }
      | { kind: 'blank'; blankId: string };

    if (noteMarkers.length === 0 && blankMarkers.length === 0) {
      return displayTokens.map((_, i) => ({ kind: 'token' as const, tokenIndex: i }));
    }

    // Two independent marker streams, merged in offset order.
    const notes = [...noteMarkers].sort((a, b) => a.index - b.index);
    const blanks = [...blankMarkers].sort((a, b) => a.index - b.index);
    const items: Item[] = [];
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
        // At the same offset the note wins, matching the previous behaviour
        // where notes were the only interleaved kind.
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

  // ── Lazy tokenization: only tokenize when visible, then stay tokenized ──
  useEffect(() => {
    if (hasBeenVisible) return; // already visible, no need to observe

    const el = containerRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setHasBeenVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' }, // start tokenizing 200px before it enters viewport
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [hasBeenVisible]);

  // ── Tokenization: fetch lemmatized tokens when visible ──
  // Chinese script conversion (simplified ↔ traditional) is handled
  // per-token by TokenSpan — TokenizedText always sends original text
  // to the lemmatizer for best Jieba quality (per ADR-0019).
  useEffect(() => {
    // Skip API call if tokens were pre-loaded
    if (preloadedTokens) {
      setTokens(preloadedTokens);
      setLoading(false);
      return;
    }

    // Lazy tokenization: don't fetch until visible
    if (!hasBeenVisible) return;

    const effectiveText = text;

    // If a video-level token cache is provided but hasn't finished loading yet,
    // keep the pulsing state — don't fall back to per-line API calls yet.
    // When tokenCacheLoaded flips to true, this effect re-fires and tries the
    // now-populated cache (or the queued-lemmatization path for imported videos).
    if (tokenCache && tokenCacheLoaded === false) {
      setLoading(true);
      return;
    }

    // Parent-driven lemmatization (reader pagination): don't start our own
    // queue request — the parent's onLemmatize covers every line on the page
    // and hands tokens back through the `tokens` prop.
    if (deferTokenization) {
      setLoading(true);
      return;
    }

    // Skip if we already have tokens for this text in cache AND state
    const cacheKey = `${l2Code}:${effectiveText}`;
    const cached = lemmatizeCache.get(cacheKey);
    if (cached && cached.length > 0) {
      setTokens(cached);
      setLoading(false);
      return;
    }

    // Prevent concurrent fetches for the same text
    if (loadingRef.current) return;
    loadingRef.current = true;

    // Cancel previous request
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (!effectiveText.trim()) {
      setTokens([]);
      setLoading(false);
      loadingRef.current = false;
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setSelectedToken(null);

    const tokenize = async () => {
      try {
        // 2. Video token cache (from /lemmatize-video-normalized)
        const tc = tokenCacheRef.current;
        if (tc) {
          const videoCached = tc.get(effectiveText);
          if (videoCached) {
            lemmatizeCache.set(cacheKey, videoCached);
            if (!cancelled) { setTokens(videoCached); setLoading(false); loadingRef.current = false; }
            return;
          }
        }

        // 3. Fall back to queued lemmatization — visible lines flush together
        // through /lemmatize-normalized/batch, with in-flight deduplication so
        // concurrent instances for the same text share a single request.
        let inflight = lemmatizeInflight.get(cacheKey);
        if (!inflight) {
          inflight = enqueueLemmatize(effectiveText, l2Code).finally(() => {
            lemmatizeInflight.delete(cacheKey);
          });
          lemmatizeInflight.set(cacheKey, inflight);
        }

        const resultTokens = await inflight;
        if (!cancelled) {
          setTokens(resultTokens);
          setLoading(false);
          loadingRef.current = false;
        }
      } catch (err: any) {
        if (err.name === 'AbortError') { loadingRef.current = false; return; }
        if (!cancelled) {
          setError(err?.message ?? 'Tokenization failed');
          setTokens([{ text: effectiveText, lemmas: [] }]);
          setLoading(false);
          loadingRef.current = false;
        }
      }
    };

    tokenize();
    return () => {
      cancelled = true;
      controller.abort();
      loadingRef.current = false;
    };
  }, [text, l2Code, preloadedTokens, tokenCacheLoaded, deferTokenization, hasBeenVisible]);

  // ── Bulk dictionary lookup: pre-fetch entries for all unique lemmas ──
  useEffect(() => {
    if (loading || error || displayTokens.length === 0) return;

    const uniqueLemmas = new Map<string, string>(); // text → part_of_speech
    for (const token of displayTokens) {
      for (const lemma of token.lemmas) {
        const t = lemma.lemma.trim();
        // Skip whitespace, punctuation, and single-char non-word tokens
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
      // Also include the surface form if it differs from all lemmas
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

    // Queue with other visible lines' lemmas so one flush covers many lines
    // (still lazy — only lemmatized, i.e. visible, lines enqueue anything).
    enqueueLookupWords(words, PYTHON_API_URL).then((queued) => { if (queued) setCacheVersion(v => v + 1); });
  }, [displayTokens, loading, error, l2Code]);

  // Enqueue lookups for the highlight terms themselves, so their dictionary
  // entries (alternate / phonetic_detail.kana — e.g. しかるべき for 然るべき)
  // land in the cache and highlightKanaForms can bridge kanji-head ↔ kana-
  // surface matching in the context sentence.
  useEffect(() => {
    const terms = [
      ...(highlightForm ? [highlightForm] : []),
      ...(highlightForms ?? []),
    ];
    if (terms.length === 0) return;
    enqueueLookupWords(
      terms.map((text) => ({ text, l2Code: baseCode(l2Code) })),
      PYTHON_API_URL,
    ).then((queued) => { if (queued) setCacheVersion(v => v + 1); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightForm, highlightForms, l2Code]);

  const handleTokenClick = useCallback((token: LemmatizedToken, rect?: DOMRect, el?: Element) => {
    // SPEC-033 (substring selection): when the user drag-selects a substring
    // inside one token (e.g. 革命 inside 抓革命促), the mouseup that ends the
    // drag also fires a click on that token — and click runs BEFORE the
    // deferred selection capture in useSelectionPopup. Without this guard the
    // click clears the selection (`clearTextSelection`) and opens the
    // whole-token popup, so the substring popup never appears. Read the LIVE
    // browser selection (not the hook's state): when a non-collapsed
    // selection intersects this token's DOM node, defer to it — the selection
    // popup (selected substring as the lookup term) opens and the click is
    // swallowed. Multi-token selections never fire a token click at all
    // (click targets the mousedown/mouseup common ancestor), so this only
    // arbitrates the same-token case. Only in selectionDictionary contexts —
    // per SPEC-033 §Where Enabled the SRS review card stays tap-only.
    if (selectionDictionary && el) {
      const sel = typeof window !== 'undefined' ? window.getSelection() : null;
      if (sel && !sel.isCollapsed && sel.rangeCount > 0 && sel.toString().trim()) {
        if (sel.getRangeAt(0).intersectsNode(el)) {
          // Diagnostic (gated by LOG_LEVEL): confirms the click was
          // suppressed in favor of the selection popup.
          log('TokenizedText: token click suppressed — active selection intersects token:', JSON.stringify(token.text));
          return;
        }
      }
    }
    if (onWordLookup) { onWordLookup(token, tokenRanges?.[displayTokens.indexOf(token)]); return; }
    setSelectedToken(prev => prev === token ? null : token);
    if (rect) {
      setPopupPosition({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
    }
    // A token popup supersedes the selection popup (and its lookup tooltip).
    clearTextSelection();
    setSelectionLookup(null);
  }, [selectionDictionary, clearTextSelection, setSelectionLookup, onWordLookup, tokenRanges, displayTokens]);

  useReviewPanel('sentence', strictReviewHighlight && !disablePopup && !onWordLookup ? {
    state: () => ({
      tokens: displayTokens.slice(0, 100).map(({text, lemmas}, index) => ({index, text, lemmas})),
      selected: selectedToken ? displayTokens.indexOf(selectedToken) : null,
    }),
    act: action => {
      if (action.kind === 'dismiss' && selectedToken) {
        setSelectedToken(null);
        return true;
      }
      if (action.kind !== 'token' || selectedToken) return false;
      const token = displayTokens[action.index];
      if (!token?.lemmas.length || !containerRef.current) return false;
      handleTokenClick(token, containerRef.current.getBoundingClientRect());
      return true;
    },
  } : null);

  // A new text selection supersedes the token dictionary popup.
  useEffect(() => {
    if (textSelection) setSelectedToken(null);
  }, [textSelection]);

  // Sentence containing the selected token — limits the saved context (and the
  // AI/image-search context) to the sentence the word was clicked in.
  const selectedContextText = useMemo(() => {
    if (!selectedToken) return null;
    return sentenceForToken(text, displayTokens, selectedToken, baseCode(l2Code), subtitleContext);
  }, [selectedToken, text, displayTokens, l2Code, subtitleContext]);

  // A reader token has a verified block offset; translate it to the exact
  // range in the retained sentence so later nested lookup may retarget it.
  const selectedTokenContextRange=useMemo(()=>{
    if(!selectedToken||selectedContextText==null)return undefined;
    const range=tokenRanges?.[displayTokens.indexOf(selectedToken)];
    if(!range||text.slice(range.start,range.end)!==selectedToken.text)return undefined;
    const snapshot=popupSelectionContext(text,selectedToken.text,range.start,baseCode(l2Code),subtitleContext);
    return snapshot.text===selectedContextText?snapshot.range:undefined;
  },[selectedToken,selectedContextText,tokenRanges,displayTokens,text,l2Code,subtitleContext]);

  // Sentence containing the selection — mirrors the token path so arbitrary
  // text selections get the same immediate-sentence context (Intl.Segmenter)
  // instead of the whole block.
  const selectedTextContext = useMemo(() => {
    const selected = selectionLookup ?? textSelection;
    return selected ? popupSelectionContext(text,selected.text,selected.startOffset,baseCode(l2Code),subtitleContext) : null;
  }, [selectionLookup, textSelection, text, l2Code, subtitleContext]);


  const baseLanguage = baseCode(l2Code);
  const savedLookup = baseLanguage === 'es'
    ? (text: string) => getCachedEntries(baseLanguage, text)
    : undefined;

  // Entry-id matching: once the batch dictionary lookup populates the cache,
  // highlight any token whose lemma resolves to one of the requested entries
  // (compared by id — e.g. the dictionary entry currently being viewed). The
  // cache is keyed by baseCode(l2Code), matching enqueueLookupWords, so reads
  // use the base code too. Re-evaluates whenever cacheVersion bumps.
  const highlightEntryIdSet = useMemo(
    () => new Set(highlightEntryIds ?? []),
    [highlightEntryIds],
  );
  const tokenHasTargetEntry = (token: LemmatizedToken): boolean => {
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
  };

  // Highlight the target word even when the tokenizer splits an inflected
  // surface form (e.g. 押し切られ → 押し切ら + れ): any token whose lemma
  // equals the saved head/form is the target.
  const tokenMatchesHighlight = (token: LemmatizedToken, index: number): boolean => {
    if (highlightSourceRange) {
      const range = tokenRanges?.[index];
      return !!range && range.end > highlightSourceRange.start && range.start < highlightSourceRange.end;
    }
    if (strictReviewHighlight) {
      return tokenMatchesReviewTarget(token, [
        ...(highlightForm ? [highlightForm] : []), ...(highlightForms ?? []), ...highlightKanaForms,
      ], l2Code) || tokenHasTargetEntry(token);
    }
    if (highlightForm && tokenMatchesAnyTerm(token, [highlightForm])) return true;
    if (highlightForms && highlightForms.length > 0) {
      // Effective forms: the requested forms + their entries' kana/alternate
      // surfaces (e.g. しかるべき for 然るべき) so a kana surface in the
      // context sentence matches its kanji headword.
      const effectiveForms = [...highlightForms, ...highlightKanaForms];
      if (tokenMatchesAnyTerm(token, effectiveForms)) return true;
      // Search terms can appear inside compound tokens (e.g. 武侠 in 武侠片) —
      // highlight the whole token so the L2 matches the translation bold.
      const surface = token.text.toLowerCase();
      return effectiveForms.some((f) => {
        const form = f.toLowerCase();
        return form.length > 0 && surface.includes(form);
      });
    }
    return tokenHasTargetEntry(token);
  };

  // Report surface forms of tokens that matched a dictionary entry back to
  // the inflection store ("other" category) — anywhere TokenizedText renders.
  // Once the batch lookup resolves (cacheVersion bumps), every token whose
  // lemma (or surface) has cached entries contributes its surface form to
  // each matched entry id. useInflectedSearchTerms subscribes and folds these
  // into the word's inflection list. addExtraForm dedupes, so this converges.
  useEffect(() => {
    if (displayTokens.length === 0) return;
    const base = baseCode(l2Code);
    for (const token of displayTokens) {
      const surface = token.text.trim();
      if (!surface || /^[\s\p{P}]+$/u.test(surface)) continue;
      const reported = new Set<string>();
      const reportEntry = (id: string) => {
        if (!id || reported.has(id)) return;
        reported.add(id);
        addExtraForm(base, id, surface);
      };
      for (const lemma of token.lemmas) {
        const entries = getCachedEntries(base, lemma.lemma);
        for (const e of entries ?? []) reportEntry(e.id);
      }
      const surfaceEntries = getCachedEntries(base, surface);
      for (const e of surfaceEntries ?? []) reportEntry(e.id);
    }
    // Re-run when the batch lookup resolves (cacheVersion) and when the
    // token set changes. Cache reads are live.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayTokens, cacheVersion, l2Code]);

  // ── Pre-visible: plain text, no tokenization yet ──
  if (!hasBeenVisible && !preloadedTokens) {
    return (
      <span ref={containerRef} lang={glyphLang} dir={contentDir} className={`${textColor ?? 'text-muted-foreground'} ${fontClass} ${cjkWrapClass} ${directionClass}`} style={{ ...textStyle, opacity: 0.8 }}>
        {highlightPlainText(text, formats)}
      </span>
    );
  }

  if (loading) {
    return (
      <span ref={containerRef} lang={glyphLang} dir={contentDir} className={`${textColor ?? (selectionDictionary ? '' : 'text-muted-foreground')} ${selectionDictionary ? '' : 'animate-pulse'} ${fontClass} ${cjkWrapClass} ${directionClass}`} style={textStyle}>
        {highlightPlainText(text, formats)}
      </span>
    );
  }

  if (error && tokens.length <= 1) {
    return (
      <span ref={containerRef} lang={glyphLang} dir={contentDir} className={`${textColor ?? 'text-muted-foreground'} ${fontClass} ${cjkWrapClass} ${directionClass}`} style={textStyle}>
        {highlightPlainText(text, formats)}
      </span>
    );
  }

  return (
    <>
      <span ref={containerRef} lang={glyphLang} dir={contentDir} className={`${textColor ?? ''} ${fontClass} ${cjkWrapClass} ${directionClass} ${selectionDictionary ? '[-webkit-touch-callout:none]' : ''}`}>
      <span style={textStyle}>
        {/* Precompute karaoke word weights once, outside the per-token loop */}
        {(() => {
          let totalWeight = 0;
          const weights: number[] = [];
          if (karaokeProgress !== undefined) {
            for (const token of displayTokens) {
              if (token.lemmas.length === 0) {
                weights.push(0);
              } else {
                const w = karaokeWordWeight(token.text);
                weights.push(w);
                totalWeight += w;
              }
            }
          }
          let cumulativeWeight = 0;
          const rendered = renderItems.map((item) => {
          // ── Note badge (SPEC-093): render the solid-circle marker where a
          // `[n]` note was stripped from the clean text. ──
          if (item.kind === 'note') {
            return (
              <NoteBadge
                key={`note-${item.marker.id}`}
                id={item.marker.id}
                muted={!item.marker.note}
                onClick={() => {
                  setSelectedToken(null);
                  setSelectedNote(item.marker);
                }}
              />
            );
          }
          // ── Textbook blank (SPEC-095): render the interactive blank where its
          // `{{bN}}` marker was stripped from the clean text. Rendered as a
          // sibling of TokenSpan, so the words on either side stay tappable for
          // the dictionary. ──
          if (item.kind === 'blank') {
            const blank = textbook?.task.blanks?.[item.blankId];
            // A marker with no matching blank spec renders nothing rather than
            // throwing; the content validator is what catches that case.
            if (!blank) return null;
            return (
                <BlankField
                  key={`blank-${item.blankId}`}
                  blank={blank}
                  variant={blankVariant}
                />
              );
          }
          const i = item.tokenIndex;
          const token = displayTokens[i]!;
          const l2Settings = getL2(l2Code);
          const nextToken = displayTokens[i + 1];
          const nextTokenIsSeparator = nextToken ? isSeparatorToken(nextToken.text) : true;
          const phoneticsShow = phonetics === false
            ? false
            : (isPhoneticsEligible(l2Code)
              ? l2Settings.tokenSpan.phonetics.show
              : false);
          // In karaoke mode, light each word once its weighted time slot begins.
          let isKaraokeSpoken: boolean | undefined;
          if (karaokeProgress !== undefined) {
            if (token.lemmas.length > 0) {
              // Light a word as soon as its weighted time slot begins — the word
              // currently being spoken — instead of waiting until it has finished.
              isKaraokeSpoken = totalWeight > 0
                ? karaokeProgress >= cumulativeWeight / totalWeight
                : true;
              cumulativeWeight += weights[i] ?? 0;
            } else {
              // Separators/punctuation stay fully visible in karaoke mode.
              isKaraokeSpoken = true;
            }
          }
          const fmt = tokenFormatStyles?.[i] ?? null;
          // ADR-0039: flat ruby run when interlinear definitions are off — the
          // word's ruby segments render as bare inline siblings with no
          // per-token wrapper box, so readings can overhang/distribute against
          // neighboring glyphs. The boxed TokenSpan stays when interlinear
          // definitions are on: the definition slot needs a token column under
          // every word, which the flat run cannot express.
          const effectiveShowDefinition = showDefinition ?? l2Settings.tokenSpan.definition.show;
          const flat = !effectiveShowDefinition;
          const savedRecord = matchToken(token, savedLookup);
          const tokenSpan = (
            <TokenSpan
              key={i}
              token={token}
              l2Code={l2Code}
              l1Code={l1.code}
              phoneticsMode={phoneticsShow}
              phoneticsConditions={l2Settings.tokenSpan.phonetics.conditions}
              userLevel={typeof userLevel === 'number' ? userLevel : undefined}
              glossTranslation={glossTranslation}
              quickGloss={quickGloss ?? settingsTokenizedText.quickGloss}
              showDefinition={effectiveShowDefinition}
              mode={modeOverride ?? settingsTokenizedText.mode}
              byeonggi={byeonggi ?? l2Settings.display.byeonggi}
              isSelected={selectedToken === token}
              isSaved={highlightSaved !== false && !!savedRecord}
              savedWordId={savedRecord?.id}
              isHighlighted={tokenMatchesHighlight(token, i)}
              blankHighlighted={blankHighlighted}
              quickGlossOnBlank={quickGlossOnBlank}
              nextTokenIsSeparator={nextTokenIsSeparator}
              onClick={(rect, el) => handleTokenClick(token, rect, el)}
              onHoverChange={onTokenHover && tokenRanges
                ? (hovering) => onTokenHover(hovering ? tokenRanges[i]! : null)
                : undefined}
              cacheVersion={cacheVersion}
              isKaraokeSpoken={isKaraokeSpoken}
              karaokeDimOpacity={karaokeDimOpacity}
              phoneticsOnHighlight={phoneticsOnHighlight}
              quickGlossOnHighlight={quickGlossOnHighlight}
              skipScriptConversion={skipScriptConversion}
              flat={flat}
              format={flat && fmt !== 'image' ? fmt : null}
            />
          );
          // Keyed wrapper (key = token index) for the flat/boxed token render.
          // Adjacent Han word tokens need an explicit break opportunity because
          // Chromium will not break a ruby run by itself; never put a <wbr/>
          // next to punctuation, so the browser's kinsoku rules still apply.
          const cjkBreakBefore = cjkWrap && i > 0
            && canBreakBetweenHan(displayTokens[i - 1]?.text, token.text);
          const withCjkBreak = (node: React.ReactNode) => (
            <React.Fragment key={i}>
              {cjkBreakBefore ? <wbr /> : null}
              {node}
            </React.Fragment>
          );
          // Inline image: an `image` format range replaces its alt text with
          // the image, drawn inline in the line flow (SPEC-087 §2). Render it
          // once at the first token of the contiguous image run; the remaining
          // tokens of that run render nothing so the image takes their place.
          if (fmt === 'image') {
            if (tokenFormatStyles?.[i - 1] === 'image') return null;
            const image = imageTokenMap?.[i];
            if (!image) return null;
            return (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={i}
                src={image.url}
                alt={image.alt ?? ''}
                referrerPolicy="no-referrer"
                className={`mx-0.5 inline-block max-h-[1.2em] max-w-[12em] w-auto h-auto object-contain align-middle ${onImageClick ? 'cursor-pointer' : ''}`}
                role={onImageClick ? 'button' : undefined}
                tabIndex={onImageClick ? 0 : undefined}
                aria-label={onImageClick ? t('action.open_image') : undefined}
                title={onImageClick ? t('action.open_image') : undefined}
                onClick={onImageClick ? (event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  onImageClick(image);
                } : undefined}
                onKeyDown={onImageClick ? (event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return;
                  event.preventDefault();
                  event.stopPropagation();
                  onImageClick(image);
                } : undefined}
              />
            );
          }
          // Flat run: format styling is folded into the segment element
          // classes inside TokenSpan — no wrapper element, which would
          // re-create the per-token box (ADR-0039).
          if (flat) return withCjkBreak(tokenSpan);
          if (fmt === 'bold') return withCjkBreak(<strong className="font-semibold">{tokenSpan}</strong>);
          if (fmt === 'italic') return withCjkBreak(<em>{tokenSpan}</em>);
          if (fmt === 'highlight') {
            return withCjkBreak(
              <mark className={`${HIGHLIGHT_CLASS}`}>
                {tokenSpan}
              </mark>
            );
          }
          if (fmt === 'code') {
            return withCjkBreak(<code className="rounded bg-muted px-1 font-mono text-[0.9em]">{tokenSpan}</code>);
          }
          if (fmt === 'strikethrough') {
            return withCjkBreak(<del className="line-through decoration-muted-foreground/60">{tokenSpan}</del>);
          }
          if (fmt === 'link') {
            return withCjkBreak(
              <span className="text-primary underline underline-offset-2 decoration-primary/40 hover:decoration-primary">
                {tokenSpan}
              </span>
            );
          }
          return withCjkBreak(tokenSpan);
        });
        // Reader search / speech ranges are continuous inline marks, not
        // isolated per-word chips. Structural tokens (spaces, punctuation)
        // remain inside the same mark, as do link and saved-word nodes.
        const ranges = formats?.filter(f => f.type === 'highlight' || f.type === 'speech') ?? [];
        if (!ranges.length || !tokenRanges) return rendered;
        const grouped: React.ReactNode[] = [];
        let run: React.ReactNode[] = [];
        let runStart = 0;
        let runMode = 0;
        const flush = () => {
          if (!run.length) return;
          grouped.push(runMode & 1
            ? <mark key={`range-${runStart}`} data-reader-range-highlight data-reader-speech-range={!!(runMode & 2) || undefined} className={HIGHLIGHT_CLASS}>{run}</mark>
            : <span key={`speech-${runStart}`} data-reader-speech-range className="text-highlight-foreground">{run}</span>);
          run = [];
        };
        renderItems.forEach((item, index) => {
          const range = item.kind === 'token' ? tokenRanges[item.tokenIndex] : null;
          const mode = range ? ranges.reduce((flags, f) =>
            f.start < range.end && f.end > range.start ? flags | (f.type === 'speech' ? 2 : 1) : flags, 0) : 0;
          if (mode !== runMode) flush();
          runMode = mode;
          if (mode) {
            if (!run.length) runStart = index;
            run.push(rendered[index]);
          } else grouped.push(rendered[index]);
        });
        flush();
        return grouped;
      })()}
      </span>

      {/* Dictionary popup */}
      {!disablePopup && !onWordLookup && selectedToken && (
        <DictionaryPopup
          reviewSentence={strictReviewHighlight}
          token={selectedToken}
          l1Code={l1.code}
          l2Code={l2Code}
          context={{
            ...webLookupContext(externalContext,tokenRanges?.[displayTokens.indexOf(selectedToken)]?.start),
            form: selectedToken.text,
            text: selectedContextText ?? text,
          }}
          contextHighlightRange={selectedTokenContextRange}
          contextAnchorRange={externalContext?.form&&externalContext?.text?null:selectedTokenContextRange}
          readerTranslation={readerContextTranslation(text, readerTranslation,
            tokenRanges?.[displayTokens.indexOf(selectedToken)]?.start)}
          position={popupPosition ?? undefined}
          linkUrl={href && (onOpenLink || /^https?:\/\//i.test(href)) ? href : undefined}
          onOpenLink={onOpenLink}
          onClose={() => setSelectedToken(null)}
        />
      )}

      {/* Note popup — opened by tapping a note badge (SPEC-093) */}
      {selectedNote && (
        <NotePopup
          note={selectedNote}
          onClose={() => setSelectedNote(null)}
        />
      )}
      </span>

      {/* Selection tooltip — copy / read aloud / look up; the native
          selection stays active so the learner can keep adjusting it by
          dragging the handles. "Look up" opens the dictionary popup.
          Rendered through a portal to <body> because the tokenized text
          lives inside a <p> — a <div> tooltip there would be invalid HTML and
          trigger a hydration error. */}
      {selectionDictionary && textSelection && !selectionLookup &&
        typeof document !== 'undefined' &&
        createPortal(
          <SelectionTooltip
            text={textSelection.text}
            rect={textSelection.rect}
            onCopy={copySelection}
            onSpeak={speakSelection}
            onReadFromHere={onReadFromHere ? readFromSelection : undefined}
            onLookUp={openSelectionLookup}
            isSpeaking={isSpeaking}
            within={onSelectionLookup ? containerRef.current?.closest<HTMLElement>('[data-slot="dialog-content"]') : undefined}
          />,
          (onSelectionLookup && containerRef.current?.closest('[data-slot="dialog-content"]')) || document.body,
        )}

      {/* Selection dictionary popup — the selected text becomes the lookup term */}
      {selectionDictionary && !onSelectionLookup && selectionLookup && (
        <DictionaryPopup
          token={{ text: selectionLookup.text, lemmas: [] }}
          l1Code={l1.code}
          l2Code={l2Code}
          context={{
            ...webLookupContext(externalContext,selectionLookup.startOffset!=null&&text.slice(selectionLookup.startOffset,selectionLookup.startOffset+selectionLookup.text.length)===selectionLookup.text?selectionLookup.startOffset:undefined),
            form: selectionLookup.text,
            text: selectedTextContext?.text ?? text,
          }}
          contextHighlightRange={selectedTextContext?.range}
          contextAnchorRange={externalContext?.form&&externalContext?.text?null:(selectionLookup.startOffset!=null&&text.slice(selectionLookup.startOffset,selectionLookup.startOffset+selectionLookup.text.length)===selectionLookup.text?selectedTextContext?.range??null:null)}
          readerTranslation={readerContextTranslation(text, readerTranslation,
            selectionLookup.startOffset ?? undefined)}
          position={selectionLookup.rect}
          linkUrl={href && (onOpenLink || /^https?:\/\//i.test(href)) ? href : undefined}
          onOpenLink={onOpenLink}
          extractPhrases
          onClose={closeSelectionLookup}
        />
      )}
    </>
  );
};

TokenizedText.displayName = 'TokenizedText';

export default TokenizedText;
