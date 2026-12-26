import {useTranslationOwner} from './translation-auth';
import {translateExtensionBatch} from './translation-batch';
import {useTranslationVisibility} from './use-translation-visibility';
/**
 * TranscriptApp — React component that renders tokenized subtitle lines.
 *
 * Replaces the vanilla JS renderCues() in content-entry.js.
 * Each subtitle line is tokenized via the Python API and displayed with
 * clickable words, furigana/pinyin ruby text, and lemma tooltips.
 */

import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import type { DictionaryEntry, LemmatizedToken } from '@langplayer/shared';
import { glyphLangTag } from '@langplayer/shared';
import { decideAutoScroll, EDGE_MARGIN, SCROLL } from '@langplayer/shared';
import { buildRuby, baseCode, subscribeToCache, enqueueLookupWords, shouldShowPhonetics, isRTL, katakanaToHiragana, mergePhraseTokens, getCachedEntryById, rubyReading, getCachedEntries, resolveByeonggi } from '@langplayer/utils';
import type { RubySegment } from '@langplayer/utils';
import { Ellipsis } from './components/Icons';
import { ProBanner } from './components/ProBanner';
import { SavedWordsProvider, useSavedWords } from './components/SavedWordsProvider';
import { savedWordIdForToken, getCachedQuickGloss, getCachedL1Gloss, fetchL1Gloss } from './quick-gloss';
import { API_BASE } from './api-config';
import { apiFetch } from './api-fetch';
import { useTranslateLines } from './use-translate-lines';
import { useBatchLemmatize } from './use-batch-lemmatize';
import { useSubscription } from './use-subscription';
import { useLazyCueWindow, computeCueWindow, WINDOW_LOOKAHEAD_LINES } from './lazy-window';
import { useSelectionPopup, type TextSelectionInfo } from './use-selection-popup';
import { SelectionTooltip } from './components/SelectionTooltip';
import { alignSourceOffsets, capturedSentence } from './source-capture-anchor';
import type { SubCue } from './use-translate-lines';
import { t, getLocaleVersion, log, logwarn, logerr } from './i18n';
import { applySpeechToUtterance, loadSpeechSettings, DEFAULT_PLAYBACK } from './extension-settings';
import { collectLookupCache, type LookupCacheGroup } from './lookup-cache';
import { fetchProgressLevel } from './progress-level';
import { RareGlyphText } from './rare-glyph';
import { toTraditional, toSimplified } from './chinese-script';

/** ADR-0034: free users see the first 10 transcript lines. */
const FREE_TRANSCRIPT_LINES = 10;

/** Re-render the transcript when the shared dictionary cache is populated by
 *  the lazy batch lookup, so quick glosses appear without a manual refresh. */
function useDictionaryCacheVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => subscribeToCache(() => setVersion((v) => v + 1)), []);
  return version;
}

// ── Types ──────────────────────────────────────────────────────────────────

interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

interface TranscriptAppProps {
  cues: SubtitleCue[];
  activeCueIdx: number;
  translationActive?:boolean;
  /** Current playback time (seconds), pushed by the content script for the
   *  karaoke word-highlighting clock (SPEC-135 karaoke visual). */
  currentTime?: number;
  l2Code: string;
  l1Code: string;
  onSeekTo: (timeSec: number) => void;
  loadingL2?: string;
  localeVersion?: number;
  /** Video/page title (document.title), used for word-saving context. */
  videoTitle?: string;
  /** Page URL, used to extract platform/video ID for word-saving context. */
  pageUrl?: string;
  onDictionaryOpen?: (request: DictionaryModalRequest | null) => void;
  onLineExplainOpen?: (request: LineExplanationRequest | null) => void;
  /** Opens the extension's login dialog from the Pro banner's log-in prompt
   *  (SPEC-134 §1.1 part 5) — provided by the side panel host. */
  onRequireLogin?: () => void;
}

export interface DictionaryModalRequest {
  token: LemmatizedToken;
  l1Code: string;
  l2Code: string;
  contextText?: string;
  cueStartTime?: number;
  cueEndTime?: number;
  videoContext?: boolean;
  videoTitle?: string;
  pageUrl?: string;
  /** Entries already in this context's batch cache (ARCH-019). The modal
   *  renders in the page-dictionary-frame iframe, whose module cache is
   *  separate, so the payload carries them across to avoid a cold lookup. */
  cachedEntries?: LookupCacheGroup[];
  cachedL1Entries?: DictionaryEntry[];
}

export interface LineExplanationRequest {
  cue: { text: string; start: number; end: number };
  l1Code: string;
  l2Code: string;
}

// Re-export SubCue type for content-entry.js
export type { SubCue };

// ── Note: token cache lives in use-batch-lemmatize.ts ──────────────────────

// ── Tokenized Line Component ───────────────────────────────────────────────

interface TokenizedLineProps {
  text: string;
  l2Code: string;
  /** User's native language — passed through for the quick gloss (l1 ≠ en). */
  l1Code: string;
  isActive: boolean;
  /** True when this line is inside the active tokenization lookahead window. */
  tokenizeAhead: boolean;
  showPhonetics: boolean;
  /** SPEC-135 EXT-8: phonetics tri-state from Settings. */
  phoneticsMode: PhoneticsMode;
  /** Show an inline first definition after saved words (apps/web quick gloss). */
  quickGloss?: boolean;
  /** "Hard words only" scope: gate readings on word difficulty (apps/web parity). */
  hardWordsOnly?: boolean;
  /** Learner's proficiency level (1–7). Only used when hardWordsOnly. */
  userLevel?: number;
  /** SPEC-135 EXT-31: show a dictionary definition under every tokenized word. */
  showDefinition?: boolean;
  /** SPEC-135 EXT-31: blank saved words for self-testing (tap to reveal). */
  quizMode?: boolean;
  /** SPEC-135 EXT-31: ko hanja / vi hán tự alongside the word. */
  byeonggi?: boolean;
  /** SPEC-135 EXT-31 / EXT-11: zh script preference (true = traditional). */
  useTraditional?: boolean;
  /** SPEC-135 karaoke visual: 0–1 progress through this line. */
  karaokeProgress?: number;
  onClickLine: () => void;
  onTokenClick: (token: LemmatizedToken, sourceOffset?: number) => void;
  /** Bumped when the shared dictionary cache is populated (batch lookup). */
  cacheVersion?: number;
  /** Enable drag-select → dictionary lookup (SPEC-033 web parity). */
  selectionDictionary?: boolean;
  /** Called with a text selection: the selected text, its offset within the
   *  line's source text, and the line's source text. */
  onSelectionLookup?: (text: string, startOffset: number | null, sourceText: string) => void;
}

const TokenizedLine: React.FC<TokenizedLineProps> = React.memo(
  ({ text, l2Code, l1Code, isActive, tokenizeAhead, showPhonetics, phoneticsMode, quickGloss = false, hardWordsOnly = false, userLevel = 0, showDefinition = false, quizMode = false, byeonggi = false, useTraditional = false, karaokeProgress, onClickLine, onTokenClick, cacheVersion, selectionDictionary, onSelectionLookup }) => {
    const [visible, setVisible] = useState(false);
    const containerRef = useRef<HTMLSpanElement>(null);
    const { getTokens, isQueued, enqueue } = useBatchLemmatize();
    const { containerRef: selectionRef, selection, clear: clearSelection } = useSelectionPopup<HTMLSpanElement>(!!selectionDictionary);

    // ── Drag-select → tooltip → dictionary popup (SPEC-033 / SPEC-135 EXT-25) ──
    // Web shows Copy · Read aloud · Look up above the selection and opens the
    // dictionary only on "Look up". The selection stays alive until an action
    // (or a dismissal) clears it.
    const [pendingSelection, setPendingSelection] = useState<TextSelectionInfo | null>(null);
    useEffect(() => {
      if (!selectionDictionary || !selection) return;
      setPendingSelection(selection);
    }, [selectionDictionary, selection]);

    const clearPendingSelection = useCallback(() => {
      setPendingSelection(null);
      clearSelection();
    }, [clearSelection]);

    const handleSelectionCopy = useCallback(() => {
      if (pendingSelection) navigator.clipboard.writeText(pendingSelection.text).catch(() => {});
      clearPendingSelection();
    }, [pendingSelection, clearPendingSelection]);

    const handleSelectionReadAloud = useCallback(() => {
      if (!pendingSelection) return;
      try {
        const utterance = new SpeechSynthesisUtterance(pendingSelection.text);
        speechSynthesis.cancel();
        void loadSpeechSettings().then((speech) => {
          applySpeechToUtterance(utterance, l2Code, speech);
          speechSynthesis.speak(utterance);
        });
      } catch (err) {
        logwarn('[TRANSCRIPT] selection read-aloud failed', err);
      }
      clearPendingSelection();
    }, [pendingSelection, l2Code, clearPendingSelection]);

    const handleSelectionLookUp = useCallback(() => {
      if (!pendingSelection) return;
      onSelectionLookup?.(pendingSelection.text, pendingSelection.startOffset, text);
      clearPendingSelection();
    }, [pendingSelection, onSelectionLookup, text, clearPendingSelection]);

    const shouldTokenize = visible || tokenizeAhead;
    const tokens = shouldTokenize ? getTokens(text, l2Code) : null;
    const queued = shouldTokenize && !tokens && isQueued(text, l2Code);

    // SPEC-135 EXT-12: collapse contiguous token spans that reconstruct a saved
    // multi-token phrase into one atomic token, so the phrase highlights,
    // glosses and clicks as a unit (apps/web mergePhraseTokens). The prefetch
    // above still sees the raw tokens, so every part is looked up.
    const { savedWords } = useSavedWords();
    const displayTokens = useMemo(() => {
      if (!tokens || tokens.length === 0) return tokens;
      const forms = (savedWords[l2Code] ?? []).flatMap((word) => word.forms ?? []);
      if (forms.length === 0) return tokens;
      try {
        return mergePhraseTokens(text, tokens, forms);
      } catch {
        return tokens;
      }
    }, [tokens, savedWords, l2Code, text]);

    // SPEC-135 karaoke visual: cumulative word weights, so each word is
    // "spoken" once the line's progress passes its share (web parity).
    const karaokeWeights = useMemo(() => {
      if (karaokeProgress === undefined || !displayTokens) return null;
      const weights = displayTokens.map((token) => (
        token.lemmas.length === 0 ? 0 : karaokeWordWeight(token.text)
      ));
      const total = weights.reduce((sum, weight) => sum + weight, 0);
      if (total <= 0) return null;
      let cumulative = 0;
      return weights.map((weight) => {
        cumulative += weight;
        return cumulative / total;
      });
    }, [displayTokens, karaokeProgress]);

    // Lines inside the lookahead window request tokenization even before they
    // scroll into view; the shared queue coalesces them into one batch.
    useEffect(() => {
      if (!shouldTokenize) return;
      if (getTokens(text, l2Code) || isQueued(text, l2Code)) return;
      enqueue(text, l2Code);
    }, [shouldTokenize, text, l2Code, getTokens, isQueued, enqueue]);

    // ── Lazy dictionary batch lookup ──
    // Once this line's tokens arrive (it is visible or inside the rolling
    // window), enqueue its unique lemmas for /dictionary/lookup-batch through
    // the shared @langplayer/utils cache — the same stage apps/web + apps/mobile
    // run. Identical words across lines are looked up once; off-window lines
    // never enqueue anything, so the lookup is lazy like tokenization.
    useEffect(() => {
      if (!tokens || tokens.length === 0) return;
      const base = baseCode(l2Code);
      const unique: string[] = [];
      const seen = new Set<string>();
      const add = (t: string) => {
        const trimmed = t.trim();
        if (!trimmed || /^[\s\p{P}]+$/u.test(trimmed) || seen.has(trimmed)) return;
        seen.add(trimmed);
        unique.push(trimmed);
      };
      for (const token of tokens) {
        for (const lemma of token.lemmas) add(lemma.lemma);
        add(token.text);
      }
      if (unique.length === 0) return;
      enqueueLookupWords(
        unique.map((word) => ({ text: word, l2Code: base })),
        API_BASE,
      )
        .then((queuedBatch) => {
          if (queuedBatch) log(`[DICT] batch lookup queued ${unique.length} words for "${text.slice(0, 20)}"`);
        })
        .catch(() => {});
    }, [tokens, l2Code, text]);

    // ── Lazy visibility: show raw text until scrolled near viewport ──
    useEffect(() => {
      if (visible) return;
      const el = containerRef.current;
      if (!el) return;

      const observer = new IntersectionObserver(
        ([entry]) => {
          if (entry?.isIntersecting) {
            setVisible(true);
            observer.disconnect();
          }
        },
        { rootMargin: '200px' },
      );

      observer.observe(el);
      return () => observer.disconnect();
    }, [visible, text]);

    const sourceOffsets=useMemo(()=>alignSourceOffsets(text,displayTokens??[]),[text,displayTokens]);

    // ── Render: TOKENS → raw (not queued) → pulsating (queued) → hidden
    return (
      <>
      <span
        ref={(el) => { containerRef.current = el; selectionRef.current = el; }}
        className={`lpv-cue-text ${isActive ? 'lpv-active-text' : ''}`}
        lang={glyphLangTag(baseCode(l2Code), false)}
        dir={isRTL(l2Code) ? 'rtl' : 'ltr'}
        onClick={(e) => { e.stopPropagation(); onClickLine(); }}
      >
        {displayTokens ? (
          displayTokens.map((token, i) => {
            const nextTicket = displayTokens[i + 1];
            const nextTokenIsSeparator = !nextTicket || nextTicket.lemmas.length === 0;
            return (
              <TokenSpan
                key={i}
                token={token}
                l2Code={l2Code}
                l1Code={l1Code}
                isActive={isActive}
                showPhonetics={showPhonetics}
                phoneticsMode={phoneticsMode}
                quickGloss={quickGloss}
                nextTokenIsSeparator={nextTokenIsSeparator}
                hardWordsOnly={hardWordsOnly}
                userLevel={userLevel}
                showDefinition={showDefinition}
                quizMode={quizMode}
                byeonggi={byeonggi}
                useTraditional={useTraditional}
                isKaraokeSpoken={karaokeWeights ? karaokeProgress! >= karaokeWeights[i]! : undefined}
                onClickLine={onClickLine}
                onTokenClick={(clicked)=>onTokenClick(clicked,sourceOffsets[i])}
                cacheVersion={cacheVersion}
              />
            );
          })
        ) : queued ? (
          <span className="lpv-cue-loading">{text}</span>
        ) : (
          <span>{text}</span>
        )}
      </span>
      {pendingSelection && (
        <SelectionTooltip
          rect={pendingSelection.rect}
          text={pendingSelection.text}
          l2Code={l2Code}
          onCopy={handleSelectionCopy}
          onReadAloud={handleSelectionReadAloud}
          onLookUp={handleSelectionLookUp}
          onDismiss={clearPendingSelection}
        />
      )}
      </>
    );
  },
);
TokenizedLine.displayName = 'TokenizedLine';

// ── Token Span Component ───────────────────────────────────────────────────

/** SPEC-135 EXT-8: Settings → Display → Show phonetics tri-state. */
type PhoneticsMode = 'above' | 'replace' | 'off';

interface TokenSpanProps {
  token: LemmatizedToken;
  l2Code: string;
  /** User's native language — used for per-word L1 gloss lookup when l1 ≠ en. */
  l1Code: string;
  isActive: boolean;
  showPhonetics: boolean;
  /** SPEC-135 EXT-8: settings tri-state — 'above' (ruby), 'replace' (reading
   *  replaces the word) or 'off'. */
  phoneticsMode: PhoneticsMode;
  /** Show an inline first definition after saved words (apps/web quick gloss). */
  quickGloss?: boolean;
  /** True when the following token is whitespace/punctuation — the gloss omits
   *  its trailing space so the existing gap shows instead of a double space. */
  nextTokenIsSeparator?: boolean;
  /** "Hard words only" scope: gate readings on word difficulty (apps/web parity). */
  hardWordsOnly?: boolean;
  /** Learner's proficiency level (1–7). Only used when hardWordsOnly. */
  userLevel?: number;
  /** SPEC-135 EXT-31 display controls (see TokenSpanProps). */
  showDefinition?: boolean;
  quizMode?: boolean;
  byeonggi?: boolean;
  useTraditional?: boolean;
  /** SPEC-135 karaoke visual: false = not spoken yet (dimmed). */
  isKaraokeSpoken?: boolean;
  onClickLine: () => void;
  onTokenClick: (token: LemmatizedToken) => void;
  /** Bumped when the shared dictionary cache is populated (batch lookup). */
  cacheVersion?: number;
}

const TokenSpan: React.FC<TokenSpanProps> = React.memo(
  ({ token, l2Code, l1Code, isActive, showPhonetics, phoneticsMode, quickGloss = false, nextTokenIsSeparator = false, hardWordsOnly = false, userLevel = 0, showDefinition = false, quizMode = false, byeonggi = false, useTraditional = false, isKaraokeSpoken, onClickLine, onTokenClick, cacheVersion }) => {
    const { savedWordIdByForm } = useSavedWords();

    // Resolve the saved entry id (surface form first, then lemma forms) so the
    // quick gloss shows the entry the user actually saved (apps/web parity).
    const savedWordId = savedWordIdForToken(token, savedWordIdByForm);
    const isSaved = savedWordId != null;

    // ── L1-translated quick gloss (apps/web token-span.tsx parity) ──
    // The batch lookup returns English definitions; for a saved word with quick
    // gloss on and l1 ≠ en, fetch the L1-translated definition individually.
    const [l1GlossDef, setL1GlossDef] = useState<string | null>(null);
    /** SPEC-135 EXT-31: quiz mode reveals one blank per tap. */
    const [quizRevealed, setQuizRevealed] = useState(false);
    useEffect(() => { setQuizRevealed(false); }, [token.text]);
    useEffect(() => {
      if (!isSaved || !quickGloss || l1Code === 'en' || l1Code === baseCode(l2Code)) {
        setL1GlossDef(null);
        return;
      }
      // Already-translated entry cached by the dictionary popup/review page?
      const cached = getCachedL1Gloss(l2Code, l1Code, savedWordId);
      if (cached) { setL1GlossDef(cached); return; }
      let cancelled = false;
      fetchL1Gloss(token, savedWordId, l1Code, l2Code).then((def) => {
        if (!cancelled) setL1GlossDef(def);
      });
      return () => { cancelled = true; };
    }, [isSaved, quickGloss, l1Code, l2Code, savedWordId, token]);

    // Structural tokens
    if (token.text === '\n' || token.text === '\r') {
      return <br />;
    }

    const isWord = token.lemmas.length > 0;

    // Punctuation, spaces — raw text
    if (!isWord) {
      return <>{token.text}</>;
    }

    // ── "Hard words only" filter: suppress readings for easy words ──
    // Uses the shared phonetics gate (@langplayer/utils shouldShowPhonetics) so
    // the video transcript and the page tokenizer make the identical decision.
    const showPhoneticsForWord = shouldShowPhonetics({
      phoneticsOn: showPhonetics,
      scope: hardWordsOnly ? 'hard' : 'all',
      userLevel,
      l2Code,
      lemmas: token.lemmas,
    });

    // Build ruby/replace segments — gated by showPhoneticsForWord.
    // SPEC-135 EXT-8: "Above" renders ruby; "Replace" renders the reading in
    // place of the word (ja only when the token has kanji, katakana readings
    // normalized to hiragana — apps/web token-span.tsx parity); "Off" renders
    // the plain word.
    // SPEC-135 EXT-16: a saved homograph renders the reading of the entry the
    // learner actually saved, not the lemmatizer's guess (ARCH-017).
    // SPEC-136: the same shared rule applies the language gate, so a saved
    // Latin-script word gets no ruby even when its entry carries IPA.
    const savedEntry = savedWordId ? getCachedEntryById(baseCode(l2Code), savedWordId) : undefined;
    const reading = rubyReading({
      tokenPronunciation: token.pronunciation,
      savedEntry,
      surface: token.text,
      l2Code,
    });
    const l2Base = baseCode(l2Code);
    // SPEC-135 EXT-31 quiz mode: a saved word renders as blanks until tapped.
    const isQuizBlank = quizMode && isSaved && !quizRevealed;
    // SPEC-135 EXT-31 / EXT-11: zh script preference applied at render (display
    // only — tokenization/lookup keep the source text).
    const hasHanChar = /[\u3400-\u4DBF\u4E00-\u9FFF]/.test(token.text);
    const displayText = (l2Base === 'zh' && hasHanChar)
      ? (useTraditional ? toTraditional(token.text) : toSimplified(token.text))
      : token.text;
    const isJapanese = l2Base === 'ja';
    const hasKanji = /[\u3400-\u4DBF\u4E00-\u9FFF\u3005\u3006]/.test(token.text);
    const replaceReading = phoneticsMode === 'replace'
      && showPhoneticsForWord
      && !!reading && reading !== token.text
      && (!isJapanese || hasKanji);
    const phoneticText = replaceReading
      ? (isJapanese ? katakanaToHiragana(reading!) : reading!)
      : null;
    const hasPhonetics = phoneticsMode === 'above'
      && showPhoneticsForWord
      && !!reading && reading !== token.text;
    const rubySegments: RubySegment[] | null = hasPhonetics
      ? buildRuby(displayText, reading!, l2Code)
      : null;

    const lemmaTitle = token.lemmas.map((l) => l.lemma).join(', ');

    // Inline gloss definition: prefer the L1-translated def (when fetched),
    // then the saved entry's cached def, then the first cached match.
    const quickGlossDef = (isSaved && quickGloss)
      ? (l1GlossDef ?? getCachedL1Gloss(l2Code, l1Code, savedWordId) ?? getCachedQuickGloss(token, savedWordId, l2Code))
      : null;
    const titleDef = quickGlossDef ?? getCachedQuickGloss(token, savedWordId, l2Code);
    const title = titleDef ? `${lemmaTitle} — ${titleDef}` : lemmaTitle;

    // SPEC-135 EXT-31: interlinear definition under every tokenized word.
    const interlinearDef = (showDefinition && !isQuizBlank)
      ? (getCachedQuickGloss(token, savedWordId, l2Code) ?? null)
      : null;

    // SPEC-135 EXT-31: ko hanja / vi hán tự from the dictionary matches, via the
    // shared resolver (saved entry wins, ambiguous matches add nothing).
    let byeonggiText: string | null = null;
    if (byeonggi && !isQuizBlank && (l2Base === 'ko' || l2Base === 'vi')) {
      const savedEntryForHan = savedWordId ? getCachedEntryById(l2Base, savedWordId) : undefined;
      for (const lemma of token.lemmas) {
        const lookupTexts = lemma.lemma === lemma.lemma.toLowerCase()
          ? [lemma.lemma]
          : [lemma.lemma, lemma.lemma.toLowerCase()];
        for (const lookupText of lookupTexts) {
          const entries = getCachedEntries(l2Base, lookupText);
          if (!entries || entries.length === 0) continue;
          byeonggiText = resolveByeonggi({ base: l2Base, entries, savedEntry: savedEntryForHan ?? null });
          break;
        }
        if (byeonggiText) break;
      }
    }

    // Saved-word highlight is scoped to the word content, never the gloss
    // (apps/web wordBgClass), so the inline `('def')` stays unhighlighted.
    const wordNode = (
      <span
        className={`lpv-token-word${isSaved ? ' lpv-token-saved' : ''}${isQuizBlank ? ' lpv-token-quiz-blank' : ''}`}
        lang={glyphLangTag(l2Base, false)}
        dir={isRTL(l2Code) ? 'rtl' : 'ltr'}
        style={isKaraokeSpoken === false ? { opacity: KARAOKE_DIM_OPACITY } : undefined}
      >
        {isQuizBlank
          ? '＿'.repeat(Math.max(1, [...token.text].length))
          : phoneticText
            ? <RareGlyphText text={phoneticText} />
            : rubySegments
              ? rubySegments.map((seg, j) =>
                  seg.reading ? (
                    <ruby key={j}>
                      <RareGlyphText text={seg.text} />
                      <rt className="select-none" dir="ltr">{seg.reading}</rt>
                    </ruby>
                  ) : (
                    <React.Fragment key={j}><RareGlyphText text={seg.text} /></React.Fragment>
                  ),
                )
              : <RareGlyphText text={displayText} />}
      </span>
    );

    const annotatedWord = (
      <>
        {wordNode}
        {byeonggiText && !isQuizBlank && (
          <span className="lpv-token-byeonggi select-none" lang={glyphLangTag(l2Base, false)}>{byeonggiText}</span>
        )}
      </>
    );

    return (
      <span
        className={`lpv-token ${isActive ? 'lpv-token-active' : ''}`}
        title={title}
        onClick={(e) => {
          e.stopPropagation();
          // SPEC-135 EXT-31: a quiz blank reveals on tap instead of opening the
          // dictionary popup (web quiz-mode behavior).
          if (isQuizBlank) {
            setQuizRevealed(true);
            return;
          }
          onTokenClick(token);
        }}
      >
        {interlinearDef ? (
          <span className="lpv-token-stack">
            <span className="lpv-token-top">{annotatedWord}</span>
            <span className="lpv-token-definition select-none" lang={l1Code}>{interlinearDef}</span>
          </span>
        ) : annotatedWord}
        {quickGlossDef && !isQuizBlank && (
          <span lang={l1Code} className="lpv-token-gloss select-none">
            {' (‘'}
            {quickGlossDef}
            {'’)'}
            {!nextTokenIsSeparator ? ' ' : null}
          </span>
        )}
      </span>
    );
  },
);
TokenSpan.displayName = 'TokenSpan';

// ── Cue Line Component ─────────────────────────────────────────────────────

interface CueLineProps {
  translationOwner:string|null;
  onRequireLogin?:()=>void;
  cue: SubtitleCue;
  index: number;
  isActive: boolean;
  tokenizeAhead: boolean;
  isPro: boolean;
  l2Code: string;
  /** User's native language — passed through for the quick gloss (l1 ≠ en). */
  l1Code: string;
  showPhonetics: boolean;
  /** SPEC-135 EXT-8: phonetics tri-state from Settings (above / replace / off). */
  phoneticsMode: PhoneticsMode;
  /** Show an inline first definition after saved words (apps/web quick gloss). */
  quickGloss?: boolean;
  /** "Hard words only" scope: gate readings on word difficulty (apps/web parity). */
  hardWordsOnly?: boolean;
  /** Learner's proficiency level (1–7). Only used when hardWordsOnly. */
  userLevel?: number;
  /** SPEC-135 EXT-31 display controls (see TokenSpanProps). */
  showDefinition?: boolean;
  quizMode?: boolean;
  byeonggi?: boolean;
  useTraditional?: boolean;
  /** SPEC-135 karaoke visual: 0–1 progress through the active line. */
  karaokeProgress?: number;
  onSeekTo: (timeSec: number) => void;
  onTokenClick: (token: LemmatizedToken, cue: SubtitleCue, sourceOffset?:number) => void;
  /** L1 translation text (empty string if not available/disabled) */
  translation: string;
  /** SPEC-135 EXT-13: translation for this line is still in flight — render a
   *  per-line skeleton instead of a blank gap. */
  translationLoading?: boolean;
  /** Whether translation is enabled (shows toggle state) */
  showTranslation: boolean;
  onExplainLine: (cue: SubtitleCue) => void;
  explainLoading: boolean;
  /** Changes on locale switch to force React.memo re-render */
  localeVersion?: number;
  /** Bumped when the shared dictionary cache is populated (batch lookup). */
  cacheVersion?: number;
  /** Enable drag-select → dictionary lookup (SPEC-033 web parity). */
  selectionDictionary?: boolean;
  /** Called with a text selection (selected text, source offset, source line). */
  onSelectionLookup?: (text: string, startOffset: number | null, sourceText: string, cue: SubtitleCue) => void;
}

const CueLine: React.FC<CueLineProps> = React.memo(
  ({ translationOwner,onRequireLogin,cue, index, isActive, tokenizeAhead, isPro, l2Code, l1Code, showPhonetics, phoneticsMode, quickGloss = false, hardWordsOnly = false, userLevel = 0, showDefinition = false, quizMode = false, byeonggi = false, useTraditional = false, karaokeProgress, onSeekTo, onTokenClick, translation, translationLoading = false, showTranslation, onExplainLine, explainLoading, localeVersion, cacheVersion, selectionDictionary, onSelectionLookup }) => {
    const [menuOpen, setMenuOpen] = useState(false);
    /** SPEC-135 EXT-15: on-demand line translation + speaking state. */
    const [manualTranslation, setManualTranslation] = useState<string | null>(null);
    const ownerRef=useRef(translationOwner);
    const ownerGeneration=useRef(0);
    const cueIdentity=JSON.stringify([translationOwner,cue.text,l1Code,l2Code]);
    const cueIdentityRef=useRef(cueIdentity);
    const manualController=useRef<AbortController|null>(null);
    if(cueIdentityRef.current!==cueIdentity){cueIdentityRef.current=cueIdentity;ownerRef.current=translationOwner;ownerGeneration.current++;manualController.current?.abort();manualController.current=null;}
    const resultOwner=useRef<string|null>(null);
    const resultIdentity=useRef<string|null>(null);
    const [translatingLine, setTranslatingLine] = useState(false);
    const [isSpeaking, setIsSpeaking] = useState(false);
    const menuRef = useRef<HTMLDivElement>(null);
    useEffect(() => { setManualTranslation(null);setTranslatingLine(false);return ()=>manualController.current?.abort(); }, [cueIdentity]);

    // Close menu on click outside
    useEffect(() => {
      if (!menuOpen) return;
      const handler = (e: MouseEvent) => {
        if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
          setMenuOpen(false);
        }
      };
      document.addEventListener('mousedown', handler);
      return () => document.removeEventListener('mousedown', handler);
    }, [menuOpen]);

    const handleClick = useCallback(() => {
      onSeekTo(cue.start);
    }, [cue.start, onSeekTo]);

    const handleCopy = useCallback((e: React.MouseEvent) => {
      e.stopPropagation();
      navigator.clipboard.writeText(cue.text).catch(() => {});
      setMenuOpen(false);
    }, [cue.text]);

    const handleSpeak = useCallback((e: React.MouseEvent) => {
      e.stopPropagation();
      setMenuOpen(false);
      // SPEC-135 EXT-15: the menu item toggles stop while this line is speaking.
      if (isSpeaking) {
        speechSynthesis.cancel();
        setIsSpeaking(false);
        return;
      }
      const utterance = new SpeechSynthesisUtterance(cue.text);
      speechSynthesis.cancel();
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);
      setIsSpeaking(true);
      loadSpeechSettings().then((speech) => {
        applySpeechToUtterance(utterance, l2Code, speech);
        speechSynthesis.speak(utterance);
      });
    }, [cue.text, l2Code, isSpeaking]);

    /** SPEC-135 EXT-15: translate just this line on demand (works with the
     *  Show-translation toggle off). */
    const handleTranslateLine = useCallback(async (e: React.MouseEvent) => {
      e.stopPropagation();
      setMenuOpen(false);
      if(!translationOwner){onRequireLogin?.();return;}
      if (manualTranslation || translatingLine) return;
      const requestGeneration=ownerGeneration.current;
      const controller=new AbortController();manualController.current=controller;
      setTranslatingLine(true);
      try {
        const values=await translateExtensionBatch(translationOwner,[cue.text],l1Code,l2Code,'text-action',controller.signal);
        const translated=values[0];
        if (!controller.signal.aborted&&ownerGeneration.current===requestGeneration&&ownerRef.current===translationOwner&&typeof translated === 'string' && translated) {resultOwner.current=translationOwner;resultIdentity.current=cueIdentity;setManualTranslation(translated);}
      } catch (err) {
        if(!controller.signal.aborted)logwarn('[TRANSCRIPT] on-demand line translation failed');
      } finally {
        if(manualController.current===controller)manualController.current=null;
        if(!controller.signal.aborted&&ownerGeneration.current===requestGeneration&&ownerRef.current===translationOwner)setTranslatingLine(false);
      }
    }, [cue.text, l1Code, l2Code, manualTranslation, translatingLine,translationOwner,onRequireLogin,cueIdentity]);

    const shownTranslation = translationOwner ? (resultOwner.current===translationOwner&&resultIdentity.current===cueIdentity?manualTranslation:null) ?? (showTranslation ? translation : '') : '';

    const minutes = Math.floor(cue.start / 60);
    const seconds = Math.floor(cue.start % 60);

    const handleTokenClickWithCue = useCallback((token: LemmatizedToken, sourceOffset?:number) => {
      onTokenClick(token, cue, sourceOffset);
    }, [cue, onTokenClick]);

    return (
      <div
        className={`lpv-cue ${isActive ? 'lpv-active' : ''}`}
        data-index={index}
        onClick={handleClick}
      >
        <div className="lpv-cue-body">
          <TokenizedLine
            text={cue.text}
            l2Code={l2Code}
            l1Code={l1Code}
            isActive={isActive}
            tokenizeAhead={tokenizeAhead}
            showPhonetics={showPhonetics}
            phoneticsMode={phoneticsMode}
            quickGloss={quickGloss}
            hardWordsOnly={hardWordsOnly}
            userLevel={userLevel}
            showDefinition={showDefinition}
            quizMode={quizMode}
            byeonggi={byeonggi}
            useTraditional={useTraditional}
            karaokeProgress={karaokeProgress}
            onClickLine={handleClick}
            onTokenClick={handleTokenClickWithCue}
            cacheVersion={cacheVersion}
            selectionDictionary={selectionDictionary}
            onSelectionLookup={(text, offset, source) => onSelectionLookup?.(text, offset, source, cue)}
          />
          {shownTranslation && (
            <div
              className="lpv-cue-translation"
              lang={l1Code}
              dir={isRTL(l1Code) ? 'rtl' : 'ltr'}
            >{shownTranslation}</div>
          )}
          {!shownTranslation && (translatingLine || (showTranslation && translationLoading)) && (
            <div className="lpv-cue-translation lpv-cue-translation-loading" aria-hidden="true">
              <span className="lpv-translation-skeleton" />
            </div>
          )}
        </div>
        <div className="lpv-cue-menu" ref={menuRef}>
          <button
            onClick={(e) => { e.stopPropagation(); setMenuOpen(!menuOpen); }}
            className={`lpv-cue-menu-btn ${menuOpen ? 'lpv-cue-menu-btn-open' : ''}`}
            title={t('actions')}
          >
            <Ellipsis size={14} />
          </button>
          {menuOpen && (
            <div className="lpv-cue-menu-dropdown">
              <button onClick={handleCopy} className="lpv-cue-menu-item">{t('copy')}</button>
              <button onClick={handleSpeak} className="lpv-cue-menu-item">{isSpeaking ? t('stop') : t('speak')}</button>
              <button
                onClick={handleTranslateLine}
                className="lpv-cue-menu-item"
                disabled={translatingLine || !!manualTranslation}
              >{t('translate')}</button>
              {/* Let DeepSeek Explain — ALWAYS shown. Non-Pro users get the
                  upgrade prompt from the line-explanation surface instead of a
                  hidden item (web parity, ADR-0034). */}
              {!explainLoading && (
                <button
                  onClick={(e) => { e.stopPropagation(); setMenuOpen(false); onExplainLine(cue); }}
                  className="lpv-cue-menu-item"
                >
                  {t('explain')}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  },
);
CueLine.displayName = 'CueLine';

// ── Empty State ────────────────────────────────────────────────────────────

const EmptyState: React.FC<{ loadingL2?: string }> = ({ loadingL2 }) => (
  <div className="lpv-empty">
    {loadingL2 ? (
      <span className="lpv-spinner" />
    ) : (
      t('startPlaying')
    )}
  </div>
);

// ── Transcript App ────────────────────────────────────────────────────────

/** Font size percentages for text scale levels 0–4. */
const TEXT_SCALE_SIZES = [87, 100, 112, 125, 150] as const;

/** SPEC-135 karaoke visual: lead so the first word lights up as the line starts
 *  (apps/web subtitle-display KARAOKE_LEAD_SECONDS). */
const KARAOKE_LEAD_SECONDS = 0.15;
/** Karaoke dim opacity for words that have not been spoken yet (web parity). */
const KARAOKE_DIM_OPACITY = 0.4;

/** Syllable/mora proxy used to distribute a line's karaoke progress across its
 *  words (apps/web lib/tokenized-text-helpers.ts). */
function karaokeWordWeight(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const cjk = trimmed.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu);
  if (cjk && cjk.length >= trimmed.length * 0.5) return cjk.length;
  const vowelGroups = trimmed.match(/[aeiouyà-öø-ÿаеёиоуыэюяіїєæœαεηιουωάέήίόύώϊϋΐΰ]+/giu);
  if (vowelGroups && vowelGroups.length > 0) return Math.max(1, vowelGroups.length);
  return Math.max(1, trimmed.length);
}

export const TranscriptAppInner: React.FC<TranscriptAppProps> = ({
  cues: sourceCues,
  activeCueIdx,
  translationActive=true,
  currentTime = 0,
  l2Code,
  l1Code,
  onSeekTo,
  loadingL2,
  localeVersion,
  videoTitle,
  pageUrl,
  onDictionaryOpen,
  onLineExplainOpen,
  onRequireLogin,
}) => {
  const listRef = useRef<HTMLDivElement>(null);
  const prevActiveRef = useRef(activeCueIdx);
  /** Latest active cue index, readable from the drift sampler without making it
   *  a dependency of the sampler effect. */
  const activeIdxRef = useRef(activeCueIdx);
  activeIdxRef.current = activeCueIdx;
  /** Last active index the transcript actually scrolled to (seek detection and
   *  "initial load" for the shared autoscroll decision). */
  const scrolledIdxRef = useRef(-1);
  /** Timestamp of the last auto-scroll execution. */
  const lastScrollAtRef = useRef(0);
  /** Timestamp until which a manual scroll suppresses auto-scroll. */
  const userScrollUntilRef = useRef(0);

  // SPEC-135 EXT-19: web shows translations by default (shared display default).
  const [showTranslation, setShowTranslation] = useState(true);
  const [translationPrefReadyL2,setTranslationPrefReadyL2]=useState<string|null>(null);
  const translationPrefChanged=useRef(false);
  const [showPhonetics, setShowPhonetics] = useState(true);
  /** SPEC-135 EXT-8: Settings tri-state. The legacy `showPhonetics` boolean is
   *  derived from it so older stored preferences keep working. */
  const [phoneticsMode, setPhoneticsMode] = useState<PhoneticsMode>('above');
  /** Show an inline first definition after saved words (apps/web quick gloss).
   *  Default on, matching web's tokenizedText.quickGloss. */
  const [showGlossSaved, setShowGlossSaved] = useState(true);
  /** Text scale index: 0 (smallest) to 4 (largest). Maps to 87%–150%. */
  const [textScale, setTextScale] = useState(2);
  /** SPEC-135 EXT-10: Settings → Display values that previously had no
   *  consumer on the transcript (typeface, text size, translation size,
   *  leading). Published as CSS custom properties on the cue list. */
  const [displaySettings, setDisplaySettings] = useState<{
    typeFace: 'default' | 'serif' | 'sans-serif';
    textSize: number;
    translationSize: number;
    leading: number;
  }>({ typeFace: 'default', textSize: 24, translationSize: 0.75, leading: 1.5 });
  const [smoothScroll, setSmoothScroll] = useState(DEFAULT_PLAYBACK.smoothScroll);
  /** SPEC-135 karaoke visual: dim unspoken words on the active line (web default on). */
  const [karaokeMode, setKaraokeMode] = useState(DEFAULT_PLAYBACK.karaokeMode);
  /** Phonetics scope: 'all' or 'hard' (Hard words only). Drives the per-word
   *  difficulty gate (apps/web token-span.tsx parity). */
  const [phoneticsScope, setPhoneticsScope] = useState<'all' | 'hard'>('all');
  /** SPEC-135 EXT-31: tokenized-text display controls, shared by every surface. */
  const [showDefinition, setShowDefinition] = useState(false);
  const [quizMode, setQuizMode] = useState(false);
  const [byeonggi, setByeonggi] = useState(true);
  const [useTraditional, setUseTraditional] = useState(false);
  /** Learner's proficiency level (1–7) for the current L2, from progressLevels.
   *  0 = not set → hard-words scope shows all words. */
  const [userLevel, setUserLevel] = useState(0);

  const { isPro: paid, confirmed, generation } = useSubscription();
  const isPro = confirmed && paid;
  // Platform tracks are local. Bound every consumer, including prefetch and seek.
  const cues = useMemo(() => isPro ? sourceCues : sourceCues.slice(0, FREE_TRANSCRIPT_LINES),
    [sourceCues, isPro]);
  // Auth state for the Pro banner's log-in prompt (SPEC-134): the side panel
  // renders this component inside SavedWordsProvider, whose check also
  // resolves the learner's signed-out state (the provider is also what CueLine
  // already reads saved words from).
  const { isLoggedIn, loading: wordsLoading } = useSavedWords();
  const { preFetch } = useBatchLemmatize();

  // Shared lazy window: tokenization, batch lookup, and translation all work
  // on the rolling window around the active cue (lazy-window.ts).
  const cacheVersion = useDictionaryCacheVersion();
  const { isInWindow } = useLazyCueWindow(activeCueIdx, cues.length);

  // Translation between a language and itself is meaningless (l1 === l2),
  // so it is disabled entirely and the toggle is hidden in that case.
  const canTranslate = baseCode(l1Code) !== baseCode(l2Code);
  const translationOwner=useTranslationOwner();
  const translationVisible=useTranslationVisibility();
  const effectiveShowTranslation = showTranslation && canTranslate && !!translationOwner && translationVisible && translationActive && translationPrefReadyL2===l2Code;

  // Load saved preferences
  useEffect(() => {
    translationPrefChanged.current=false;
    let prefsCancelled=false;
    try {
      chrome.storage.local.get(['showPhonetics', 'phoneticsMode', 'showTranslation', 'showGlossSaved', 'textScale', 'extensionPlaybackSettings', 'extensionDisplaySettings', 'textSizePx', 'translationSize', 'leading', 'typeFace', 'phoneticsScope', 'progressLevels', 'showDefinition', 'quizMode', 'byeonggi', 'useTraditional'], (result) => {
        log('[PAGE] loaded prefs:', JSON.stringify(result));
        if (result.showPhonetics !== undefined) setShowPhonetics(result.showPhonetics);
        if (result.phoneticsMode !== undefined) {
          const mode: PhoneticsMode = result.phoneticsMode === 'replace'
            ? 'replace'
            : result.phoneticsMode === 'off'
              ? 'off'
              : 'above';
          setPhoneticsMode(mode);
          setShowPhonetics(mode !== 'off');
        }
        // SPEC-135 EXT-10: apply the display settings the Settings modal writes
        // (extensionDisplaySettings first, flat legacy keys as a fallback).
        const display = result.extensionDisplaySettings as Record<string, unknown> | undefined;
        const readDisplay = (key: string, flatKey: string, fallback: number) => {
          const fromObject = display?.[key];
          const fromFlat = (result as Record<string, unknown>)[flatKey];
          if (typeof fromObject === 'number') return fromObject;
          if (typeof fromFlat === 'number') return fromFlat;
          return fallback;
        };
        setDisplaySettings({
          typeFace: display?.typeFace === 'serif'
            ? 'serif'
            : display?.typeFace === 'sans-serif'
              ? 'sans-serif'
              : ((result as Record<string, unknown>).typeFace === 'serif'
                ? 'serif'
                : (result as Record<string, unknown>).typeFace === 'sans-serif' ? 'sans-serif' : 'default'),
          textSize: readDisplay('textSize', 'textSizePx', 24),
          translationSize: readDisplay('translationSize', 'translationSize', 0.75),
          leading: readDisplay('leading', 'leading', 1.5),
        });
        // SPEC-135 EXT-31: interlinear definition / quiz / hanja / script.
        const displayObject = result.extensionDisplaySettings as Record<string, unknown> | undefined;
        setShowDefinition((result as Record<string, unknown>).showDefinition === true
          || displayObject?.showDefinition === true);
        setQuizMode((result as Record<string, unknown>).quizMode === true
          || displayObject?.quizMode === true);
        setByeonggi((result as Record<string, unknown>).byeonggi !== false
          && displayObject?.byeonggi !== false);
        setUseTraditional((result as Record<string, unknown>).useTraditional === true
          || displayObject?.useTraditional === true);
        if(!prefsCancelled){
          if(!translationPrefChanged.current&&result.showTranslation!==undefined)setShowTranslation(result.showTranslation);
          if(!chrome.runtime.lastError)setTranslationPrefReadyL2(l2Code);
        }
        if (result.showGlossSaved !== undefined) setShowGlossSaved(result.showGlossSaved !== false);
        if (result.textScale !== undefined) setTextScale(result.textScale);
        if (result.extensionPlaybackSettings?.smoothScroll !== undefined) setSmoothScroll(result.extensionPlaybackSettings.smoothScroll);
        if (result.extensionPlaybackSettings?.karaokeMode !== undefined) setKaraokeMode(result.extensionPlaybackSettings.karaokeMode !== false);
        if (result.phoneticsScope !== undefined) setPhoneticsScope(result.phoneticsScope === 'hard' ? 'hard' : 'all');
        const lv = (result as any).progressLevels?.[l2Code];
        if (typeof lv === 'number' && lv >= 1 && lv <= 7) setUserLevel(lv);
        // SPEC-135 EXT-20: no local level — use the learner's account level so
        // "Hard words only" matches web instead of treating every word as hard.
        if (!(typeof lv === 'number' && lv >= 1 && lv <= 7)) {
          void fetchProgressLevel(l2Code).then((level) => {
            if (!level) return;
            setUserLevel(level);
            try {
              chrome.storage.local.get('progressLevels').then(({ progressLevels }) => {
                chrome.storage.local.set({ progressLevels: { ...(progressLevels || {}), [l2Code]: level } });
              });
            } catch {}
          });
        }
        log(`[TRANSCRIPT] phonetics prefs loaded: l2=${l2Code} scope=${result.phoneticsScope === 'hard' ? 'hard' : (result.phoneticsScope === undefined ? '<default all>' : result.phoneticsScope)} userLevel=${(typeof lv === 'number' && lv >= 1 && lv <= 7) ? lv : '<unset>'}`);
      });
    } catch {}
    const onChange = (changes: { [key: string]: chrome.storage.StorageChange }, area: string) => {
      if (area !== 'local') return;
      if (changes.showPhonetics) setShowPhonetics(changes.showPhonetics.newValue !== false);
      if (changes.extensionDisplaySettings?.newValue) {
        // SPEC-135 EXT-10: live-update the transcript when Settings changes.
        const display = changes.extensionDisplaySettings.newValue as Record<string, unknown>;
        setDisplaySettings((prev) => ({
          typeFace: display.typeFace === 'serif' || display.typeFace === 'sans-serif'
            ? display.typeFace
            : 'default',
          textSize: typeof display.textSize === 'number' ? display.textSize : prev.textSize,
          translationSize: typeof display.translationSize === 'number' ? display.translationSize : prev.translationSize,
          leading: typeof display.leading === 'number' ? display.leading : prev.leading,
        }));
      }
      if (changes.showDefinition) setShowDefinition(changes.showDefinition.newValue === true);
      if (changes.quizMode) setQuizMode(changes.quizMode.newValue === true);
      if (changes.byeonggi) setByeonggi(changes.byeonggi.newValue !== false);
      if (changes.useTraditional) setUseTraditional(changes.useTraditional.newValue === true);
      if (changes.phoneticsMode) {
        const raw = changes.phoneticsMode.newValue;
        const mode: PhoneticsMode = raw === 'replace' ? 'replace' : raw === 'off' ? 'off' : 'above';
        setPhoneticsMode(mode);
        setShowPhonetics(mode !== 'off');
      }
      if(changes.showTranslation){translationPrefChanged.current=true;setShowTranslation(changes.showTranslation.newValue===true);setTranslationPrefReadyL2(l2Code);}
      if (changes.showGlossSaved) setShowGlossSaved(changes.showGlossSaved.newValue !== false);
      if (changes.textScale) setTextScale(Math.max(0, Math.min(4, Number(changes.textScale.newValue) || 0)));
      if (changes.extensionPlaybackSettings?.newValue?.smoothScroll !== undefined) setSmoothScroll(changes.extensionPlaybackSettings.newValue.smoothScroll);
      if (changes.extensionPlaybackSettings?.newValue?.karaokeMode !== undefined) setKaraokeMode(changes.extensionPlaybackSettings.newValue.karaokeMode !== false);
      if (changes.phoneticsScope) {
        const next = changes.phoneticsScope.newValue === 'hard' ? 'hard' : 'all';
        setPhoneticsScope(next);
        log(`[TRANSCRIPT] storage change: phoneticsScope -> ${next}`);
      }
      if (changes.progressLevels) {
        const lv = (changes.progressLevels.newValue as any)?.[l2Code];
        if (typeof lv === 'number' && lv >= 1 && lv <= 7) {
          setUserLevel(lv);
          log(`[TRANSCRIPT] storage change: userLevel(l2=${l2Code}) -> ${lv}`);
        }
      }
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => {prefsCancelled=true;chrome.storage.onChanged.removeListener(onChange);};
  }, [l2Code]);

  // Persist phonetics preference on change
  const handlePhoneticsToggle = useCallback((checked: boolean) => {
    setShowPhonetics(checked);
    try { chrome.storage.local.set({ showPhonetics: checked }); } catch {}
  }, []);

  // Persist translation preference on change
  const handleTranslationToggle = useCallback((checked: boolean) => {
    if(checked&&!translationOwner){onRequireLogin?.();return;}
    translationPrefChanged.current=true;setTranslationPrefReadyL2(l2Code);setShowTranslation(checked);
    try { chrome.storage.local.set({ showTranslation: checked }); } catch {}
  }, [translationOwner,onRequireLogin,l2Code]);

  // Persist text scale
  const adjustTextScale = useCallback((delta: number) => {
    setTextScale(prev => {
      const next = Math.max(0, Math.min(4, prev + delta));
      try { chrome.storage.local.set({ textScale: next }); } catch {}
      return next;
    });
  }, []);

  const { translated, loading: translating, progress, error: translationError, retry: retryTranslation } = useTranslateLines(
    cues,
    l1Code,
    l2Code,
    activeCueIdx,
    effectiveShowTranslation,
    generation,
    translationOwner,
  );

  const handleSeekTo = useCallback((timeSec: number) => {
    onDictionaryOpen?.(null);
    onLineExplainOpen?.(null);
    onSeekTo(timeSec);
  }, [onDictionaryOpen, onLineExplainOpen, onSeekTo]);

  const handleTokenClick = useCallback((token: LemmatizedToken, cue: SubtitleCue, sourceOffset?:number) => {
    log('Token clicked');
    // Tokenization (and its /dictionary/lookup-batch) ran in THIS context, so
    // the shared cache is warm here but empty in the modal iframe — carry the
    // entries across with the request (ARCH-019).
    const cache = collectLookupCache(token, l1Code, l2Code);
    log('[TRANSCRIPT] lookup payload cache: groups=', cache.cachedEntries.length, 'l1Entries=', cache.cachedL1Entries.length);
    // SPEC-135 EXT-14: the popup's context card, the saved-word context and the
    // AI prompt all use the sentence containing the tapped token, not the whole
    // cue (web: sentenceForToken). A cue can hold several sentences.
    const tokenContext = capturedSentence(cue.text,token.text,sourceOffset,baseCode(l2Code)).text;
    onDictionaryOpen?.({
      token,
      l1Code,
      l2Code,
      contextText: tokenContext,
      cueStartTime: cue.start,
      cueEndTime: cue.end,
      videoContext: true,
      videoTitle,
      pageUrl,
      cachedEntries: cache.cachedEntries,
      cachedL1Entries: cache.cachedL1Entries,
    });
    onLineExplainOpen?.(null);
  }, [l1Code, l2Code, onDictionaryOpen, pageUrl, videoTitle]);

  const handleExplainLine = useCallback((cue: SubtitleCue) => {
    // Always open the explain surface. For non-Pro users the line-explanation
    // dialog shows the upgrade prompt (web parity, ADR-0034) rather than
    // silently ignoring the tap.
    onDictionaryOpen?.(null);
    onLineExplainOpen?.({ cue, l1Code, l2Code });
  }, [l1Code, l2Code, onDictionaryOpen, onLineExplainOpen]);

  // Drag-select → dictionary lookup (SPEC-033). The selected text is the
  // lookup term (no lemma); the context is the sentence containing the
  // selection within the line, matching the token-click path.
  const handleSelectionLookup = useCallback((selectedText: string, startOffset: number | null, sourceText: string, cue: SubtitleCue) => {
    if (!selectedText.trim()) return;
    const contextText = capturedSentence(sourceText,selectedText,startOffset,baseCode(l2Code)).text;
    log('Selection lookup:', {selectionLength:selectedText.length,contextLength:contextText.length});
    const selectionToken = { text: selectedText, lemmas: [] as LemmatizedToken['lemmas'] };
    const cache = collectLookupCache(selectionToken, l1Code, l2Code);
    onDictionaryOpen?.({
      token: selectionToken,
      l1Code,
      l2Code,
      contextText,
      cueStartTime: cue.start,
      cueEndTime: cue.end,
      videoContext: true,
      videoTitle,
      pageUrl,
      cachedEntries: cache.cachedEntries,
      cachedL1Entries: cache.cachedL1Entries,
    });
    onLineExplainOpen?.(null);
  }, [l1Code, l2Code, onDictionaryOpen, pageUrl, videoTitle, onLineExplainOpen]);

  // ── Pre-fetch window: only fire when activeCueIdx enters a new "page" ──
  // Throttles pre-fetch to avoid a batch call on every timeupdate (~250ms).
  const prefetchWindowRef = useRef(-1);

  // Reset the pre-fetch window when cues change (e.g., video navigation)
  // so the first visible cue of the new video triggers a fresh batch.
  useEffect(() => {
    prefetchWindowRef.current = -1;
  }, [cues]);

  // A new track/video (cue content changed, not just a cloned array identity)
  // starts a fresh scroll session: the previous scroll target must not make the
  // first line of the new track look like a 900-line "seek".
  const cuesSignature = `${cues.length}\u0000${cues[0]?.text ?? ''}\u0000${cues[cues.length - 1]?.text ?? ''}`;
  useEffect(() => {
    scrolledIdxRef.current = -1;
    lastScrollAtRef.current = 0;
    userScrollUntilRef.current = 0;
  }, [cuesSignature]);

  // ── Active-line scroll guard (SPEC-026 parity) ────────────────────────────
  // Scrolling to the active line must be a *decision*, not unconditional
  // centering: a reflow between two cue changes (translation skeletons landing,
  // phonetics/ruby arriving, a font swap) can move the active line out of view
  // with no index change, and then nothing brings it back until the next
  // timestamp — the reported "current line out of view" symptom. This uses the
  // same rule as apps/web + apps/mobile (`decideAutoScroll` from
  // @langplayer/shared): scroll only when the line is near an edge or fully out
  // of view, throttled, and paused for a few seconds after the learner scrolls
  // the transcript by hand.
  const ensureActiveVisible = useCallback(() => {
    const list = listRef.current;
    const idx = activeIdxRef.current;
    if (!list || idx < 0) return;
    const el = list.querySelector(`[data-index="${idx}"]`) as HTMLElement | null;
    if (!el) return;

    const lr = list.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    const viewH = list.clientHeight;
    const top = er.top - lr.top;
    const bottom = er.bottom - lr.top;
    const isFullyOut = bottom <= 0 || top >= viewH;
    const edge = viewH * EDGE_MARGIN;
    const isNearEdge = top < edge || bottom > viewH - edge;

    const decision = decideAutoScroll({
      activeIndex: idx,
      prevScrolledIndex: scrolledIdxRef.current,
      isFullyOut,
      isNearEdge,
      lastAutoScrollTime: lastScrollAtRef.current,
      userScrolledUntil: userScrollUntilRef.current,
      smoothScrollEnabled: smoothScroll,
      isInitialLoad: scrolledIdxRef.current < 0,
      now: Date.now(),
    });

    if (!decision.shouldScroll) return;

    scrolledIdxRef.current = idx;
    lastScrollAtRef.current = Date.now();
    el.scrollIntoView({ behavior: decision.animated ? 'smooth' : 'auto', block: 'center' });
  }, [smoothScroll]);

  // `TranscriptAppInner` renders an empty state (no cue list, so no listRef)
  // until the first cues arrive, so both guards below must re-run when the list
  // appears — a `[]`-dependency effect would run once against a null ref and
  // never attach.
  const hasCues = cues.length > 0;

  // Manual scrolling suppresses auto-scroll for a moment, so reading ahead is
  // not yanked back by the next cue. Wheel/touch/key intent is used instead of
  // a `scroll` listener so the panel's own smooth scrolling is not mistaken for
  // the learner.
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const markIntent = () => {
      userScrollUntilRef.current = Date.now() + SCROLL.USER_COOLDOWN_MS;
    };
    list.addEventListener('wheel', markIntent, { passive: true });
    list.addEventListener('touchstart', markIntent, { passive: true });
    list.addEventListener('keydown', markIntent);
    return () => {
      list.removeEventListener('wheel', markIntent);
      list.removeEventListener('touchstart', markIntent);
      list.removeEventListener('keydown', markIntent);
    };
  }, [hasCues]);

  // Re-check on a short tick, so a reflow between two cue changes (translations
  // landing, ruby arriving) cannot leave the active line off-screen. 500 ms
  // keeps a correction imperceptible; the shared decision function's
  // throttle/cooldown stops it from fighting the learner.
  useEffect(() => {
    if (!listRef.current) return;
    const timer = window.setInterval(() => ensureActiveVisible(), 500);
    return () => window.clearInterval(timer);
  }, [ensureActiveVisible, hasCues]);

  useEffect(() => {
    const activeChanged = activeCueIdx !== prevActiveRef.current;
    prevActiveRef.current = activeCueIdx;

    const win = computeCueWindow(activeCueIdx, cues.length);

    // Before playback starts, tokenize the window so the panel isn't showing
    // raw text when the video begins.
    if (activeCueIdx < 0) {
      const texts = cues.slice(win.start, win.end + 1).map(c => c.text);
      if (texts.length > 0) preFetch(texts, l2Code);
      return;
    }

    if (!activeChanged) return;
    const el = listRef.current?.querySelector(
      `[data-index="${activeCueIdx}"]`,
    ) as HTMLElement | null;
    if (el) ensureActiveVisible();

    // Only pre-fetch when the active cue crosses into a new window boundary.
    // Window size = WINDOW_LOOKAHEAD_LINES / 2 so we re-fetch roughly when the
    // window has advanced by ~half its size (avoids a call every timeupdate).
    const windowSize = Math.max(1, Math.floor(WINDOW_LOOKAHEAD_LINES / 2));
    const windowIdx = Math.floor(activeCueIdx / windowSize);
    if (windowIdx === prefetchWindowRef.current) return;
    prefetchWindowRef.current = windowIdx;

    const texts: string[] = [];
    for (let i = win.start; i <= win.end; i++) {
      texts.push(cues[i].text);
    }
    if (texts.length > 0) {
      preFetch(texts, l2Code);
    }
  }, [activeCueIdx, cues, l2Code, preFetch, ensureActiveVisible]);

  // Defensive resolution of the "Hard words only" phonetics scope (a crash that
  // blanked the side panel was an undeclared state variable referenced here). If
  // resolution ever throws again, degrade to "show all" and log the exact error
  // so we can diagnose a resurface, not a blank panel.
  let hardWordsOnly = false;
  let effectiveUserLevel = 0;
  try {
    hardWordsOnly = phoneticsScope === 'hard';
    effectiveUserLevel = userLevel;
  } catch (err) {
    logerr('[TRANSCRIPT] phonetics scope resolution failed; degrading to show-all', err);
    hardWordsOnly = false;
    effectiveUserLevel = 0;
  }
  // Log the resolved scope on l2/scope/level change so we can tell a "hard-words
  // filter misconfigured (wrong level)" apart from "subtitle data never arrived".
  useEffect(() => {
    log(`[TRANSCRIPT] render scope: l2=${l2Code} hardWordsOnly=${hardWordsOnly} userLevel=${effectiveUserLevel} cues=${cues.length}`);
  }, [l2Code, hardWordsOnly, effectiveUserLevel, cues.length]);

  if (cues.length === 0) {
    return <EmptyState loadingL2={loadingL2} />;
  }

  const visibleCues = cues;

  // SPEC-135 EXT-10: publish the Settings → Display values as CSS custom
  // properties on the cue list (content.css consumes them). The legacy 0–4
  // text-scale variable stays for installs that have not written the new keys.
  // SPEC-080 Rule 9 / SPEC-135 EXT-36: with the default typeface, use a
  // per-script L2 stack so a CJK UI face cannot leak into Arabic/Hebrew/Thai/
  // Devanagari text. An explicit serif/sans-serif choice still wins.
  const SCRIPT_FONT_STACKS: Record<string, string> = {
    ar: '"Geeza Pro", "Noto Naskh Arabic", "Segoe UI", Tahoma, sans-serif',
    fa: '"Geeza Pro", "Noto Naskh Arabic", "Segoe UI", Tahoma, sans-serif',
    ur: '"Geeza Pro", "Noto Naskh Arabic", "Segoe UI", Tahoma, sans-serif',
    he: '"Arial Hebrew", "Noto Sans Hebrew", "Segoe UI", sans-serif',
    yi: '"Arial Hebrew", "Noto Sans Hebrew", "Segoe UI", sans-serif',
    th: '"Thonburi", "Leelawadee UI", "Noto Sans Thai", sans-serif',
    hi: '"Kohinoor Devanagari", "Nirmala UI", "Noto Sans Devanagari", sans-serif',
    mr: '"Kohinoor Devanagari", "Nirmala UI", "Noto Sans Devanagari", sans-serif',
    ne: '"Kohinoor Devanagari", "Nirmala UI", "Noto Sans Devanagari", sans-serif',
    bn: '"Bangla Sangam MN", "Nirmala UI", "Noto Sans Bengali", sans-serif',
    ta: '"Tamil Sangam MN", "Nirmala UI", "Noto Sans Tamil", sans-serif',
    te: '"Telugu Sangam MN", "Nirmala UI", "Noto Sans Telugu", sans-serif',
  };
  const scriptFontFamily = SCRIPT_FONT_STACKS[baseCode(l2Code)];
  const cueFontFamily = displaySettings.typeFace === 'serif'
    ? 'Georgia, "Times New Roman", serif'
    : displaySettings.typeFace === 'sans-serif'
      ? 'system-ui, -apple-system, "Segoe UI", sans-serif'
      : (scriptFontFamily ?? 'inherit');
  const cueLeading = displaySettings.leading + (phoneticsMode === 'above' ? 0.3 : 0);
  // SPEC-135 karaoke visual: progress through the active cue's duration, from
  // the playback clock the content script pushes (~200 ms).
  const activeCue = activeCueIdx >= 0 ? cues[activeCueIdx] : undefined;
  let activeKaraokeProgress: number | undefined;
  if (activeCue && karaokeMode) {
    const duration = activeCue.end && activeCue.end > activeCue.start
      ? activeCue.end - activeCue.start
      : (cues[activeCueIdx + 1] ? cues[activeCueIdx + 1]!.start - activeCue.start : 5);
    activeKaraokeProgress = duration > 0
      ? Math.min(1, Math.max(0, (currentTime - activeCue.start + KARAOKE_LEAD_SECONDS) / duration))
      : 0;
  }

  const cueListStyle = {
    '--lpv-font-scale': TEXT_SCALE_SIZES[textScale] / 100,
    '--lpv-text-px': `${displaySettings.textSize}px`,
    '--lpv-translation-px': `${(displaySettings.textSize * displaySettings.translationSize).toFixed(1)}px`,
    '--lpv-cue-leading': String(cueLeading),
    '--lpv-font-family': cueFontFamily,
  } as React.CSSProperties;

  return (
    <>
      {/* Scrollable cue list */}
      <div ref={listRef} className="lpv-cue-list" style={cueListStyle}>
        {/* The per-line translation skeleton (`translationLoading` below)
            reserves a row's height so a line does not jump when its translation
            lands — but it must only cover the lines the translation hook is
            actually working on. `translating` is global to the whole fetch, so
            an unscoped skeleton rendered a placeholder under *every*
            untranslated line (949 of them in a 41-minute episode), inflating
            the list by ~10,000 px for the duration of each chunk request and
            leaving the panel's scroll position ~100 lines away from the active
            line once the height collapsed back (the reported transcript jump).
            Scoped to the rolling window (SPEC-021 / SPEC-135 EXT-13 lookahead
            skeleton), any reflow is bounded to ±WINDOW_LOOKAHEAD_LINES lines. */}
        {visibleCues.map((cue, i) => (
          <CueLine
            key={`${generation}:${i}`}
            translationOwner={translationOwner}
            onRequireLogin={onRequireLogin}
            cue={cue}
            index={i}
            isActive={i === activeCueIdx}
            tokenizeAhead={isInWindow(i)}
            isPro={isPro}
            l2Code={l2Code}
            l1Code={l1Code}
            showPhonetics={showPhonetics}
            phoneticsMode={phoneticsMode}
            quickGloss={showGlossSaved}
            hardWordsOnly={hardWordsOnly}
            userLevel={effectiveUserLevel}
            showDefinition={showDefinition}
            quizMode={quizMode}
            byeonggi={byeonggi}
            useTraditional={useTraditional}
            karaokeProgress={i === activeCueIdx ? activeKaraokeProgress : undefined}
            onSeekTo={handleSeekTo}
            onTokenClick={handleTokenClick}
            translation={translated.get(i) || ''}
            translationLoading={translating && !translated.get(i) && isInWindow(i)}
            showTranslation={effectiveShowTranslation}
            onExplainLine={handleExplainLine}
            explainLoading={false}
            localeVersion={localeVersion}
            cacheVersion={cacheVersion}
            selectionDictionary
            onSelectionLookup={handleSelectionLookup}
          />
        ))}

        {/* ADR-0034 + SPEC-134: free users get 10 lines, then the unified Pro
            banner. Rendered INSIDE the scrollable cue list so it sits
            immediately below the last line (and scrolls with it) rather than
            being pinned to the bottom of the side panel above the control bar.
            When playback reaches the last free line, the CTA pulses. */}
        {confirmed && !isPro && sourceCues.length > FREE_TRANSCRIPT_LINES && (
          <ProBanner
            reason={t('freeSubtitleLimitReached')}
            l1Code={l1Code}
            l2Code={l2Code}
            isLoggedIn={isLoggedIn}
            authLoading={wordsLoading}
            onLogin={onRequireLogin}
            pulse={activeCueIdx >= FREE_TRANSCRIPT_LINES - 1}
          />
        )}
      </div>

      {/* SPEC-135 EXT-13: a failed translation chunk is visible and retryable
          instead of leaving silent holes in the transcript. */}
      {effectiveShowTranslation && translationError && (
        <div className="lpv-translation-error" role="alert">
          <span>{t('translationFailed')}</span>
          <button type="button" className="lpv-translation-retry" onClick={retryTranslation}>
            {t('retry')}
          </button>
        </div>
      )}

      {/* Bottom bar — phonetics | translation | text size | progress */}
      <div className="lpv-bottom-bar">
        <label className="lpv-translate-switch" title={t('showPhonetics') || 'Show Phonetics'}>
          <input
            type="checkbox"
            checked={showPhonetics}
            onChange={(e) => handlePhoneticsToggle(e.target.checked)}
          />
          <span className="lpv-switch-slider" />
          <span className="lpv-switch-label">あ</span>
        </label>
        {canTranslate && (
          <label className="lpv-translate-switch" title={t('showTranslation')}>
            <input
              type="checkbox"
              checked={showTranslation}
              onChange={(e) => handleTranslationToggle(e.target.checked)}
            />
            <span className="lpv-switch-slider" />
            <span className="lpv-switch-label">{t('translate')}</span>
          </label>
        )}
        <div className="lpv-stepper">
          <button
            className="lpv-stepper-btn"
            onClick={() => adjustTextScale(-1)}
            disabled={textScale <= 0}
            title={t('zoomOut')}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M5 12h14"/></svg>
          </button>
          <span className="lpv-stepper-value">A</span>
          <button
            className="lpv-stepper-btn"
            onClick={() => adjustTextScale(1)}
            disabled={textScale >= 4}
            title={t('zoomIn')}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>
          </button>
        </div>
        {translating && (
          <span className="lpv-control-status">
            {t('translating')}{' '}
            <span className="lpv-progress-badge">{progress}/{cues.length}</span>
          </span>
        )}
      </div>
    </>
  );
};

// ── Page Panel (text mode) ────────────────────────────────────────────────

interface PagePanelProps {
  l1Code: string;
  l2Code: string;
  pageUrl: string;
  onFollowLink?: (href: string) => void;
  /** Latest token lookup pushed from the page content script. */
  lookup?: PageLookupDetail | null;
}

interface PageLookupDetail {
  token: LemmatizedToken;
  /** Full source block text (for the translation panel sentence alignment). */
  blockText: string;
  /** Immediate sentence containing the token — the saved/displayed context. */
  contextText?: string;
  blockId?: string | null;
  href?: string | null;
}

export type { PageLookupDetail };

/** Side panel content for page mode: translated block + dictionary card.
 *  Shares the video mode's bottom bar, SavedWordsProvider, and DictionaryCard. */
export const PagePanel: React.FC<PagePanelProps> = ({ l1Code, l2Code, pageUrl, onFollowLink, lookup }) => {
  const [selectedToken, setSelectedToken] = useState<LemmatizedToken | null>(null);
  const [blockText, setBlockText] = useState('');
  const [blockId, setBlockId] = useState<string | null>(null);
  const [href, setHref] = useState<string | null>(null);
  const [translation, setTranslation] = useState('');
  const [translationLoading, setTranslationLoading] = useState(false);
  const translatedBlockIdRef = useRef<string | null>(null);
  const [showTranslation, setShowTranslation] = useState(false);
  const [showPhonetics, setShowPhonetics] = useState(true);
  /** Phonetics scope: 'all' or 'hard' (Hard words only). Drives the
   *  per-word difficulty gate in TokenSpan (apps/web token-span.tsx parity). */
  const [phoneticsScope, setPhoneticsScope] = useState<'all' | 'hard'>('all');
  /** Learner's proficiency level (1–7) for the current L2, from progressLevels.
   *  0 = not set → hard-words scope shows all words. */
  const [userLevel, setUserLevel] = useState(0);
  const [textScale, setTextScale] = useState(2);
  const { isPro } = useSubscription();

  // Translation between a language and itself (l1 === l2) is disabled.
  const canTranslate = baseCode(l1Code) !== baseCode(l2Code);
  const translationOwner=useTranslationOwner();
  const translationVisible=useTranslationVisibility();
  const effectiveShowTranslation = showTranslation && canTranslate && !!translationOwner && translationVisible;

  useEffect(() => {
    try {
      chrome.storage.local.get(['showPhonetics', 'showTranslation', 'textScale'], (result) => {
        if (result.showPhonetics !== undefined) setShowPhonetics(result.showPhonetics);
        if (result.showTranslation !== undefined) setShowTranslation(result.showTranslation);
        if (result.textScale !== undefined) setTextScale(result.textScale);
      });
    } catch {}
  }, []);

  useEffect(() => {
    if (!lookup?.token) return;
    log('[PAGE] lookup received');
    const newBlockId = lookup.blockId || null;
    setSelectedToken(lookup.token);
    // Prefer the immediate sentence (page reader restricts dict context to the
    // sentence, apps/web parity); fall back to the full block for video lookups
    // that don't carry a separate sentence.
    setBlockText((lookup.contextText || lookup.blockText) || '');
    setBlockId(newBlockId);
    setHref(lookup.href || null);
    if (translatedBlockIdRef.current !== newBlockId) {
      setTranslation('');
    }
  }, [lookup]);

  useEffect(() => {
    if (!selectedToken || !effectiveShowTranslation || !blockText) {
      log(`[PAGE] translate skipped: token=${!!selectedToken}, showTranslation=${showTranslation}, canTranslate=${canTranslate}, blockText=${blockText.length} chars`);
      translatedBlockIdRef.current = null;
      setTranslation('');
      return;
    }
    const blockKey = JSON.stringify([translationOwner,blockId || blockText]);
    if (blockKey === translatedBlockIdRef.current) {
      log('[PAGE] translate skipped: same paragraph already translated');
      return;
    }
    log(`[PAGE] translate block: ${blockText.length} chars, l1=${l1Code}, l2=${l2Code}`);
    translatedBlockIdRef.current = blockKey;
    const controller = new AbortController();
    setTranslationLoading(true);
    translateExtensionBatch(translationOwner,[blockText],l1Code,l2Code,'reader',controller.signal)
      .then(values=>{
        const translated=values[0]||'';
        if(!controller.signal.aborted)setTranslation(translated);
      })
      .catch((err: Error) => {
        if (!controller.signal.aborted && err.name !== 'AbortError') {
          logwarn('[PAGE] translate failed:', err);
          translatedBlockIdRef.current = null;
          setTranslation('');
        }
      })
      .finally(() => {if(!controller.signal.aborted)setTranslationLoading(false);});
    return () => controller.abort();
  }, [selectedToken, effectiveShowTranslation, blockText, blockId, l1Code, l2Code, canTranslate,translationOwner]);

  const handlePhoneticsToggle = (checked: boolean) => {
    setShowPhonetics(checked);
    try { chrome.storage.local.set({ showPhonetics: checked }); } catch {}
  };

  const handleTranslationToggle = (checked: boolean) => {
    log('[PAGE] translation toggle:', checked);
    setShowTranslation(checked);
    try { chrome.storage.local.set({ showTranslation: checked }); } catch {}
  };

  const adjustTextScale = (delta: number) => {
    setTextScale(prev => {
      const next = Math.max(0, Math.min(4, prev + delta));
      try { chrome.storage.local.set({ textScale: next }); } catch {}
      return next;
    });
  };

  return (
    <>
      <div className="lpv-page-panel-scroll" style={{ '--lpv-font-scale': TEXT_SCALE_SIZES[textScale] / 100 } as React.CSSProperties}>
        {!selectedToken && (
          <div className="lpv-page-empty">{t('clickPageWord')}</div>
        )}
        {translationLoading && (
          <div className="lpv-page-translation lpv-page-translation-loading">
            <span className="lpv-spinner" /> {t('translating')}
          </div>
        )}
        {effectiveShowTranslation && translatedBlockIdRef.current===JSON.stringify([translationOwner,blockId || blockText]) && translation && !translationLoading && (
          <div className="lpv-page-translation">{translation}</div>
        )}
        {href && selectedToken && (
          <button
            className="lpv-page-follow-link"
            onClick={() => onFollowLink?.(href)}
          >
            {t('followLink')} →
          </button>
        )}
      </div>

      {/* Bottom bar — same controls as video mode */}
      <div className="lpv-bottom-bar">
        <label className="lpv-translate-switch" title={t('showPhonetics') || 'Show Phonetics'}>
          <input
            type="checkbox"
            checked={showPhonetics}
            onChange={(e) => handlePhoneticsToggle(e.target.checked)}
          />
          <span className="lpv-switch-slider" />
          <span className="lpv-switch-label">あ</span>
        </label>
        {canTranslate && (
          <label className="lpv-translate-switch" title={t('showTranslation')}>
            <input
              type="checkbox"
              checked={showTranslation}
              onChange={(e) => handleTranslationToggle(e.target.checked)}
            />
            <span className="lpv-switch-slider" />
            <span className="lpv-switch-label">{t('translate')}</span>
          </label>
        )}
        <div className="lpv-stepper">
          <button
            className="lpv-stepper-btn"
            onClick={() => adjustTextScale(-1)}
            disabled={textScale <= 0}
            title={t('zoomOut')}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M5 12h14"/></svg>
          </button>
          <span className="lpv-stepper-value">A</span>
          <button
            className="lpv-stepper-btn"
            onClick={() => adjustTextScale(1)}
            disabled={textScale >= 4}
            title={t('zoomIn')}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>
          </button>
        </div>
      </div>
    </>
  );
};

// ── Mounting ──────────────────────────────────────────────────────────────
// The transcript and page panels now render inside the extension's native
// side panel (src/sidepanel.jsx, chrome.sidePanel API). Content scripts no
// longer mount React into the page — they push state to the side panel via
// chrome.runtime messages. TranscriptAppInner and PagePanel are exported
// here for the side panel host to render.
