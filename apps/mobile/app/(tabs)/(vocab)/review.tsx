import { useStudySurface } from '@/lib/study-time';
import {useTranslationDemandActive} from '@/hooks/use-translation-demand-active';
import { DemandScrollView } from '@/components/TranslationDemandViewport';
import { useLayoutEffect } from 'react';
import { useTranslationAccess } from '@/hooks/use-translation-access';
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { View, Text, ScrollView, ActivityIndicator, Alert, Platform, Keyboard as RNKeyboard, useWindowDimensions, Linking } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { Pressable } from '@/components/ui/pressable';
import { Button, buttonTextClass } from '@/components/ui/button';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  KeyboardController,
  KeyboardEvents,
  useReanimatedKeyboardAnimation,
} from 'react-native-keyboard-controller';
import { useRouter, useIsFocused } from 'expo-router';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useSubscription } from '@/contexts/SubscriptionContext';
import { useSavedWords } from '@/hooks/use-saved-words';
import { useSrs } from '@/contexts/SrsContext';
import {
  fsrs,
  baseCode,
  formatNextDueLabel,
  formatLastReviewedElapsed,
  getNextReviewInterval,
  dayKey,
  msUntilNextDay,
  deviceTimezone,
  newRatingId,
  effectiveDailyNewLimit,
  getTestKinds,
  pronunciationReadingOf,
  surfaceFormOf,
  findReviewEntry,
  markReviewTranslationText,
  findSavedLlmPopupQuery,
  lemmaFormOf,
  pronunciationTargetOf,
  scoreTestAnswer,
  captureReviewAnswerSnapshot,
  matchingReviewAnswer,
  type ReviewAnswerPresentation,
  type ReviewAnswerSnapshot,
  scoreTestResult,
  scoreSpellResult,
  SPELL_TEST_TOTAL_MS,
  SPELL_TEST_FAST_MS,
  spellHintInfo,
  spellBlankText,
  spellSurfaceInContext,
  formatDefinitionList,
  scrabbleAnswerText,
  scrabbleFallsBackToSpell,
  scrabbleNeedsEntryFetch,
  supportsScrabbleKeyboard,
  scriptVariants,
  bestScriptSimilarity,
  resolveReviewMode,
  nextReviewPrefetchKind,
  displaySrsQuestionPrompt,
  type SrsTestQuestion,
  type SrsTestDiagnostic,
  type SrsTestPriority,
  type TestQuestionKind,
  type ReviewMode,
  formatSrsTestDiagnostic,
} from '@langplayer/utils';
import { getSrsTestManager } from '@/lib/srs-test-manager';
import { createSrsTestFallback, resolveSavedWordEntry } from '@/lib/srs-test-fallback';
import { useEntryCache, useEntryByIdCache } from '@langplayer/utils/src/use-entry-cache';
import type { SrsFields } from '@langplayer/utils';
import { useT } from '@/hooks/use-t';
import { useNewCardLevels } from '@/hooks/use-new-card-levels';
import { useResponsive } from '@/hooks/use-responsive';
import { ICON_MUTED, ICON_PRIMARY, ICON_SUCCESS } from '@/lib/theme-colors';
import { toTraditional, toSimplified } from '@/lib/chinese-script';
import Toast from 'react-native-toast-message';
import * as Clipboard from 'expo-clipboard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Bookmark, LayoutDashboard, CheckCircle2, BookOpen, RefreshCw, Brain, ListChecks, Keyboard, ChevronDown, Shuffle, Blocks, Copy, Check } from 'lucide-react-native';
import { MenuView } from '@/components/ui/menu-view';
import { SavedWordSource } from '@/components/dictionary/SavedWordSource';
import { FootnoteRuns, FootnoteText } from '@/components/FootnoteText';
import { DictionaryEntryTabs } from '@/components/dictionary/DictionaryEntryTabs';
import { SavedWordBookmark } from '@/components/dictionary/SavedWordBookmark';
import { TokenizedText } from '@/components/TokenizedText';
import { TextActionMenu } from '@/components/TextActionMenu';
import { SpellCharInput } from '@/components/review/SpellCharInput';
import { ScrabbleCharInput } from '@/components/review/ScrabbleCharInput';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { lemmatizeText } from '@/lib/tokenizer';
import {
  enqueueLookupWords,
  getCachedEntries,
  getCachedEntryById,
  getL1CachedEntry,
  setL1CachedEntry,
  setCachedEntryById,
} from '@/lib/dictionary-cache';
import { getOfflineEntryById } from '@/lib/dictionary-db';
import { useOfflineDictionaryAvailable } from '@/hooks/use-offline-dictionary';
import { lookupL1Text } from '@/lib/l1-lookup';
import {
  decomposeWordId,
  isSameEntryId,
  createSavedEntrySnapshot,
  resolveSavedEntrySnapshot,
  type DictionaryEntry,
  type LemmatizedToken,
  type SavedWordContext,
  PLATFORM_LINKS,
  resolveSavedWordSource,
} from '@langplayer/shared';
import { PageContainer } from '@/components/layout/PageContainer';
import { PYTHON_API_URL } from '@/lib/api-url';
import { srsLogger } from '@/lib/logger';
import { renderTaggedText } from '@/lib/tagged-text';
import type { SavedWordMeta } from '@/contexts/SavedWordsContext';

const { log, logwarn } = srsLogger;

type Rating = 'again' | 'hard' | 'good' | 'easy';

type TestAnswer = { answer: string; correct: boolean; score: 1 | 2 | 3 | 4 };

/** The context sentence the spell/scrabble answer is blanked from — the latest
 *  instance's context (the record context is typed loosely on mobile, so mirror
 *  the render's resolution: latest instance context, else the card context). */
function reviewContextText(word: { context?: Record<string, unknown> } | undefined): string {
  const rawInstances = (word as any).instances as Array<{ context?: Record<string, unknown> }> | undefined;
  const lastContext = rawInstances && rawInstances.length
    ? rawInstances[rawInstances.length - 1]?.context
    : word?.context;
  return (lastContext?.text as string | undefined) ?? '';
}

/**
 * Per-question state of the test-mode flow. Each test (definition, and
 * pronunciation for deep-orthography L2s) is generated independently through
 * the shared SrsTestManager, so one failing test never blocks the loading of
 * the other, and each carries its own status.
 */
type TestSlot = {
  kind: TestQuestionKind;
  status: 'idle' | 'loading' | 'retrying' | 'ready' | 'error' | 'skipped';
  question?: SrsTestQuestion;
  diagnostic?: SrsTestDiagnostic;
};

/**
 * Tiny "Diagnostic" link shown next to a test error. It reveals, in plain
 * text, the test kind, the word, the prompt that was sent to the LLM, the raw
 * LLM response, and the error — deliberately hidden behind a link so the normal
 * error UI stays generic. The expanded block renders as its own full-width row
 * BELOW the buttons (never squeezed beside them), and carries a Copy action so a
 * failure can be pasted into a bug report without transcribing the log.
 */
function DiagnosticButton({ diagnostic }: { diagnostic?: SrsTestDiagnostic }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);
  if (!diagnostic) return null;
  const diagnosticText = formatSrsTestDiagnostic(diagnostic);
  const handleCopy = async () => {
    try {
      await Clipboard.setStringAsync(diagnosticText);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1500);
      log('diagnostic copied', { kind: diagnostic.kind });
    } catch (error) {
      log('diagnostic copy failed', { error: String(error) });
    }
  };
  return (
    <View className="w-full">
      <View className="flex-row items-center gap-3">
        <Pressable
          onPress={() => setOpen((prev) => !prev)}
          accessibilityRole="button"
          accessibilityLabel={t('review.diagnostic')}
          className="py-1"
        >
          <Text className="text-[10px] font-medium text-muted-foreground underline">
            {t('review.diagnostic')}
          </Text>
        </Pressable>
        {open && (
          <Pressable
            onPress={() => void handleCopy()}
            accessibilityRole="button"
            accessibilityLabel={copied ? t('label.copied') : t('action.copy')}
            className="flex-row items-center gap-1 py-1"
          >
            {copied ? <Check size={10} color={ICON_PRIMARY} /> : <Copy size={10} color={ICON_MUTED} />}
            <Text className="text-[10px] font-medium text-muted-foreground underline">
              {copied ? t('label.copied') : t('action.copy')}
            </Text>
          </Pressable>
        )}
      </View>
      {open && (
        <Text selectable className="mt-1 w-full rounded bg-muted p-2 text-[10px] leading-relaxed text-muted-foreground">
          {diagnosticText}
        </Text>
      )}
    </View>
  );
}

const RATING_ICON_COLORS: Record<Rating, string> = {
  again: '#dc2626',
  hard: '#f97316',
  good: '#16a34a',
  easy: '#2563eb',
};

type AnswerPresentation = ReviewAnswerPresentation<TestSlot, TestAnswer>;
type AnswerSnapshot = ReviewAnswerSnapshot<AnswerPresentation>;

/** State saved before a rating, so the user can undo it. */
interface UndoState {
  presentation: AnswerSnapshot;
  wordId: string;
  head: string;
  prevSrs: SrsFields;
  wasLastCard: boolean;
  /** Client id of the rating being undone, so the backend voids its record. */
  ratingId?: string;
}

function useRatingLabels() {
  const t = useT();
  return [
    { key: 'again' as const, label: t('review.again'), hint: t('review.again_hint') },
    { key: 'hard' as const, label: t('review.hard'), hint: t('review.hard_hint') },
    { key: 'good' as const, label: t('review.good'), hint: t('review.good_hint') },
    { key: 'easy' as const, label: t('review.easy'), hint: t('review.easy_hint') },
  ];
}

/**
 * Render an on-the-fly context translation (web parity, SPEC-066).
 * The /translate endpoint preserves the caller's exact target's
 * `**bold**` markers; split on them so the term shows in primary color inside
 * the sentence instead of being prepended manually.
 */
function ReviewTranslationMarkdown({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <Text className="text-xs leading-relaxed text-muted-foreground">
      {parts.map((part, i) =>
        part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
          <Text key={i} className="font-semibold text-highlight-foreground">
            <FootnoteRuns text={part.slice(2, -2)} />
          </Text>
        ) : (
          <FootnoteRuns key={i} text={part} />
        ),
      )}
    </Text>
  );
}

/** Human-friendly label for a saved word (surface form > headword > id). */
function wordLabel(word: { id: string; head?: string; forms?: string[] }): string {
  return word.forms?.[0] || word.head || word.id;
}

/** First real dictionary-lookup form for a saved word (skips legacy "?"). */
function firstLookupForm(word: {
  id: string;
  head?: string;
  forms?: string[];
  context?: { form?: string };
  instances?: Array<{ form?: string }>;
}): string {
  const candidates = [
    ...(word.forms ?? []),
    word.head,
    word.context?.form,
    ...(word.instances ?? []).map((i) => i.form),
  ];
  return candidates.find((f) => typeof f === 'string' && !!f && f !== '?') ?? word.id;
}

/**
 * Script-folded variants of a spell answer, for script-tolerant matching
 * (SPEC-066 spell mode). Japanese folds hiragana ⇄ katakana in the shared
 * utils; Chinese simplified/traditional is folded here via the same lazy
 * OpenCC the render layer uses (ADR-0019), so the matcher agrees with what the
 * learner sees in the context sentence.
 */
async function buildSpellVariants(text: string, l2Code: string): Promise<string[]> {
  const base = baseCode(l2Code);
  if (base === 'ja') return scriptVariants(text, l2Code);
  if (base === 'zh' || base === 'yue') {
    const [trad, simp] = await Promise.all([toTraditional(text), toSimplified(text)]);
    return [...new Set([text, trad, simp])];
  }
  return [text];
}

export default function ReviewScreen() {
  const { l1Lang, l2Lang } = useLanguage();
  const { user } = useAuth();
  const { ownerId, fetcher } = useTranslationAccess('review');
  const translationFocused=useTranslationDemandActive();
  const t = useT();
  const router = useRouter();
  const { isSm } = useResponsive();
  const { isPro } = useSubscription();

  // The card's scroll view, declared as a native gesture handler so the scrabble
  // tiles can block it while a block is being dragged (see the card's ScrollView
  // comment). `cardScrollPinned` is the belt-and-braces half: scrolling is
  // disabled outright for the duration of a block gesture.
  const cardScrollGesture = useMemo(() => Gesture.Native(), []);
  const [cardScrollPinned, setCardScrollPinned] = useState(false);

  /**
   * The pinned answer row's container, measured against the keyboard to prove
   * the row clears it (ADR-0047 diagnostic).
   */
  const spellFooterRef = useRef<View>(null);
  const { height: windowHeight } = useWindowDimensions();

  /**
   * Keyboard height as an animated value, used as an explicit bottom spacer
   * below the answer row (`keyboardSpacerStyle`).
   *
   * This replaces KeyboardAvoidingView deliberately. That component computes
   * its bottom padding as `frame.y + frame.height - keyboardTop`, where the
   * frame arrives parent-relative unless its native `viewPositionInWindow`
   * lookup succeeds — and when that lookup fails the library swallows the
   * failure and falls back to the relative frame, so the padding came out short
   * by exactly the app's chrome (status bar + header): the top of the answer
   * row cleared the keyboard while the Submit button and the hint below it
   * stayed behind it. A spacer equal to the keyboard height needs no frame
   * arithmetic at all, so no header/offset guess can be wrong. `Math.abs` is
   * used because the animated height is signed by convention (negative while
   * open), and the absolute value is the height in both directions.
   */
  const { height: keyboardHeight } = useReanimatedKeyboardAnimation();
  const keyboardSpacerStyle = useAnimatedStyle(() => ({ height: Math.abs(keyboardHeight.value) }));

  const { savedWords, loaded: wordsLoaded, cloudHydrated: savedWordsCloudHydrated, getPendingPutWordIds, rememberEntrySnapshot, removeWord } = useSavedWords();
  const {
    store,
    loaded: srsLoaded,
    cloudHydrated: srsCloudHydrated,
    capReached: srsCapReached,
    resetCapReached,
    updateCard,
    removeCard,
    pruneOrphans,
    reconcileOrphans,
  } = useSrs();
  const { loaded: settingsLoaded, cloudHydrated: settingsCloudHydrated, review, offlineMode } = useSettingsContext();
  const dailyNewLimit = review.dailyNewLimit;
  // Free users may not introduce more than the free daily allowance of new
  // cards (ADR-0034 D4, revised 2026-09-16). Reviewing cards already in the
  // deck is never limited, so this only bounds the blue deck.
  const newCardLimit = effectiveDailyNewLimit(dailyNewLimit, isPro);
  const dayStartHour = review.dayStartHour;
  const srsCardMeta = useMemo(
    () => ({ timezone: deviceTimezone(), dayStartHour }),
    [dayStartHour],
  );
  const insets = useSafeAreaInsets();

  const RATING_LABELS = useRatingLabels();

  const l2Code = l2Lang.code;
  /** SPEC-133 B4 — where this deck lives on the web. L1/L2 are encoded so a
   *  hyphenated code (`zh-Hans`, `zh-Hant`) survives as one path segment. */
  const webReviewUrl = `${PLATFORM_LINKS.web}/${encodeURIComponent(l1Lang.code)}/${encodeURIComponent(l2Code)}/review`;
  const dictAvailable = useOfflineDictionaryAvailable(l2Code);
  const l2SavedWords = useMemo(() => savedWords[l2Code] ?? [], [savedWords, l2Code]);
  const savedIdsRef = useRef(new Set<string>());
  savedIdsRef.current = new Set(l2SavedWords.map((word) => word.id));

  // ── Dictionary levels for today's new-card candidates ──
  // The blue deck is selected and served most-frequent-first (SPEC-066
  // "Level-first new-card ordering"). Levels come from the saved word's
  // canonicalEntry, the shared cache, the offline dictionary and finally one
  // bounded batch lookup; `ready` gates the auto-init loop below so today's
  // budget is never spent on the wrong words.
  const { levels: wordLevels, ready: levelsReady } = useNewCardLevels(
    l2Code,
    l2SavedWords,
    store.cards[l2Code],
    { offlineDictionaryAvailable: dictAvailable },
  );

  const [currentIndex, setCurrentIndex] = useState(0);
  const [reviewMode, setReviewMode] = useState<ReviewMode>('mixed');
  /** Generation session id — bumped whenever the current test is invalidated
   *  (mode switch, card change, rating, remove), so stale async results from
   *  the shared manager never land on the wrong card. */
  const testRequestVersionRef = useRef(0);
  const testIntentRef=useRef<{key:string;version:number}|null>(null);
  /** Wall-clock start of the current test (for the 10s/test slow + 5s/test fast
   *  time adjustments in scoreTestResult). Set when a test begins, NOT reset per
   *  question. */
  const testSessionStartRef = useRef(0);
  /** Which test question kind is currently being regenerated (spinner state). */
  const [regeneratingKind, setRegeneratingKind] = useState<TestQuestionKind | null>(null);
  const changeReviewMode = useCallback((mode: ReviewMode) => {
    testRequestVersionRef.current += 1;
    setReviewMode(mode);
    AsyncStorage.setItem('lp:srs-review-mode', mode).catch(() => {});
    setTestSlots([]);
    setTestAnswers([]);
    setTestStartedAt(null);
    testSessionStartRef.current = 0;
    setShowTabs(false);
    setRegeneratingKind(null);
    setSpellText('');
    setSpellArrange(0);
    setSpellSubmitted(false);
    setSpellResult(null);
  }, []);

  useEffect(() => {
    AsyncStorage.getItem('lp:srs-review-mode').then((mode) => {
      // Migrate the pre-rename 'test' value to 'choose'.
      if (mode === 'test' || mode === 'choose') setReviewMode('choose');
      else if (mode === 'scrabble') setReviewMode('scrabble');
      else if (mode === 'spell') setReviewMode('spell');
      else if (mode === 'recall') setReviewMode('recall');
      else setReviewMode('mixed'); // unset (or 'mixed') → default to mixed mode
    }).catch(() => {});
  }, []);
  const [testSlots, setTestSlots] = useState<TestSlot[]>([]);
  const [testAnswers, setTestAnswers] = useState<TestAnswer[]>([]);
  const [testQuestionIndex, setTestQuestionIndex] = useState(0);
  const [testStartedAt, setTestStartedAt] = useState<number | null>(null);
  const [testAnswered, setTestAnswered] = useState(false);
  const [testSelectedAnswer, setTestSelectedAnswer] = useState<string | null>(null);
  const [testAnswerCorrect, setTestAnswerCorrect] = useState<boolean | null>(null);
  const [testScores, setTestScores] = useState<number[]>([]);
  /** Spell-mode text input value (the learner's typed answer). */
  const [spellText, setSpellText] = useState('');
  /** Scrabble-mode key — bumped on each Start Test so the block pool reshuffles. */
  const [spellArrange, setSpellArrange] = useState(0);
  /** True once the spell-mode answer has been submitted (input hidden). */
  const [spellSubmitted, setSpellSubmitted] = useState(false);
  /** The graded result of a spell submission (shown as feedback below). */
  const [spellResult, setSpellResult] = useState<{ correct: boolean; answer: string; submitted: string } | null>(null);
  /** "Now" tick for the progress-bar countdown while a test session runs. */
  const [testNow, setTestNow] = useState(0);
  const [suggestedRating, setSuggestedRating] = useState<Rating | null>(null);
  const [rated, setRated] = useState(false);
  const [justCompleted, setJustCompleted] = useState(false);
  const [initializing, setInitializing] = useState(false);
  /** Auto-translated context text (fetched on-demand when no saved translation exists). */
  const [contextTranslation, setContextTranslation] = useState<string | null>(null);
  useLayoutEffect(() => { setContextTranslation(null); }, [ownerId]);
  const [showTabs, setShowTabs] = useState(false);
  /** L1-translated dictionary entry, fetched on reveal for non-English L1. */
  const [resolvedL1Entry, setL1Entry] = useState<DictionaryEntry | null>(null);
  /** Exact saved entry resolved through a text lookup. */
  const [resolvedFallbackEntry, setFallbackEntry] = useState<DictionaryEntry | null>(null);
  const [recoveredEntryId, setRecoveredEntryId] = useState<string | null>(null);
  /** Tokenized current-card context, used to resolve the true blanked surface
   *  when the record carries only lemma forms (SPEC-066). */
  const [currentTokensForCard, setCurrentTokensForCard] = useState<Array<{ text: string; lemmas?: Array<{ lemma?: string }> }> | null>(null);
  /** Cards whose offline entry lookup already finished (even with a miss). */
  const [offlineEntryLookupDone, setOfflineEntryLookupDone] = useState<Record<string, boolean>>({});
  /** Current local day (YYYY-MM-DD); rolls over at the configured hour. */
  const [day, setDay] = useState(() => dayKey(Date.now(), dayStartHour));

  useEffect(() => {
    const timer = setTimeout(() => {
      setDay(dayKey(Date.now(), dayStartHour));
    }, msUntilNextDay(Date.now(), dayStartHour));
    return () => clearTimeout(timer);
  }, [day, dayStartHour]);

  // Backend rejection of a NEW card: the free tier's daily new-card allowance
  // is spent (e.g. the deck was already filled from another device today). The
  // write is dropped and the card is rolled back by useSrs. Reviewing a card
  // that is already in the deck is never rejected (ADR-0034 D4, revised).
  useEffect(() => {
    if (!srsCapReached) return;
    log('[srs] new-card allowance reached — the server refused a new card', {
      l2: l2Code,
      isPro,
    });
  }, [srsCapReached, l2Code, isPro]);

  // A new local day resets the rejection flag.
  useEffect(() => {
    resetCapReached();
  }, [day, resetCapReached]);

  /** Previous card SRS state saved before a rating, used by the Undo action. */
  const undoRef = useRef<UndoState | null>(null);
  const answerScope = JSON.stringify([user?.id, l1Lang.code, l2Code]);
  const answerScopeRef = useRef(answerScope);
  answerScopeRef.current = answerScope;
  const pendingAnswerRestore = useRef<AnswerSnapshot | null>(null);
  const answerPresentation = useRef<AnswerPresentation>(null!);
  answerPresentation.current = { mode: reviewMode, slots: testSlots, answers: testAnswers, questionIndex: testQuestionIndex, answered: testAnswered,
    selected: testSelectedAnswer, correct: testAnswerCorrect, scores: testScores, spellText, spellSubmitted, spellResult, suggestedRating, evidence: undefined };
  const restoreAnsweredPresentation = useCallback((state: AnswerPresentation) => {
    testRequestVersionRef.current += 1;
    testSessionStartRef.current = 0;
    setReviewMode(state.mode);
    setTestSlots(state.slots);
    setTestAnswers(state.answers);
    setTestQuestionIndex(state.questionIndex);
    setTestAnswered(state.answered);
    setTestSelectedAnswer(state.selected);
    setTestAnswerCorrect(state.correct);
    setTestScores(state.scores);
    setSpellText(state.spellText);
    setSpellSubmitted(state.spellSubmitted);
    setSpellResult(state.spellResult);
    setSuggestedRating(state.suggestedRating);
    setTestStartedAt(null);
    setRegeneratingKind(null);
    setShowTabs(true);
  }, []);
  useEffect(() => {
    undoRef.current = null;
    pendingAnswerRestore.current = null;
  }, [answerScope]);
  /** Track the current card's word info to detect unsave/advance changes. */
  const lastCardInfoRef = useRef<{ id: string; head: string } | null>(null);
  /** Log the loaded deck once per language + user. */
  const deckLoggedKeyRef = useRef<string | null>(null);

  // ── Auto-initialize SRS cards up to today's new-card budget ──
  // The blue ("new") deck holds at most `newCardLimit` new cards per local day
  // (the configured limit, bounded by the free daily allowance on the free
  // tier). Once today's budget is used, rated cards are not replaced until
  // tomorrow.
  useEffect(() => {
    if (!settingsLoaded || !settingsCloudHydrated || !srsLoaded || !wordsLoaded) return;
    // Never auto-create cards from stale local state before the server's SRS
    // cards have been fetched (SPEC-066): a "new" card minted here can
    // overwrite a rated card from another device.
    if (user && !srsCloudHydrated) return;
    // Wait for the dictionary levels of today's candidates: minting is
    // permanent for the day, so the budget must not be spent on words the
    // level-first ordering would not have picked (SPEC-066). Resolves to the
    // newest-saved fallback if the lookup fails, so this never blocks a deck.
    if (!levelsReady) return;

    const langCards: Record<string, SrsFields> = store.cards[l2Code] ?? {};
    const budget = fsrs.getNewCardBudget(
      l2SavedWords,
      langCards,
      newCardLimit,
      Date.now(),
      dayStartHour,
    );
    const candidateWords = fsrs.getNewCardCandidates(l2SavedWords, langCards);
    const candidates = candidateWords.length;
    const plan = fsrs.planNewDeck(
      l2SavedWords,
      langCards,
      newCardLimit,
      Date.now(),
      dayStartHour,
      wordLevels,
    );
    const leveledCandidates = candidateWords.filter(
      (sw) => typeof wordLevels[sw.id] === 'number',
    ).length;
    log('[srs] planNewDeck', {
      l2: l2Code,
      dailyNewLimit,
      newCardLimit,
      isPro,
      dayStartHour,
      day,
      now: new Date().toISOString(),
      savedWords: l2SavedWords.length,
      cards: Object.keys(langCards).length,
      introducedToday: budget.introducedToday,
      olderUnrated: budget.olderUnrated,
      remaining: budget.remaining,
      candidates,
      leveledCandidates,
      levelsReady,
      toCreate: plan.toCreate.length,
      inactiveNewCards: plan.toRemove.length,
    });
    const introduced = Object.entries(langCards)
      .filter(([, c]) => c.createdAt >= budget.dayStart)
      .map(([id, c]) => ({
        id,
        state: fsrs.getCardState(c),
        createdAt: new Date(c.createdAt).toISOString(),
        lastReview: c.lastReview ? new Date(c.lastReview).toISOString() : null,
      }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (introduced.length > 0) {
      log('[srs] introducedToday cards', introduced);
    }

    // Cards outside the current blue-card window stay persisted but are not
    // selected for review. This makes changing the daily limit reversible and
    // avoids one DELETE request per card during page load.

    // Introduce: create due-now cards for today's most frequent unrated words.
    if (plan.toCreate.length > 0) {
      setInitializing(true);
      for (const id of plan.toCreate) {
        updateCard(l2Code, id, fsrs.newCard(), srsCardMeta);
      }
      setTimeout(() => setInitializing(false), 100);
    }
  }, [settingsLoaded, settingsCloudHydrated, srsLoaded, wordsLoaded, user, srsCloudHydrated, l2SavedWords, store, l2Code, newCardLimit, dailyNewLimit, isPro, dayStartHour, wordLevels, levelsReady, updateCard]);

  // ── Reconcile orphaned SRS cards ──
  // Cards only make sense for words that are still saved; unsaving through
  // any path must not let a stale card resurrect later. The client-local prune
  // was fragile (it deleted any card absent from a partial saved-word snapshot,
  // which could take out genuinely saved words), so credentialed users reconcile
  // ON THE SERVER, which owns both user_srs_cards and user_saved_words.
  useEffect(() => {
    if (!srsLoaded || !wordsLoaded) return;
    // Never prune while the cloud saved-words hydration is still pending: an
    // empty local list at that point is a loading state, not a real "no saved
    // words" state, and pruning would delete the whole deck (SPEC-066).
    if (user && !savedWordsCloudHydrated) return;
    const savedWordIds = new Set(l2SavedWords.map((sw) => sw.id));

    if (user) {
      // Authoritative path: reconcile on the server. Wait for the server SRS
      // deck to merge first so we reconcile the post-merge deck. protectedWordIds
      // are words with a pending (unsynced) saved-word PUT — the server never
      // deletes their cards.
      if (!srsCloudHydrated) return;
      (async () => {
        const protectedIds = await getPendingPutWordIds(l2Code);
        log('[srs] prune effect runs l2=%s userSet=%s srsLoaded=%s wordsLoaded=%s savedWordsCloudHydrated=%s srsCloudHydrated=%s l2SavedWords=%d decision=%s protected=%d',
          l2Code, !!user, srsLoaded, wordsLoaded, savedWordsCloudHydrated, srsCloudHydrated,
          l2SavedWords.length, 'server-reconcile', protectedIds.length);
        try {
          await reconcileOrphans(l2Code, protectedIds);
        } catch (err) {
          // Reconcile unavailable/failed (offline, not yet deployed) → hardened
          // local fallback. NEVER purge the whole deck on a partial view.
          logwarn(`[srs] reconcileOrphans failed for ${l2Code} — falling back to hardened local prune`, err);
          pruneOrphans(l2Code, savedWordIds, { allowWholeDeckPurge: false });
        }
      })();
      return;
    }

    // Anonymous: local-only data, no server. Hardened fallback prune — never
    // purge the whole deck (a partial local view is indistinguishable from a
    // genuinely empty one, and the server reconcile isn't available to decide).
    log('[srs] prune effect runs l2=%s userSet=%s srsLoaded=%s wordsLoaded=%s savedWordsCloudHydrated=%s l2SavedWords=%d decision=%s',
      l2Code, !!user, srsLoaded, wordsLoaded, savedWordsCloudHydrated, l2SavedWords.length,
      l2SavedWords.length === 0 ? 'local-fallback-empty' : 'local-fallback');
    pruneOrphans(l2Code, savedWordIds, { allowWholeDeckPurge: false });
  }, [srsLoaded, wordsLoaded, user, savedWordsCloudHydrated, srsCloudHydrated, l2SavedWords, l2Code, pruneOrphans, reconcileOrphans, getPendingPutWordIds]);

  // ── Compute the live due deck ──
  const liveDueCards = useMemo(() => {
    const now = Date.now();
    const langCards: Record<string, SrsFields> = store.cards[l2Code] ?? {};
    const activeNewCardIds = new Set(
      fsrs.getActiveNewCardIds(l2SavedWords, langCards, newCardLimit, wordLevels),
    );
    return l2SavedWords.filter((sw) => {
      const srs = langCards[sw.id];
      if (!srs) return false;
      if (fsrs.getCardState(srs) === 'new' && !activeNewCardIds.has(sw.id)) return false;
      return srs.due <= now;
    });
  }, [l2SavedWords, store, l2Code, newCardLimit, wordLevels]);

  // ── Session deck — syncing must never disturb the card on screen ──
  // The deck the learner walks is a SNAPSHOT, not a live derivation. The mobile
  // sync engine runs pull → merge → push every few seconds and notifies its
  // entity subscribers for every applied change — including this device's own
  // acked writes, which come back through `user_sync_log`. `refreshFromCache`
  // (srs_card) and `applyCache` (saved_word) therefore call setState here on
  // every sync action, and each one used to rebuild the deck array: the card at
  // `cards[currentIndex]` changed, the mixed-mode test was re-resolved from the
  // merged card's `reps`, and the card (and its half-finished test) remounted
  // under the learner.
  //
  // The snapshot is re-derived from the live deck only when the learner
  // advances:
  //   • a rating (`advanceDeck()` in handleRate) or an undo (handleUndo);
  //   • the displayed card's word is no longer saved (the unsave effect below);
  //   • the language pair changes;
  //   • the session deck was empty and cards appeared (first hydration, or new
  //     cards becoming due after the all-done state).
  // Each entry snapshots the word AND its SRS state: mixed mode resolves the
  // test from `reps`/`state`, so a background merge that rewrote a card's state
  // mid-test would otherwise swap the test out from under the learner. The
  // header counts stay live on purpose.
  const [deckGen, setDeckGen] = useState(0);
  const [adoptedDeckGen, setAdoptedDeckGen] = useState(-1);
  const [sessionDeck, setSessionDeck] = useState<Array<{ word: SavedWordMeta; srs: SrsFields }>>([]);
  const advanceDeck = useCallback(() => setDeckGen((gen) => gen + 1), []);
  const liveDeckCards = useMemo(() => liveDueCards.map((word) => ({
    word,
    srs: (store.cards[l2Code] ?? {})[word.id] || fsrs.newCard(),
  }))
    // New cards: most-frequent-first (SPEC-066). Review/learning cards:
    // oldest-due-first (compareReviewQueueEntries).
    .sort((a, b) => fsrs.compareReviewQueueEntries(a, b, wordLevels)),
  [liveDueCards, store, l2Code, wordLevels]);
  const [pendingUndo, setPendingUndo] = useState<UndoState | null>(null);
  const deckIsStale = adoptedDeckGen !== deckGen;
  const deckIsEmptyButLive = sessionDeck.length === 0 && liveDeckCards.length > 0;
  const deckAdopted = deckIsStale || deckIsEmptyButLive;
  // Adopt the live deck in-render when it is stale, so an advance shows the next
  // card in the same commit (never a flash of the rated card); other renders
  // walk the frozen snapshot.
  // Override sorting for this adoption only. Subsequent advances use normal priority.
  const dueCards = useMemo(() => {
    if (!deckAdopted) return sessionDeck;
    return pendingUndo ? fsrs.restoreReviewFront(liveDeckCards, l2SavedWords, pendingUndo) : liveDeckCards;
  }, [deckAdopted, sessionDeck, pendingUndo, liveDeckCards, l2SavedWords]);
  useEffect(() => {
    if (!deckAdopted) return;
    setSessionDeck(dueCards);
    setPendingUndo(null);
    setAdoptedDeckGen(deckGen);
  }, [deckAdopted, deckGen, dueCards]);

  // Diagnostic (SPEC-066 sync isolation): the session-vs-live deck shape, logged
  // only when it CHANGES. A background sync that leaves the shape identical —
  // the common case here, since the pull path fires for this device's own acked
  // writes — must not emit a line; the effect still runs on every store update
  // so a change that matters is caught. `held: true` marks the reported bug's
  // input: the live deck's card at the current index differs from the one being
  // walked and the session kept it.
  const lastDeckLogRef = useRef('');
  useEffect(() => {
    const shownCardId = dueCards[currentIndex]?.word.id ?? null;
    const liveCardId = liveDeckCards[currentIndex]?.word.id ?? null;
    const shape = [
      deckGen,
      deckAdopted ? 'adopt' : 'hold',
      dueCards.length, dueCards[0]?.word.id ?? '-',
      liveDeckCards.length, liveDeckCards[0]?.word.id ?? '-',
      currentIndex, shownCardId ?? '-', liveCardId ?? '-',
    ].join('|');
    if (shape === lastDeckLogRef.current) return;
    lastDeckLogRef.current = shape;
    log('[srs] session deck', {
      l2: l2Code,
      gen: deckGen,
      adopted: deckAdopted,
      held: !deckAdopted && !!shownCardId && liveCardId !== shownCardId,
      session: { count: dueCards.length, first: dueCards[0]?.word.id ?? null, current: shownCardId },
      live: { count: liveDeckCards.length, first: liveDeckCards[0]?.word.id ?? null, current: liveCardId },
      currentIndex,
    });
  }, [deckGen, deckAdopted, dueCards, liveDeckCards, currentIndex, l2Code]);

  // ── Derive entry for the current card from the reactive ID cache ──
  const currentDueCard = dueCards[currentIndex]?.word;
  const activeEntryId = currentDueCard?.id;
  const savedSnapshot = useMemo(() => {
    const liveWord = l2SavedWords.find(word => word.id === activeEntryId);
    return activeEntryId ? resolveSavedEntrySnapshot(activeEntryId, l2Code, liveWord?.entrySnapshot) : undefined;
  }, [activeEntryId, l2Code, l2SavedWords]);
  // A card change renders before batched state-clearing effects run.
  // Do not display or grade against the previous card's entry in that render.
  const l1Entry = resolvedL1Entry?.id === activeEntryId ? resolvedL1Entry : null;
  const fallbackEntry = resolvedFallbackEntry?.id === activeEntryId ? resolvedFallbackEntry : null;
  const wordForm = currentDueCard ? firstLookupForm(currentDueCard) : '';
  // The ID cache stores entries by their raw `entry.id` from the dictionary
  // API response — EDICT entries use bare numeric IDs ("73458"), LLM entries
  // use their full ID ("llm-ja-…"). Both are stored as-is, so the saved
  // word's raw `id` field is the correct cache key. Never render an entry
  // whose id differs from the saved word id: that would show the bookmark as
  // "not saved" even though the saved LLM-generated entry is correct.
  const exactCachedEntry = useEntryByIdCache(l2Code, currentDueCard?.id ?? '');
  const baseL2ForEntry = l2Code.split('-')[0];
  const exactCanonicalEntry =
    currentDueCard?.canonicalEntry &&
    isSameEntryId(currentDueCard.id, currentDueCard.canonicalEntry.id, baseL2ForEntry)
      ? currentDueCard.canonicalEntry
      : null;
  const currentEntry = useMemo(() => currentDueCard
    ? savedSnapshot?.entry ?? findReviewEntry(currentDueCard.id, baseL2ForEntry,
        [exactCachedEntry, exactCanonicalEntry].filter((entry): entry is DictionaryEntry => !!entry)) ?? null
    : null, [currentDueCard?.id, baseL2ForEntry, exactCachedEntry, exactCanonicalEntry, savedSnapshot]);

  // A single-char scrabble card waits for its entry's phonetics before the
  // scramble runs; the exact-id fetch (the only path to an LLM entry) must fire
  // before reveal, so it is gated on this too — not just on showTabs. The SRS
  // state comes from the frozen session card, so this decision always agrees
  // with `effectiveMode` (resolved from the same snapshot) — a background merge
  // must not make the two disagree mid-card (SPEC-066 sync isolation).
  const currentScrabbleSrs = dueCards[currentIndex]?.srs ?? null;
  const currentScrabbleSingleChar = Boolean(
    currentDueCard &&
    currentScrabbleSrs &&
    resolveReviewMode(reviewMode, fsrs.getCardState(currentScrabbleSrs), currentScrabbleSrs.reps ?? 0) === 'scrabble' &&
    scrabbleNeedsEntryFetch(
      reviewContextText(currentDueCard),
      currentDueCard,
      wordForm,
      l1Entry ?? fallbackEntry ?? currentEntry,
      l2Code,
    ),
  );

  // ── Resolve the exact saved entry before showing the back side ──
  // Old cards often have no shared-cache entry (they were never enriched
  // online). On reveal, try offline first, then the exact /dictionary/entry
  // fetch by the saved id (with the user's L1, so definitions are
  // translated); only then search text for the exact same ID.
  useEffect(() => {
    const id = currentDueCard?.id;
    if (!id || (!showTabs && !currentScrabbleSingleChar) || fallbackEntry || l1Entry?.id === id) return;
    const l1CacheL2 = baseCode(l2Code);
    const cachedL1 = getL1CachedEntry(l1CacheL2, l1Lang.code, id);
    if (cachedL1 && isSameEntryId(id, cachedL1.id, baseL2ForEntry)) {
      const normalized = cachedL1.id === id ? cachedL1 : { ...cachedL1, id };
      setL1Entry(normalized);
      const snapshot = createSavedEntrySnapshot(id, baseL2ForEntry, l1Lang.code, normalized);
      if (snapshot) rememberEntrySnapshot(l2Code, id, snapshot);
      return;
    }
    // Seed the English id cache from the canonical entry when present, but
    // keep going — the exact L1 fetch below is what translates the defs.
    if (
      currentDueCard?.canonicalEntry &&
      isSameEntryId(id, currentDueCard.canonicalEntry.id, baseL2ForEntry)
    ) {
      setCachedEntryById(l2Code, currentDueCard.canonicalEntry);
    }
    let cancelled = false;
    (async () => {
      const baseL2 = l2Code.split('-')[0];
      const decomposed = decomposeWordId(id, baseL2);
      const scopedId = decomposed?.id ?? id;
      let anyEntry = false;
      let l1Resolved = false;
      log('[srs] exact-entry resolve', {
        id,
        form: currentDueCard ? firstLookupForm(currentDueCard) : id,
        l1: l1Lang.code,
      });
      try {
        const entry = await getOfflineEntryById(baseL2, scopedId);
        if (!cancelled && entry && isSameEntryId(id, entry.id, baseL2ForEntry)) {
          setCachedEntryById(l2Code, entry.id === id ? entry : { ...entry, id });
          anyEntry = true;
        }
      } catch { /* no offline dict / corrupt — try network */ }
      if (cancelled || (anyEntry && offlineMode)) return;
      try {
        if (decomposed) {
          const { apiClient } = await import('@langplayer/api-client');
          const res = await apiClient.get('/dictionary/entry', {
            params: {
              l2: baseL2,
              dict: decomposed.dict,
              id: decomposed.id,
              l1: l1Lang.code,
            },
          });
          const entry = (res as any)?.entry as DictionaryEntry | undefined;
          const matches = !!entry && isSameEntryId(id, entry.id, baseL2ForEntry);
          log('[srs] exact-entry fetch', {
            id,
            dict: decomposed.dict,
            entryId: entry?.id,
            matches,
          });
          if (!cancelled && matches) {
            // Cache under the saved id even when the API returns the scoped
            // form (e.g. "ja-…" for a saved "llm-ja-…" id).
            const normalized = entry.id === id ? entry : { ...entry, id };
            setCachedEntryById(l2Code, normalized);
            // The /dictionary/entry response was requested with the user's
            // L1, so it is already translated — promote it to the L1 entry.
            setL1CachedEntry(l1CacheL2, l1Lang.code, normalized);
            setL1Entry(normalized);
            const snapshot = createSavedEntrySnapshot(id, baseL2ForEntry, l1Lang.code, normalized);
            if (snapshot) rememberEntrySnapshot(l2Code, id, snapshot);
            l1Resolved = true;
            anyEntry = true;
          }
        }
      } catch {
        // Network failure — fall through to the no-definition state.
      }
      if (!cancelled && !l1Resolved && currentDueCard && !offlineMode) {
        const popup = findSavedLlmPopupQuery(id, baseL2ForEntry, currentDueCard);
        if (popup) {
          try {
            const results = await lookupL1Text(popup.text, l2Code, l1Lang.code, popup.surface);
            const restored = findReviewEntry(id, baseL2ForEntry, results);
            if (!cancelled && restored?.dictionary?.id === 'llm') {
              setFallbackEntry(restored);
              setRecoveredEntryId(id);
              const snapshot = createSavedEntrySnapshot(id, baseL2ForEntry, l1Lang.code, restored, true);
              if (snapshot) rememberEntrySnapshot(l2Code, id, snapshot);
              l1Resolved = true;
              anyEntry = true;
            }
          } catch { /* keep exact-only fallback */ }
        }
      }
      if (!cancelled && !l1Resolved) {
        // The saved id may be stale (e.g. the dictionary was updated and the
        // old EDICT row no longer resolves). Search saved forms only for the exact ID; never substitute another sense.
        const base = baseL2ForEntry;
        const form = currentDueCard ? firstLookupForm(currentDueCard) : id;
        const pickBest = (results: DictionaryEntry[]): DictionaryEntry | undefined =>
          findReviewEntry(id, base, results);
        try {
          const candidates = [
            ...new Set([
              form,
              ...(currentDueCard?.forms ?? []),
              currentDueCard?.head,
              currentDueCard?.context?.form,
              ...(currentDueCard?.instances ?? []).map((i) => i.form),
            ].filter((f): f is string => typeof f === 'string' && !!f && f !== '?')),
          ];
          for (const candidate of candidates) {
            if (cancelled) break;
            const results = await lookupL1Text(candidate, l2Code, l1Lang.code);
            const fallback = pickBest(results);
            if (!cancelled && fallback) {
              setFallbackEntry(fallback);
              const snapshot = createSavedEntrySnapshot(id, baseL2ForEntry, l1Lang.code, fallback);
              if (snapshot) rememberEntrySnapshot(l2Code, id, snapshot);
              anyEntry = true;
              break;
            }
          }
        } catch {
          // Keep the no-definition state.
        }
      }
      if (!cancelled && !anyEntry) {
        setOfflineEntryLookupDone((prev) => ({ ...prev, [id]: true }));
      }
    })();
    return () => { cancelled = true; };
  }, [
    showTabs,
    currentScrabbleSingleChar,
    currentDueCard?.id,
    currentDueCard?.canonicalEntry,
    fallbackEntry,
    l1Entry?.id,
    baseL2ForEntry,
    l2Code,
    l1Lang.code,
    offlineMode,
  ]);

  // ── Merge due cards with the reactive entry ──
  // `dueCards` is the frozen session deck, so this memo (and the card subtree it
  // renders) keeps its identity across background syncs; only the current
  // card's entry is attached reactively (SPEC-066 sync isolation).
  const cards = useMemo(() => dueCards.map(({ word, srs }) => ({
    word,
    srs,
    entry: word.id === currentDueCard?.id ? currentEntry : null,
  })), [dueCards, currentDueCard?.id, currentEntry]);

  // Resolve the blanked surface for a card from its tokenized context. Used by
  // the spell/scrabble answer, box count, hint, and scrabble blocks so a
  // lemma-only record still reports the true inflected surface (SPEC-066). See
  // the `spellingSurface` memo below for the rationale; factored into a callback
  // so the submit handlers can reuse it. The context text goes in too:
  // `spellSurfaceInContext` merges the token stream exactly as the highlight
  // does, so a form the lemmatizer fragmented (そぐわ + なかっ + た → the
  // highlighted そぐわなかった) resolves to the highlighted text, not to its
  // first fragment (SPEC-066).
  const resolveSurfaceFor = useCallback((card: { word: SavedWordMeta }): string => {
    const contextText = reviewContextText(card.word);
    if (!contextText) return '';
    const tokens = currentTokensForCard;
    if (!tokens || tokens.length === 0) return '';
    const resolvedEntry = l1Entry ?? fallbackEntry ?? currentEntry;
    return spellSurfaceInContext(contextText, tokens, card.word, wordForm, resolvedEntry);
  }, [currentTokensForCard, l1Entry, fallbackEntry, currentEntry, wordForm]);

  const nextReviewLabelFor = useCallback((scheduled: SrsFields) => {
    const nextReviewInterval = getNextReviewInterval(scheduled.due, scheduled.lastReview);
    const nextReviewKey = nextReviewInterval.unit === 'minutes'
      ? 'msg.next_review_in_minutes'
      : nextReviewInterval.unit === 'hours'
        ? 'msg.next_review_in_hours'
        : 'msg.next_review_in_days';
    return t(nextReviewKey, { n: nextReviewInterval.value });
  }, [t]);
  /** Compact second line for the rating buttons: just the interval, no
   *  "Next review in" prefix ("1 minute", "3 hours", "2 days"). The toast
   *  keeps the full label (SPEC-066 §Rating). */
  const nextReviewShortLabelFor = useCallback((card: { srs: SrsFields }, quality: Rating) => {
    const scheduled = fsrs.rate(card.srs, quality);
    const nextReviewInterval = getNextReviewInterval(scheduled.due, scheduled.lastReview);
    const nextReviewKey = nextReviewInterval.unit === 'minutes'
      ? 'msg.next_review_minutes'
      : nextReviewInterval.unit === 'hours'
        ? 'msg.next_review_hours'
        : 'msg.next_review_days';
    return t(nextReviewKey, { n: nextReviewInterval.value });
  }, [t]);
  // The behavior mode for the CURRENT card: 'mixed' resolves to choose for new
  // cards, scrabble for a card reviewed exactly once, and spell for a card
  // reviewed more than once (SPEC-066 mixed mode).
  const currentCardForMode = cards[currentIndex];
  useStudySurface('review',l2Code,!!currentCardForMode);
  let effectiveMode = resolveReviewMode(
    reviewMode,
    currentCardForMode ? fsrs.getCardState(currentCardForMode.srs) : null,
    currentCardForMode?.srs.reps ?? 0,
  );
  // A single-character scrabble answer is a trivial one-block tap, so scrabble
  // arranges the matched entry's phonetics instead. The entry (and its reading)
  // may not be loaded yet — for LLM entries it is fetched by id only on reveal,
  // which is *after* the test. While it loads we hold a spinner (a wait); once
  // the entry is available we decide: phonetics → scrabble, none → spell (a
  // fall back). On mobile + offline a card whose entry can't be loaded also
  // falls back to spell (SPEC-066 scrabble single-char).
  let scrabbleEntryPending = false;
  if (effectiveMode === 'scrabble' && currentCardForMode) {
    const scrabbleEntry = l1Entry ?? fallbackEntry ?? currentEntry;
    const scrabbleCtx = reviewContextText(currentCardForMode.word);
    if (scrabbleNeedsEntryFetch(scrabbleCtx, currentCardForMode.word, wordForm, scrabbleEntry, l2Code)) {
      // Entry not loaded yet. Hold on the spinner — but on mobile + offline, if
      // the (offline) lookup already tried and found nothing, fall back to spell.
      if (offlineMode && offlineEntryLookupDone[currentCardForMode.word.id]) {
        effectiveMode = 'spell';
      } else {
        effectiveMode = 'scrabble';
        scrabbleEntryPending = true;
      }
    } else if (Array.from(spellBlankText(scrabbleCtx, currentCardForMode.word, wordForm, scrabbleEntry, l2Code)).length === 1) {
      // Entry loaded but has no usable phonetics → fall back to spell.
      effectiveMode = scrabbleFallsBackToSpell(scrabbleCtx, currentCardForMode.word, wordForm, scrabbleEntry, l2Code)
        ? 'spell'
        : 'scrabble';
    }
    // A multi-character answer falls through unchanged: its blocks come from the
    // word itself, so it never needs the entry's phonetics.
  }
  // Scrabble and spell share the whole "type/arrange the blanked word" flow:
  // same countdown budget, same blanked context, same grading.
  const isSpellLike = effectiveMode === 'spell' || effectiveMode === 'scrabble';

  // ── Resolve the blanked surface from the tokenized context ──
  // A saved record may carry only lemma forms (a card saved before the surface
  // form was stored: e.g. 傾げる/かしげる in the record, but the sentence reads
  // かしげた). spellBlankText matches record forms as literal substrings of the
  // sentence, so a lemma-only record never matches and falls back to the lemma —
  // making the spell/scrabble answer, box count, and hint point at the wrong
  // text. Tokenizing recovers the true surface exactly as the context blank
  // does: the token whose surface/lemma matches one of the word's forms.
  const spellingSurface = useMemo(() => {
    if (!currentCardForMode) return '';
    if (!isSpellLike) return '';
    return resolveSurfaceFor(currentCardForMode);
  }, [currentCardForMode, isSpellLike, resolveSurfaceFor]);

  // Tokenize the current card's context so the surface above can be resolved
  // from the sentence (the tokenizer is pre-warmed for upcoming cards, and this
  // line is already rendered by TokenizedText). Reset on card change.
  useEffect(() => {
    setCurrentTokensForCard(null);
    if (!currentCardForMode) return;
    const contextText = reviewContextText(currentCardForMode.word);
    if (!contextText) return;
    let cancelled = false;
    lemmatizeText(contextText, l2Code)
      .then((tokens: LemmatizedToken[]) => { if (!cancelled) setCurrentTokensForCard(tokens); })
      .catch(() => { /* leave null — fall back to spellBlankText */ });
    return () => { cancelled = true; };
  }, [currentCardForMode?.word.id, l2Code]);

  const definitionTestAnswered = effectiveMode === 'choose'
    && testSlots.some((slot, index) => slot.kind === 'definition' && Boolean(testAnswers[index]));
  const showContextTranslation = showTabs || definitionTestAnswered || isSpellLike;
  // When the learner's L1 == L2 (zh/zh-Hans/zh-Hant are equivalent via
  // baseCode), the context "translation" is the same language and — with the
  // target bolded — would leak the blanked word in spell/scrabble mode. So in
  // those modes we replace the sentence translation with a contextual
  // rephrasing of the target word (server `rephrase_term`), so the target word
  // never appears.
  const sameLangRephrase = isSpellLike && baseCode(l1Lang.code) === baseCode(l2Code);

  // ── Test progress bar (SPEC-066) ──
  // Counts down a total budget of T = 10 s × totalTests. Blue while more than
  // 5 s × totalTests remain (still inside the fast window that earns the +1
  // bonus); green once past that threshold (racing the 10 s/test slow mark).
  // totalTests = the number of test slots for the CURRENT card (1 or 2, from
  // getTestKinds) — NOT the number of test slots loaded so far. Test slots are
  // added incrementally (pronunciation loads first; the definition slot is only
  // appended after it is answered), so counting testSlots.length would start at
  // 1 and jump to 2 mid-session, ballooning the budget (10s → 20s) and making
  // the bar jump erratically. Using the card's full test count keeps T stable
  // so the bar counts down evenly (SPEC-066: "the number of test slots for the
  // card, 1 or 2").
  const testTotalTests = isSpellLike
    ? 1
    : Math.max(
        1,
        getTestKinds(l2Code, surfaceFormOf(cards[currentIndex]?.word, wordForm)).length,
      );
  // Spell/scrabble mode has exactly one test and a doubled allowance (budget
  // 20 s, fast < 10 s) because typing the blanked form (often via a CJK IME)
  // or arranging the blocks is much slower than tapping a choice (SPEC-066).
  const isSpellTest = isSpellLike;
  const testTotalMs = (isSpellTest ? SPELL_TEST_TOTAL_MS : 10_000) * testTotalTests;
  const testFastMs = (isSpellTest ? SPELL_TEST_FAST_MS : 5_000) * testTotalTests;
  const testElapsedMs = testSessionStartRef.current > 0
    ? Math.max(0, testNow - testSessionStartRef.current)
    : 0;
  const testRemainingMs = Math.max(0, testTotalMs - testElapsedMs);
  const testProgressPct = testTotalMs > 0 ? (testRemainingMs / testTotalMs) * 100 : 0;
  const testBarBlue = testRemainingMs > testFastMs;

  // Progress-bar tick: re-render while a test session is running.
  useEffect(() => {
    if (testStartedAt === null || rated) return;
    const timer = setInterval(() => setTestNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [testStartedAt, rated]);

  // ── Handlers ──

  /**
   * Load (from the shared cache) or generate one test slot for the current
   * card. Only ONE test is in flight at a time: the definition test is loaded
   * and answered first, then the pronunciation test (if the L2 needs one) is
   * loaded and answered, then the card is rated. All requests route through
   * the SrsTestManager's single queue (one LLM call at a time), so an error
   * in one test is isolated to that test.
   */
  const loadSlot = useCallback(async (
    index: number,
    kind: TestQuestionKind,
    sessionVersion: number,
    priority: SrsTestPriority = 'current',
    regenerate = false,
  ) => {
    const card = cards[currentIndex];
    if (!card) return;
    const manager = getSrsTestManager();
    const cardKey = `${l2Code}:${baseCode(l1Lang.code)}:${card.word.id}`;
    const context = (card.word.context?.text as string | undefined) ?? '';
    // Offline fallback (SPEC-066 § "Offline test generation"): if the LLM call
    // fails — Offline Mode, no network, a failing endpoint — the manager builds
    // the question from local data instead of showing the error box.
    const fallback = createSrsTestFallback({
      targetWordId: card.word.id,
      savedWords: l2SavedWords.map((word) => ({ id: word.id, form: wordLabel(word) })),
      definitionQuestionText: t('review.test_definition_prompt'),
      resolveEntry: (wordId) => resolveSavedWordEntry(l2Code, wordId),
    });
    const entryForQuestion = currentEntry ?? l1Entry ?? fallbackEntry;
    // The pronunciation test targets the LEMMA (dictionary form), never the
    // inflected surface form; the definition test keeps the surface form.
    // The target is the RESOLVED ENTRY's headword when available: the ground
    // truth below is that entry's reading, so question and answer must name
    // the same word (pronunciationTargetOf — SPEC-066 fix 2026-09-02).
    const targetWord = kind === 'pronunciation'
      ? pronunciationTargetOf(card.word, wordForm, entryForQuestion)
      : surfaceFormOf(card.word, wordForm);
    setTestSlots((prev) => {
      if (!prev[index]) return prev;
      const next = [...prev];
      next[index] = { kind, status: 'loading' };
      return next;
    });
    log('[srs-test] slot load started', { l2Code, word: targetWord, kind, index, priority, regenerate });
    const result = await manager.requestTest({
      cardKey,
      priority,
      input: {
        kind,
        wordForm: targetWord,
        context,
        l1Code: baseCode(l1Lang.code),
        l2Code,
        regenerate,
        definition: entryForQuestion?.definitions?.[0],
        // The pronunciation ground truth is the headword's KANA reading when the
        // dictionary has one (EDICT's `pronunciation` field is romaji, not the
        // kana the test needs). When absent (LLM entry with only romaji) the
        // manager falls back to the model-supplied correct answer.
        pronunciation: kind === 'pronunciation'
          ? pronunciationReadingOf(entryForQuestion, l2Code)
          : entryForQuestion?.pronunciation,
      },
      fallback,
      onRetry: () => {
        if (sessionVersion !== testRequestVersionRef.current) return;
        setTestSlots((prev) => prev.map((slot, i) => (i === index ? { ...slot, status: 'retrying' } : slot)));
      },
    });
    if (sessionVersion !== testRequestVersionRef.current) return;
    setTestSlots((prev) => prev.map((slot, i) => {
      if (i !== index) return slot;
      if (result.ok) return { kind, status: 'ready', question: result.question };
      return { kind, status: 'error', diagnostic: result.diagnostic };
    }));
    log('[srs-test] slot load settled', {
      l2Code,
      word: targetWord,
      kind,
      index,
      ok: result.ok,
      // 'fallback' = built locally because generation failed (offline).
      source: result.ok ? result.source : 'error',
    });
  }, [cards, currentIndex, currentEntry, l1Entry, fallbackEntry, wordForm, l1Lang.code, l2Code, l2SavedWords, t]);

  /**
   * Start the current card's test. The pronunciation test is loaded first (an
   * instant cache hit when it was prefetched); the definition test is only
   * loaded after the pronunciation one is answered.
   */
  const startTest = useCallback(async () => {
    const card = cards[currentIndex];
    if (!card || testSlots.length > 0) return;
    const sessionVersion = ++testRequestVersionRef.current;
    testIntentRef.current={key:JSON.stringify([l2Code,l1Lang.code,card.word.id,card.word.context?.text??'',card.word.context?.form??'',card.word.instances?.[0]?.timestamp??card.word.date]),version:sessionVersion};
    // The pronunciation test only appears when the SURFACE form in the
    // context contains kanji (Japanese) — the learner reads the surface, not
    // the lemma.
    const kinds: TestQuestionKind[] = getTestKinds(l2Code, surfaceFormOf(card.word, wordForm));
    log('[srs-test] start test', { l2Code, word: wordForm, kinds, cardKey: `${l2Code}:${baseCode(l1Lang.code)}:${card.word.id}` });
    setShowTabs(false);
    setTestSlots([{ kind: kinds[0]!, status: 'loading' }]);
    setTestAnswers([]);
    setTestQuestionIndex(0);
    setTestStartedAt(null);
    testSessionStartRef.current = 0;
    setTestSelectedAnswer(null);
    setTestAnswerCorrect(null);
    setTestAnswered(false);
    setTestScores([]);
    setSuggestedRating(null);
    setRegeneratingKind(null);
    void loadSlot(0, kinds[0]!, sessionVersion);
  }, [cards, currentIndex, wordForm, l1Lang.code, l2Code, testSlots.length, loadSlot]);

  /**
   * Regenerate ONE test question (definition or pronunciation) explicitly —
   * also the retry action for a failed test slot. Routes through the manager
   * at 'user' priority (ahead of current-card and prefetch work). Replaces
   * the slot in place and restarts the test from it: answers/scores for it
   * and any later question are cleared and the revealed back side is hidden.
   */
  const handleRegenerateTest = useCallback((kind: TestQuestionKind) => {
    const card = cards[currentIndex];
    if (!card || regeneratingKind !== null) return;
    const index = testSlots.findIndex((slot) => slot.kind === kind);
    if (index === -1) return;
    const sessionVersion = ++testRequestVersionRef.current;
    setRegeneratingKind(kind);
    setTestSlots((prev) => prev.map((slot, i) => (
      i === index ? { ...slot, status: 'loading', question: undefined, diagnostic: undefined } : slot
    )));
    setTestAnswers((prev) => { const next = [...prev]; next.splice(index); return next; });
    setTestScores((prev) => { const next = [...prev]; next.splice(index); return next; });
    setTestQuestionIndex(index);
    setTestStartedAt(null);
    testSessionStartRef.current = 0;
    setTestSelectedAnswer(null);
    setTestAnswerCorrect(null);
    setTestAnswered(false);
    setSuggestedRating(null);
    setShowTabs(false);
    log('[srs-test] regenerate requested', { l2Code, word: wordForm, kind, index });
    void loadSlot(index, kind, sessionVersion, 'user', true).finally(() => {
      if (sessionVersion === testRequestVersionRef.current) setRegeneratingKind(null);
    });
  }, [cards, currentIndex, wordForm, l2Code, testSlots, regeneratingKind, loadSlot]);

  // SPEC-154: no paid speculative work until Start Test has been requested
  // and the last current choice question is ready. One next question only.
  useEffect(()=>{
    const current=cards[currentIndex],card=cards[currentIndex+1];
    if(!current||!card)return;
    const currentKey=JSON.stringify([l2Code,l1Lang.code,current.word.id,current.word.context?.text??'',current.word.context?.form??'',current.word.instances?.[0]?.timestamp??current.word.date]);
    const version=testRequestVersionRef.current;
    const currentKinds=getTestKinds(l2Code,surfaceFormOf(current.word,firstLookupForm(current.word)));
    const word=firstLookupForm(card.word);
    const nextKinds=getTestKinds(l2Code,surfaceFormOf(card.word,word));
    const kind=nextReviewPrefetchKind({
      active:translationFocused&&!offlineMode,intent:testIntentRef.current?.key===currentKey&&testIntentRef.current?.version===version,
      rated,currentMode:resolveReviewMode(reviewMode,fsrs.getCardState(current.srs),current.srs.reps),
      nextMode:resolveReviewMode(reviewMode,fsrs.getCardState(card.srs),card.srs.reps),
      currentKinds,nextKinds,slots:testSlots,
    });
    if(!kind)return;
    const manager=getSrsTestManager();
    let live=true;
    const lease=()=>live&&testRequestVersionRef.current===version;
    const cardKey=`${l2Code}:${baseCode(l1Lang.code)}:${card.word.id}`;
    const prefetchExact=getCachedEntryById(l2Code,card.word.id);
    const prefetchEntry=prefetchExact&&isSameEntryId(card.word.id,prefetchExact.id,baseCode(l2Code))?prefetchExact:findReviewEntry(card.word.id,baseCode(l2Code),getCachedEntries(baseCode(l2Code),word)??[]);
    const pronunciation=kind==='pronunciation'?pronunciationReadingOf(prefetchEntry,l2Code):undefined;
    // Do not speculatively generate a pronunciation with missing ground truth:
    // the later resolved sense may require a different prompt/cache key.
    if(kind==='pronunciation'&&!pronunciation)return;
    const lemma=pronunciationTargetOf(card.word,word,prefetchEntry);
    void manager.requestTest({
      cardKey,priority:'prefetch',prefetchLease:lease,
      input:{
        kind,wordForm:kind==='pronunciation'?lemma:surfaceFormOf(card.word,word),
        context:typeof card.word.context?.text==='string'?card.word.context.text:'',l1Code:baseCode(l1Lang.code),l2Code,
        pronunciation,
      },
    }).catch(()=>{});
    return()=>{live=false;manager.cancelInvalidPrefetches();};
  },[reviewMode,currentIndex,cards,l2Code,l1Lang.code,rated,testSlots,translationFocused&&!offlineMode]);

  // ── Start the test session (progress-bar countdown) once the current
  // (first unanswered, unskipped) question is ready to be answered. In the
  // sequential flow only the current test's slot exists at any time; a slot
  // in terminal error blocks the session (and the card) until retried or
  // skipped. ──
  useEffect(() => {
    if (rated || testSessionStartRef.current !== 0) return;
    let nextIndex = 0;
    while (testSlots[nextIndex] && (testAnswers[nextIndex] || testSlots[nextIndex]!.status === 'skipped')) {
      nextIndex += 1;
    }
    if (testSlots[nextIndex]?.status === 'ready') {
      const now = Date.now();
      testSessionStartRef.current = now;
      setTestStartedAt(now);
      log('[srs-test] session started', { l2Code, word: wordForm, tests: testSlots.length });
    }
  }, [testSlots, testAnswers, rated, l2Code, wordForm]);

  /**
   * Skip a failed test: it is excluded from the test flow and from the
   * scoring (the card can be rated on the remaining tests alone).
   */
  const handleSkipTest = useCallback((kind: TestQuestionKind) => {
    const card = cards[currentIndex];
    if (!card) return;
    const index = testSlots.findIndex((slot) => slot.kind === kind);
    if (index === -1 || testAnswers[index]) return; // nothing to skip
    const sessionVersion = testRequestVersionRef.current;
    const kinds: TestQuestionKind[] = getTestKinds(l2Code, surfaceFormOf(card.word, wordForm));
    setTestSlots((prev) => prev.map((slot, i) => (
      i === index ? { ...slot, status: 'skipped', question: undefined, diagnostic: undefined } : slot
    )));
    log('[srs-test] test skipped', { l2Code, word: wordForm, kind, index });
    if (testQuestionIndex < kinds.length - 1) {
      // Move on to the next test (the pronunciation test was answered or skipped).
      const nextIndex = testQuestionIndex + 1;
      if (testSlots.length <= nextIndex) {
        setTestSlots((prev) => [...prev, { kind: kinds[nextIndex]!, status: 'loading' }]);
        void loadSlot(nextIndex, kinds[nextIndex]!, sessionVersion);
      }
      setTestQuestionIndex(nextIndex);
      setTestStartedAt(Date.now());
      setTestSelectedAnswer(null);
      setTestAnswerCorrect(null);
      setTestAnswered(false);
      return;
    }
    // All tests settled (answered or skipped) → complete the card.
    const numTests = testSlots.filter((slot) => slot.status !== 'skipped').length;
    const correctCount = testAnswers.reduce((n, a) => (a.correct ? n + 1 : n), 0);
    const totalMs = Date.now() - testSessionStartRef.current;
    setSuggestedRating(scoreTestResult(correctCount, numTests, totalMs));
    setTestScores([]);
    setTestQuestionIndex(kinds.length - 1);
    setTestStartedAt(null);
    setShowTabs(true);
  }, [cards, currentIndex, testSlots, testAnswers, testQuestionIndex, wordForm, l2Code, loadSlot]);

  const handleTestAnswer = useCallback((answer: string) => {
    log('[srs-test] answer clicked', { word: wordForm, questionIndex: testQuestionIndex, answer, testAnswered, hasTimer: Boolean(testStartedAt), alreadyAnswered: Boolean(testAnswers[testQuestionIndex]), answerCount: testAnswers.length, questionCount: testSlots.length });
    if (!testStartedAt || testAnswers[testQuestionIndex]) {
      log('[srs-test] answer ignored', { word: wordForm, questionIndex: testQuestionIndex, reason: !testStartedAt ? 'timer missing' : 'question already answered' });
      return;
    }
    const slot = testSlots[testQuestionIndex];
    const question = slot?.status === 'ready' ? slot.question : undefined;
    if (!question) {
      log('[srs-test] answer ignored', { word: wordForm, questionIndex: testQuestionIndex, reason: 'question missing' });
      return;
    }
    const isCorrect = answer === question.correctAnswer;
    const score = scoreTestAnswer(isCorrect, Date.now() - testStartedAt);
    const currentCardForKinds = cards[currentIndex]?.word;
    const kinds: TestQuestionKind[] = getTestKinds(l2Code, surfaceFormOf(currentCardForKinds, wordForm));
    log('[srs-test] answer accepted', { word: wordForm, questionIndex: testQuestionIndex, correct: isCorrect, score, isFinal: testQuestionIndex === kinds.length - 1 });
    setTestScores((previous) => [...previous, score]);
    setTestAnswers((previous) => {
      const next = [...previous];
      next[testQuestionIndex] = { answer, correct: isCorrect, score };
      return next;
    });
    setTestSelectedAnswer(answer);
    setTestAnswerCorrect(isCorrect);
    setTestAnswered(true);
    if (testQuestionIndex < kinds.length - 1) {
      // The next test (definition) is loaded only after this one is
      // answered — usually an instant cache hit from the prefetcher.
      const nextIndex = testQuestionIndex + 1;
      if (testSlots.length <= nextIndex) {
        setTestSlots((prev) => [...prev, { kind: kinds[nextIndex]!, status: 'loading' }]);
        void loadSlot(nextIndex, kinds[nextIndex]!, testRequestVersionRef.current);
      }
      setTestQuestionIndex(nextIndex);
      setTestStartedAt(Date.now());
      setTestSelectedAnswer(null);
      setTestAnswerCorrect(null);
      setTestAnswered(false);
      return;
    }
    // SPEC-066 marking: each test 0/1 (wrong/right), scaled so perfect = 2,
    // then time-adjusted (10s/test slow, 5s/test fast) → again/hard/good/easy.
    // Skipped tests do not count toward the scoring.
    const numTests = testSlots.filter((slot) => slot.status !== 'skipped').length;
    const correctCount =
      testAnswers.reduce((n, a) => (a.correct ? n + 1 : n), 0) + (isCorrect ? 1 : 0);
    const totalMs = Date.now() - testSessionStartRef.current;
    setSuggestedRating(scoreTestResult(correctCount, numTests, totalMs));
    setTestScores([]);
    setTestQuestionIndex(kinds.length - 1); setTestStartedAt(null); setShowTabs(true);
  }, [testAnswered, testStartedAt, testAnswers, testSlots, testQuestionIndex, testScores, wordForm, l2Code, cards, currentIndex, loadSlot]);

  /**
   * Start the current card's spell test. Unlike choose mode there is no LLM
   * generation and no question slot — the timer starts immediately so the
   * progress bar counts down while the learner types the blanked word.
   */
  const startSpell = useCallback(() => {
    const card = cards[currentIndex];
    if (!card) return;
    testRequestVersionRef.current += 1;
    setShowTabs(false);
    setSpellText('');
    setSpellSubmitted(false);
    setSpellResult(null);
    setSpellArrange(0);
    setTestAnswers([]);
    setTestQuestionIndex(0);
    setSuggestedRating(null);
    setRegeneratingKind(null);
    const now = Date.now();
    testSessionStartRef.current = now;
    setTestStartedAt(now);
    log('[srs-spell] session started', { l2Code, word: wordForm, correct: surfaceFormOf(card.word, wordForm) });
  }, [cards, currentIndex, wordForm, l2Code]);

  /**
   * Grade a submitted spell/scrabble answer. Shared by both handlers: they
   * differ only in where the submitted string comes from (typed text vs. the
   * arranged blocks). Grades by similarity with `correctAnswer` — for spell the
   * blanked surface form, for scrabble the string the blocks were derived from
   * (which, for a single-character answer, is the entry's phonetics) —
   * time-adjust with the countdown, then map to the rating buttons via
   * scoreSpellResult.
   */
  const gradeSpellLikeAnswer = useCallback(async (submitted: string, correctAnswer: string) => {
    const card = cards[currentIndex];
    if (!card || spellSubmitted) return;
    const totalMs = testSessionStartRef.current > 0
      ? Math.max(0, Date.now() - testSessionStartRef.current)
      : 0;
    // Script-tolerant matching: compare every variant pair and take the best.
    const [answerVariants, correctVariants] = await Promise.all([
      buildSpellVariants(submitted, l2Code),
      buildSpellVariants(correctAnswer, l2Code),
    ]);
    const rating = scoreSpellResult(answerVariants, correctVariants, totalMs);
    const correct = bestScriptSimilarity(answerVariants, correctVariants) >= 0.9;
    setSuggestedRating(rating);
    setSpellSubmitted(true);
    setSpellResult({ correct, answer: correctAnswer, submitted });
    testSessionStartRef.current = 0;
    setTestStartedAt(null);
    // The answer row unmounts on submit (it is keyed on the un-submitted
    // state), and what must be readable next is the graded feedback plus the
    // rating buttons — both of which would otherwise land behind the keyboard
    // that is still up (SPEC-066). Ask for it explicitly rather than relying on
    // the blur that removing the focused field happens to cause.
    void KeyboardController.dismiss();
    setShowTabs(true);
    log('[srs-spell] answer submitted', { l2Code, word: wordForm, submitted, correct: correctAnswer, correctMatch: correct, totalMs, rating });
  }, [cards, currentIndex, spellSubmitted, wordForm, l2Code]);

  /**
   * Submit the spell-mode answer (typed text).
   */
  const handleSpellSubmit = useCallback(async () => {
    const card = cards[currentIndex];
    // The correct answer is the exact form blanked in the context sentence
    // (derived with the same forms the highlight matches), not a reduced
    // record form — e.g. たじろかせる, never たじろか. Prefer the surface
    // resolved from the tokenized context (resolveSurfaceFor), which recovers
    // the true inflected form when the record carries only lemma forms; fall
    // back to spellBlankText when no token matched.
    const correctAnswer = card
      ? (resolveSurfaceFor(card)
          || spellBlankText(
              reviewContextText(card.word),
              card.word,
              wordForm,
              l1Entry ?? fallbackEntry ?? currentEntry,
              l2Code,
            ))
      : '';
    await gradeSpellLikeAnswer(spellText, correctAnswer);
  }, [gradeSpellLikeAnswer, spellText, cards, currentIndex, wordForm, l2Code, l1Entry, fallbackEntry, currentEntry, resolveSurfaceFor]);

  /**
   * Override a spell/scrabble answer the grader judged incorrect but the learner
   * knows is right (e.g. an accepted script variant like 締め付け vs 締めつけ).
   * Flips the result to correct and promotes the suggested rating to Good so the
   * learner can rate it as normal.
   */
  const handleMarkCorrect = useCallback(() => {
    setSuggestedRating('good');
    setSpellResult((prev) => (prev ? { ...prev, correct: true } : prev));
  }, []);

  /**
   * Start the current card's scrabble test. Identical to spell mode except
   * there is no typed text — the learner arranges shuffled letter blocks, and
   * submitting happens automatically when the last slot is filled.
   */
  const startScrabble = useCallback(() => {
    const card = cards[currentIndex];
    if (!card) return;
    testRequestVersionRef.current += 1;
    setShowTabs(false);
    setSpellText('');
    setSpellSubmitted(false);
    setSpellResult(null);
    setSpellArrange(0);
    setTestAnswers([]);
    setTestQuestionIndex(0);
    setSuggestedRating(null);
    setRegeneratingKind(null);
    const now = Date.now();
    testSessionStartRef.current = now;
    setTestStartedAt(now);
    // The blocks derive from scrabbleAnswerText — a single-char answer arranges
    // the entry's phonetics — so log that resolved string for diagnostics.
    const correct = scrabbleAnswerText(
      reviewContextText(card.word),
      card.word,
      wordForm,
      l1Entry ?? fallbackEntry ?? currentEntry,
      l2Code,
      resolveSurfaceFor(card) || undefined,
    );
    log('[srs-scrabble] session started', { l2Code, word: wordForm, correct });
  }, [cards, currentIndex, wordForm, l2Code, l1Entry, fallbackEntry, currentEntry, resolveSurfaceFor]);

  /**
   * Submit the scrabble-mode answer — called automatically when the LAST block
   * slot is filled (there is no submit button and no hint). `arranged` is the
   * string built from the blocks in slot order.
   */
  const handleScrabbleSubmit = useCallback(async (arranged: string) => {
    const card = cards[currentIndex];
    // The correct answer is the same string the blocks were derived from —
    // a single-char answer arranges the matched entry's phonetics (see
    // scrabbleAnswerText), so grading must compare against that reading. Pass
    // the surface resolved from the tokenized context (resolveSurfaceFor) so a
    // lemma-only record still grades the true inflected surface.
    const correctAnswer = card
      ? scrabbleAnswerText(
          reviewContextText(card.word),
          card.word,
          wordForm,
          l1Entry ?? fallbackEntry ?? currentEntry,
          l2Code,
          resolveSurfaceFor(card) || undefined,
        )
      : '';
    log('[srs-scrabble] blocks arranged (auto-submit)', { l2Code, word: wordForm, arranged, correctAnswer });
    await gradeSpellLikeAnswer(arranged, correctAnswer);
  }, [gradeSpellLikeAnswer, cards, currentIndex, wordForm, l2Code, l1Entry, fallbackEntry, currentEntry, resolveSurfaceFor]);

  const handleReveal = useCallback(() => {
    const card = cards[currentIndex];
    // Use the already-resolved effectiveMode (it applies the single-char
    // scrabble → spell fall back and the mobile-offline spell fall back).
    if (effectiveMode === 'choose') { void startTest(); return; }
    if (effectiveMode === 'spell') { void startSpell(); return; }
    if (effectiveMode === 'scrabble') {
      if (scrabbleEntryPending) return; // still loading the entry → hold on the spinner
      void startScrabble();
      return;
    }
    log('[srs] reveal', {
      wordId: card?.word.id,
      head: card ? wordLabel(card.word) : undefined,
      index: currentIndex,
      totalCards: cards.length,
    });
    setShowTabs(true);
  }, [cards, currentIndex, effectiveMode, scrabbleEntryPending, startTest, startSpell, startScrabble]);

  const handleRate = useCallback((quality: Rating) => {
    if (rated) return;
    setRated(true);
    testRequestVersionRef.current += 1;
    setTestSlots([]);
    setTestAnswers([]);
    setTestStartedAt(null);
    testSessionStartRef.current = 0;
    setTestQuestionIndex(0);
    setTestSelectedAnswer(null);
    setTestAnswerCorrect(null);
    setTestScores([]);
    setSuggestedRating(null);
    setRegeneratingKind(null);
    setSpellText('');
    setSpellArrange(0);
    setSpellSubmitted(false);
    setSpellResult(null);

    const card = cards[currentIndex];
    if (!card || !savedIdsRef.current.has(card.word.id)) {
      setRated(false);
      return;
    }

    // Save state for undo
    const wasLastCard = currentIndex >= cards.length - 1;
    pendingAnswerRestore.current = null;
    undoRef.current = {
      presentation: captureReviewAnswerSnapshot(answerScopeRef.current, card.word.id, answerPresentation.current),
      wordId: card.word.id,
      head: wordLabel(card.word),
      prevSrs: { ...card.srs },
      wasLastCard,
    };

    // Apply FSRS schedule
    const updated = fsrs.rate(card.srs, quality);
    updated.ratingId = newRatingId(user?.id, card.word.id);
    updated.rating = quality;
    undoRef.current.ratingId = updated.ratingId;
    const nextReviewLabel = nextReviewLabelFor(updated);
    log('[srs] mark', {
      quality,
      wordId: card.word.id,
      head: wordLabel(card.word),
      index: currentIndex,
      totalCards: cards.length,
      prev: { ...card.srs },
      next: { ...updated },
    });
    updateCard(l2Code, card.word.id, updated, srsCardMeta);

    // The learner advanced: re-derive the session deck from the live store so
    // the rated card leaves the deck and anything background syncing brought in
    // (newly minted new cards, a card whose learning step came due) takes over.
    // This — with undo, an unsave of the current card, and a language change —
    // is the ONLY path that may change the card on screen (SPEC-066 sync
    // isolation). The store no longer drives the deck directly, so without this
    // the rated card would stay on screen.
    advanceDeck();

    if (wasLastCard) {
      log('[srs] complete', {
        wordId: card.word.id,
        head: wordLabel(card.word),
        quality,
      });
      setJustCompleted(true);
    }

    // Show toast with undo button (matches web behavior)
    const label = RATING_LABELS.find((r) => r.key === quality);
    if (label) {
      Toast.show({
        type: 'info',
        visibilityTime: 3000,
        position: 'top',
        props: {
          quality,
          label,
          nextReviewLabel,
          undoLabel: t('action.undo'),
          handleUndo: () => handleUndo(),
        },
      });
    }

    // Brief pause so the user sees the settled card before buttons reappear.
    setTimeout(() => {
      setRated(false);
    }, 600);
  }, [cards, currentIndex, rated, updateCard, l2Code, t, nextReviewLabelFor, advanceDeck]);

  // A native alert resolves asynchronously. Invalidate it if the review
  // context changes or this screen loses focus/unmounts (SPEC-066).
  const ratingConfirmationRef = useRef<object | null>(null);
  const ratingFocused = useIsFocused();
  const ratingCardId = cards[currentIndex]?.word.id;
  useLayoutEffect(() => {
    return () => { ratingConfirmationRef.current = null; };
  }, [user?.id, l1Lang.code, l2Code, ratingCardId, reviewMode, suggestedRating, showTabs, rated, ratingFocused]);

  const requestRating = useCallback((quality: Rating) => {
    if (rated || !showTabs || !ratingFocused || ratingConfirmationRef.current) return;
    if (!suggestedRating || quality === suggestedRating) {
      handleRate(quality);
      return;
    }
    const confirmation = {};
    const version = testRequestVersionRef.current;
    ratingConfirmationRef.current = confirmation;
    const dismiss = () => {
      if (ratingConfirmationRef.current === confirmation) ratingConfirmationRef.current = null;
    };
    const recommended = RATING_LABELS.find((r) => r.key === suggestedRating)!.label;
    const selected = RATING_LABELS.find((r) => r.key === quality)!.label;
    Alert.alert(t('action.confirm'), t('review.confirm_rating_override', { recommended, selected }), [
      { text: t('action.cancel'), style: 'cancel', onPress: dismiss },
      { text: t('action.confirm'), onPress: () => {
        if (ratingConfirmationRef.current !== confirmation) return;
        dismiss();
        if (testRequestVersionRef.current === version) handleRate(quality);
      } },
    ], { cancelable: true, onDismiss: dismiss });
  }, [rated, showTabs, ratingFocused, suggestedRating, RATING_LABELS, t, handleRate]);

  /** Undo the most recent rating — restores the card's previous SRS state. */
  const handleUndo = useCallback(() => {
    const state = undoRef.current;
    if (!state || !savedIdsRef.current.has(state.wordId)) return;
    const presentation = matchingReviewAnswer(state.presentation, answerScopeRef.current, state.wordId);
    if (!presentation) return;

    log('[srs] undo', { wordId: state.wordId, head: state.head });
    updateCard(l2Code, state.wordId, {
      ...state.prevSrs,
      ...(state.ratingId ? { voidRatingId: state.ratingId } : {}),
    }, srsCardMeta);

    // The card stays in the deck, so undoing a rating releases no new-card
    // allowance — only the rating itself is voided (ADR-0034 D4, revised).

    if (state.wasLastCard) {
      setJustCompleted(false);
    }

    setCurrentIndex(0);
    setPendingUndo(state);
    pendingAnswerRestore.current = state.presentation;
    restoreAnsweredPresentation(presentation);
    advanceDeck();
    setRated(false);
    undoRef.current = null;
    Toast.show({ type: 'success', text1: t('review.rating_undone'), visibilityTime: 1600, position: 'top' });
  }, [l2Code, updateCard, advanceDeck, srsCardMeta, t, restoreAnsweredPresentation]);

  // ── Clamp currentIndex if it exceeds the cards array (cards shrunk after removal) ──
  useEffect(() => {
    if (cards.length > 0 && currentIndex >= cards.length) {
      setCurrentIndex(cards.length - 1);
    }
  }, [cards.length, currentIndex]);

  // ── The displayed card's word is no longer saved → advance ──
  // The session deck is frozen against background syncing, so the card can no
  // longer change under the learner for any other reason. An unsave from another
  // surface (saved-words list, dictionary popup, another device's pull) is still
  // a genuine reason to move on: re-derive the session deck so the card drops
  // out. The effect below then resets the test state for the new card.
  useEffect(() => {
    const currentId = cards[currentIndex]?.word.id;
    if (!currentId) return;
    if (l2SavedWords.some((w) => w.id === currentId)) return;
    log('[srs] displayed card was unsaved — advancing the session deck', {
      l2: l2Code,
      wordId: currentId,
      index: currentIndex,
      totalCards: cards.length,
    });
    advanceDeck();
  }, [cards, currentIndex, l2SavedWords, l2Code, advanceDeck]);

  // ── When card changes (rate/unsave), log the advance ──
  useEffect(() => {
    const card = cards[currentIndex];
    const currentId = card?.word.id ?? null;
    const currentHead = card ? wordLabel(card.word) : '';
    const prev = lastCardInfoRef.current;

    if (prev === null) {
      lastCardInfoRef.current = currentId ? { id: currentId, head: currentHead } : null;
      return;
    }

    const prevStillSaved = l2SavedWords.some((w) => w.id === prev.id);
    if (!prevStillSaved) {
      testRequestVersionRef.current += 1;
      setTestSlots([]);
      setTestAnswers([]);
      setTestQuestionIndex(0);
      setTestStartedAt(null);
      setTestSelectedAnswer(null);
      setTestAnswerCorrect(null);
      setTestScores([]);
      setSuggestedRating(null);
      setRegeneratingKind(null);
      setSpellText('');
      setSpellArrange(0);
      setSpellSubmitted(false);
      setSpellResult(null);
      setShowTabs(false);
      log('[srs] unsave', {
        wordId: prev.id,
        head: prev.head,
        remainingCards: cards.length,
      });
      if (currentId) {
        log('[srs] advance', {
          wordId: currentId,
          head: currentHead,
          index: currentIndex,
          remainingCards: cards.length,
        });
        lastCardInfoRef.current = { id: currentId, head: currentHead };
      } else {
        lastCardInfoRef.current = null;
      }
      return;
    }

    if (currentId && currentId !== prev.id) {
      log('[srs] advance', {
        wordId: currentId,
        head: currentHead,
        index: currentIndex,
        remainingCards: cards.length,
      });
      lastCardInfoRef.current = { id: currentId, head: currentHead };
    }
  }, [cards, currentIndex, rated, l2SavedWords]);

  // ── Reset justCompleted when new cards become due ──
  useEffect(() => {
    if (cards.length > 0 && justCompleted) {
      setJustCompleted(false);
      setCurrentIndex(0);
    }
  }, [cards.length, justCompleted]);

  // ── Reset state when card changes ──
  useEffect(() => {
    const card = cards[currentIndex];
    setContextTranslation(null);
    setL1Entry(null);
    setFallbackEntry(null);
    const restored = card && matchingReviewAnswer(pendingAnswerRestore.current, answerScopeRef.current, card.word.id);
    if (restored && card && savedIdsRef.current.has(card.word.id)) {
      pendingAnswerRestore.current = null;
      restoreAnsweredPresentation(restored);
    } else setShowTabs(false);
    if (!card) return;
    const rawInstances = (card.word as any).instances as Array<{ timestamp: number; form: string; context: SavedWordContext }> | undefined;
    const instances = (rawInstances ?? (card.word.context ? [{ timestamp: card.word.date ?? 0, form: card.word.forms?.[0] ?? '', context: card.word.context as unknown as SavedWordContext }] : []))
      .filter((inst) => !!inst.context?.text);
    // ── Highlight diagnostics (review-card target word) ──
    // Mirrors the highlightTerms array passed to TokenizedText in the card
    // render (displayInstance.form = last instance form, then forms, then
    // head), so a missing/un-highlighted target word (e.g. a multi-token
    // selection like しかるべき) is traceable to which source field carries —
    // or fails to carry — the surface form.
    const instanceForms = instances.map((inst) => inst.form);
    const highlightTerms = Array.from(new Set(
      [...instanceForms, ...(card.word.forms ?? []), card.word.head ?? ''].filter(Boolean),
    ));
    // Which source attribution the card will render, and the fields it was
    // resolved from. `SavedWordSource` is the only consumer; logging the
    // resolution (not the component's render) keeps one line per card and lets
    // a web/mobile parity report be confirmed against both surfaces instead of
    // inferred (a video title with no `youtube_id` used to be dropped here).
    const latestContext = instances[instances.length - 1]?.context ?? card.word.context;
    const sourceInfo = resolveSavedWordSource(latestContext);
    log('[srs] context-loaded', {
      count: instances.length,
      hasSavedTranslation: instances.some((inst) => !!inst.context.translation),
      source: { kind: sourceInfo.kind, replayable: sourceInfo.replayable },
      highlightCount: highlightTerms.length,
    });
  }, [cards[currentIndex]?.word.id]);

  // ── Auto-translate context text after the definition test (or back reveal) ──
  // The translation shows on the SRS review card regardless of the user's
  // display.translation setting — the review surface always shows the
  // translation, unlike the video/reader surfaces which respect the toggle.
  useEffect(() => {
    if (!translationFocused || !ownerId || !showContextTranslation) { setContextTranslation(null); return; }

    const card = cards[currentIndex];
    const instance = card?.word.instances?.filter(inst => !!inst.context?.text).at(-1);
    const ctx = instance?.context ?? card?.word.context;
    const ctxText = ctx?.text as string | undefined;
    const savedTranslation = ctx?.translation;
    // When the learner's L1 == L2, the context "translation" is the same
    // language and — with the target bolded — would leak the blanked word in
    // spell mode. In that case we always fetch a contextual rephrasing of the
    // target word (server `rephrase_term`) and ignore any saved translation.
    if (!ctxText || !card) {
      setContextTranslation(null);
      return;
    }

    const targetForm = (instance?.form || ctx?.form || card.word.forms?.[0] || card.word.head || card.word.id) as string;
    const markedText = markReviewTranslationText(ctxText, targetForm, l2Code)
      || markReviewTranslationText(ctxText, resolveSurfaceFor(card), l2Code);
    if (!sameLangRephrase && !markedText && savedTranslation) {
      setContextTranslation(null);
      return;
    }
    let cancelled = false;
    const fetchTranslation = async () => {
      try {
        const res = await fetcher(`${PYTHON_API_URL}/translate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            // Premark only full target occurrences; the server preserves
            // markers and caches by this corrected input, not the old substring.
            text: sameLangRephrase ? ctxText : markedText || ctxText.replace(/\*\*/g, ''),
            l1: baseCode(l1Lang.code),
            l2: l2Code,
            ...(sameLangRephrase ? { form: targetForm, rephrase_term: true } : {}),
          }),
        });
        if (cancelled) return;
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) {
          const translated = data?.translated_text ?? data?.translation ?? data?.text ?? null;
          setContextTranslation(!sameLangRephrase && !markedText && typeof translated === 'string' ? translated.replace(/\*\*/g, '') : translated);
          if (translated) {
            log('[srs] context-translation-loaded', {
              wordId: card.word.id,
              head: wordLabel(card.word),
              source: sameLangRephrase ? 'rephrase-api' : 'api',
              length: translated.length,
            });
          }
        }
      } catch { /* network error — silently ignore */ }
    };
    fetchTranslation();
    return () => { cancelled = true; };
  }, [showContextTranslation, sameLangRephrase, cards, currentIndex, l2Code, l1Lang.code, resolveSurfaceFor, ownerId, fetcher, translationFocused]);

  // ── Per-card L1 dictionary lookup (non-English L1 users) ──
  // The batched lookup returns English-only definitions for speed; on reveal,
  // fetch the L1-translated entry so the card back shows the user's language.
  useEffect(() => {
    // Also runs for spell/scrabble cards before the reveal: their card front
    // shows the entry's definitions, which must be in the learner's L1.
    if ((!showTabs && !isSpellLike) || l1Lang.code === 'en') return;
    const card = cards[currentIndex];
    if (!card) return;
    const sw = card.word;
    const form = firstLookupForm(sw);
    if (l1Entry?.id === card.word.id) return;

    const l2BaseForL1 = baseCode(l2Code);
    const cached = getL1CachedEntry(l2BaseForL1, l1Lang.code, sw.id);
    if (cached) {
      setL1Entry(cached);
      return;
    }

    // The first lookup form is often the inflected surface form (e.g.
    // 顰めらせられる), which the dictionary resolves to a different LLM entry
    // id than the saved word. Try every saved form/head until one matches the
    // exact saved id before giving up.
    const candidates = [
      ...new Set([
        form,
        ...(sw.forms ?? []),
        sw.head,
        sw.context?.form,
        ...(sw.instances ?? []).map((i) => i.form),
      ].filter((f): f is string => typeof f === 'string' && !!f && f !== '?')),
    ];

    let cancelled = false;
    (async () => {
      for (const candidate of candidates) {
        if (cancelled) return;
        const results = await lookupL1Text(candidate, l2Code, l1Lang.code).catch(() => []);
        // Only accept the exact saved entry — a text-lookup can return a
        // different entry (e.g. EDICT instead of the saved LLM entry) and
        // would make the bookmark read "not saved".
        const match = results.find((e) => isSameEntryId(sw.id, e.id, l2BaseForL1)) ?? null;
        if (match) {
          const normalized = match.id === sw.id ? match : { ...match, id: sw.id };
          setL1CachedEntry(l2BaseForL1, l1Lang.code, normalized);
          setL1Entry(normalized);
          const snapshot = createSavedEntrySnapshot(sw.id, l2BaseForL1, l1Lang.code, normalized);
          if (snapshot) rememberEntrySnapshot(l2Code, sw.id, snapshot);
          return;
        }
      }
      if (!cancelled) setL1Entry(null);
    })();
    return () => { cancelled = true; };
  }, [showTabs, isSpellLike, currentIndex, cards, l1Lang.code, l2Code, l1Entry?.id]);

  // ── Pre-tokenize + pre-lookup the next 3 cards' context sentence(s) ──
  const preWarmInstances = useMemo(() => {
    const result: Array<{ text: string; l2Code: string; l1Code: string }> = [];
    for (let i = 1; i <= 3; i++) {
      const card = cards[currentIndex + i];
      if (!card) break;
      const cardInstances = ((card.word as any).instances as Array<{ timestamp: number; form: string; context: SavedWordContext }> | undefined) ?? (
        card.word.context
          ? [{ timestamp: card.word.date ?? 0, form: card.word.forms?.[0] ?? '', context: card.word.context as unknown as SavedWordContext }]
          : []
      );
      for (const inst of cardInstances) {
        if (inst.context?.text) {
          result.push({ text: inst.context.text, l2Code, l1Code: l1Lang.code });
        }
      }
    }
    return result;
  }, [currentIndex, cards, l2Code, l1Lang.code]);

  // ── Pre-warm the current card's dictionary entry ──
  useEffect(() => {
    if (!wordForm) return;
    enqueueLookupWords(
      [{ text: wordForm, l2Code }],
      PYTHON_API_URL,
    );
  }, [currentIndex, l2Code, wordForm]);

  // ── Pre-warm tokenization + dictionary cache for upcoming cards ──
  useEffect(() => {
    for (const ctx of preWarmInstances) {
      // Step 1: pre-tokenize (populates the in-memory lemmatizeText cache)
      lemmatizeText(ctx.text, ctx.l2Code).then((tokens: LemmatizedToken[]) => {
        // Step 2: pre-lookup definitions for all unique lemmas
        const uniqueLemmas = [...new Set(
          tokens.flatMap(t => t.lemmas.map(l => l.lemma).filter(Boolean))
        )];
        if (uniqueLemmas.length > 0) {
          enqueueLookupWords(
            uniqueLemmas.map(text => ({ text, l2Code: ctx.l2Code })),
            PYTHON_API_URL,
          );
        }
      });
    }
  }, [preWarmInstances]);

  // ── Reset session state when language changes ──
  useEffect(() => {
    setJustCompleted(false);
    setCurrentIndex(0);
    undoRef.current = null;
    lastCardInfoRef.current = null;
    deckLoggedKeyRef.current = null;
    // The new language pair has its own deck: drop the previous snapshot and
    // re-derive it from the new language's live deck.
    setSessionDeck([]);
    advanceDeck();
  }, [l2Code, advanceDeck]);

  // ── Anki-style card counts (new / again / review) ──
  const langCardsForCounts = store.cards[l2Code] ?? {};
  const cardCounts = useMemo(
    () => fsrs.countDeckStates(l2SavedWords, langCardsForCounts, { dailyNewLimit: newCardLimit }),
    [l2SavedWords, langCardsForCounts, newCardLimit],
  );
  useEffect(() => {
    const budget = fsrs.getNewCardBudget(
      l2SavedWords,
      langCardsForCounts,
      newCardLimit,
      Date.now(),
      dayStartHour,
    );
    log('[srs] cardCounts', {
      l2: l2Code,
      ...cardCounts,
      dailyNewLimit,
      newCardLimit,
      isPro,
      dayStartHour,
      remaining: budget.remaining,
      savedWords: l2SavedWords.length,
      cards: Object.keys(langCardsForCounts).length,
    });
  }, [cardCounts, dailyNewLimit, newCardLimit, isPro, dayStartHour, l2Code, l2SavedWords, langCardsForCounts]);

  // ── Render states ──

/** True while the spell answer row is showing. It is rendered as a footer
   *  pinned above the software keyboard rather than inside the card's scroll
   *  view: the card region is as tall as the window, so content at the bottom
   *  of it (the answer row) ended up behind the keyboard with no scroll range
   *  left to reveal it (SPEC-066). */
  const spellAnswerPinned = effectiveMode === 'spell' && !showTabs && !spellSubmitted && testStartedAt !== null;

  // Diagnostic (SPEC-066 spell-input visibility): log when the pinned answer row
  // appears/disappears and what height the keyboard reports. The height is the
  // one value that cannot be inferred from a screenshot — a `0` here means the
  // keyboard metrics never arrived (KeyboardProvider missing, or a dev build
  // older than the library), which looks identical on screen to a layout that
  // is simply covered. Info-level, like every other `log()` on this screen.
  //
  // These two effects live here, above the early returns below, because hooks
  // must run in the same order on every render: declared after `if (isLoading)
  // return …` they were skipped while hydrating and ran once the deck loaded,
  // which React reports as "Rendered more hooks than during the previous
  // render" and which crashed the screen via the root error boundary.
  useEffect(() => {
    log('[srs-spell] answer row pinned', { pinned: spellAnswerPinned, mode: effectiveMode, testStartedAt: testStartedAt !== null });
  }, [spellAnswerPinned, effectiveMode, testStartedAt]);
  useEffect(() => {
    /**
     * Measure the answer row against the keyboard and log the clearance, so
     * "is the row actually above the keyboard?" is answered by a number rather
     * than by a screenshot. Runs shortly after the keyboard event because the
     * spacer is animated: `clearance >= 0` means the row's bottom edge is above
     * the keyboard's top edge. The clearance is computed from the library's
     * height *and* logged next to React Native's own keyboard height, because a
     * height that is itself short (an input-accessory or IME candidate bar left
     * out) would otherwise make this check pass while the row is still covered.
     */
    const measureClearance = (phase: string, keyboardHeightPx: number) => {
      spellFooterRef.current?.measureInWindow((_x, y, _w, h) => {
        const footerBottom = y + h;
        const keyboardTop = windowHeight - keyboardHeightPx;
        log('[srs-spell] answer row vs keyboard', {
          phase,
          keyboardHeight: Math.round(keyboardHeightPx),
          footerBottom: Math.round(footerBottom),
          keyboardTop: Math.round(keyboardTop),
          clearance: Math.round(keyboardTop - footerBottom),
        });
      });
    };
    const showSub = KeyboardEvents.addListener('keyboardWillShow', (e) => {
      log('[srs-spell] keyboard will show', { height: e.height });
      setTimeout(() => measureClearance('after-show', e.height), 450);
    });
    const hideSub = KeyboardEvents.addListener('keyboardDidHide', (e) => {
      log('[srs-spell] keyboard did hide', { height: e.height });
    });
    // Independent cross-check of the height the spacer is built from: React
    // Native's own keyboard frame. If these two disagree, the spacer is being
    // told the wrong height and the clearance above cannot be trusted.
    const rnShow = RNKeyboard.addListener('keyboardWillShow', (e) => {
      log('[srs-spell] RN keyboard height (cross-check)', {
        rnHeight: Math.round(e.endCoordinates.height),
      });
    });
    return () => {
      showSub.remove();
      hideSub.remove();
      rnShow.remove();
    };
  }, [windowHeight]);

  // `initializing` (the auto-init loop minting today's new cards) only gates
  // the loading state while there is NOTHING to show. It used to gate
  // unconditionally, so a background sync action that minted a card — or the
  // pull-merge that re-created one (SPEC-066 sync isolation) — replaced the
  // whole review surface with a spinner and unmounted the card the learner was
  // answering. New cards join the session deck when the learner advances.
  const isLoading = !settingsLoaded || !settingsCloudHydrated || !wordsLoaded || !srsLoaded
    || (initializing && cards.length === 0)
    // Same "nothing to show" guard for the level lookup: the deck is waiting
    // for today's new-card levels, and there is no card to display yet.
    || (!levelsReady && cards.length === 0)
    || Boolean(user && (!savedWordsCloudHydrated || !srsCloudHydrated));

  // ── Log the loaded review deck once per language ──
  useEffect(() => {
    const deckKey = `${l2Code}:${user?.id ?? 'anon'}`;
    if (isLoading || deckLoggedKeyRef.current === deckKey) return;
    deckLoggedKeyRef.current = deckKey;
    log('[srs] loaded', {
      l2: l2Code,
      savedWords: l2SavedWords.length,
      dueCards: cards.length,
      newCards: cardCounts.newCount,
      againCards: cardCounts.againCount,
      reviewCards: cardCounts.reviewCount,
    });
  }, [isLoading, l2Code, user?.id, l2SavedWords.length, cards.length, cardCounts]);

  if (isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator size="large" color={ICON_MUTED} />
      </View>
    );
  }

  // No saved words at all
  if (l2SavedWords.length === 0) {
    return (
      <View className="flex-1 items-center justify-center bg-background p-4">
        <BookOpen size={48} color={ICON_MUTED} style={{ marginBottom: 16 }} />
        <Text className="mb-2 text-xl font-semibold text-foreground">{t('msg.no_words_to_review')}</Text>
        <Text className="mb-4 text-center text-base text-muted-foreground max-w-md">
          {t('msg.save_words_to_build_deck')}
        </Text>
        <Button
          onPress={() => router.push('/(tabs)/(media)' as any)}
        >
          <Text className={buttonTextClass('default')}>
            {t('action.explore_videos')}
          </Text>
        </Button>
      </View>
    );
  }

  // Translated day words for the next-review label — Hermes has no
  // Intl.RelativeTimeFormat, so formatNextDueLabel cannot localize them itself.
  const dayWords = {
    today: t('time.today'),
    tomorrow: t('time.tomorrow'),
    yesterday: t('time.yesterday'),
  };

  // All done — same empty-due state whether entered directly or after grading.
  if (justCompleted || cards.length === 0) {
    const langCards: Record<string, SrsFields> = store.cards[l2Code] ?? {};
    const nextDue = Object.values(langCards)
      .filter((c) => c.due > Date.now())
      .sort((a, b) => a.due - b.due)[0];

    return (
      <View className="flex-1 items-center justify-center bg-background p-4">
        <CheckCircle2 size={48} color={ICON_SUCCESS} style={{ marginBottom: 16 }} />
        <Text className="mb-2 text-xl font-semibold text-foreground">{t('msg.all_done_for_now')}</Text>
        <Text className="max-w-xl text-center text-base text-muted-foreground">
          {t('msg.all_done_desc', {
            lineBreak: '\n',
            followUp: nextDue
              ? '\n' + t('msg.next_review_date', {
                  date: formatNextDueLabel(nextDue.due, l1Lang.code, new Date(), dayWords),
                })
              : '',
          })}
        </Text>
        <View className="mt-4 flex-row flex-wrap justify-center gap-3">
          <Button variant="outline" onPress={() => router.push('/(tabs)/(vocab)/saved-words')}>
            <Bookmark size={16} color={ICON_MUTED} />
            <Text className={buttonTextClass('outline')}>{t('title.saved_words')}</Text>
          </Button>
          <Button variant="outline" onPress={() => router.push('/(tabs)/(media)/dashboard')}>
            <LayoutDashboard size={16} color={ICON_MUTED} />
            <Text className={buttonTextClass('outline')}>{t('title.dashboard')}</Text>
          </Button>
        </View>
      </View>
    );
  }

  const currentCard = cards[currentIndex];
  if (!currentCard) return null;
  const currentCardState = fsrs.getCardState(currentCard.srs);

  const entry = l1Entry ?? fallbackEntry ?? currentEntry;
  /** One-line meaning aid for the spell/scrabble card front (SPEC-066): the
   *  entry's definitions, semicolon-joined, shown under the context translation
   *  (which those modes already show pre-test). Suppressed when L1 == L2 — the
   *  rephrase guard above exists so the target word never appears, and a
   *  definition written in the target language would break that. */
  const definitionLine = isSpellLike && !sameLangRephrase
    ? formatDefinitionList(entry?.definitions, l1Lang.code)
    : '';
  // The context sentence the spell answer is blanked from (resolved the same
  // way handleSpellSubmit does — latest instance context, else card context).
  const rawInstances = (currentCard.word as any).instances as Array<{ context: SavedWordContext }> | undefined;
  const lastContext = rawInstances && rawInstances.length
    ? rawInstances[rawInstances.length - 1]?.context
    : (currentCard.word.context as SavedWordContext | undefined);
  const spellContextText = lastContext?.text ?? '';
  /** Muted first-character hint for the spell-mode input (reading or answer),
   *  with its kind (phonetic vs orthographic) so the label matches the hint.
   *  Derived from the same `spellContextText` used to grade the answer. */
  const spellHintInfoValue = effectiveMode === 'spell'
    ? spellHintInfo(spellContextText, currentCard.word, wordForm, entry, l2Code, spellingSurface || undefined)
    : null;
  /** The char shown in the muted hint text. */
  const spellHint = spellHintInfoValue?.char ?? null;
  /** Muted type-over placeholder for the FIRST spell character box — only the
   *  orthographic (answer) hint, never a phonetic/reading hint (different
   *  script than the typed orthography in the kanji-surface case). */
  const spellPlaceholder = spellHintInfoValue?.kind === 'orthographic'
    ? spellHintInfoValue.char
    : null;
  /** Expected character count of the correct blanked word — drives the number of
   *  character boxes in the spell input (SPEC-066). Derived with the same
   *  `spellBlankText` logic used to grade the answer, so the box count matches
   *  the exact text the learner is asked to type. */
  const spellExpectedLen = effectiveMode === 'spell' && currentCard
    ? Array.from(
        spellingSurface
          || spellBlankText(spellContextText, currentCard.word, wordForm, entry, l2Code),
      ).length
    : 0;
  /** The correct scrabble answer — the scrabble mode derives its letter blocks
   *  (and shuffle) from this exact string, so the block count matches the
   *  spelling test. For a single-character answer this is the matched entry's
   *  phonetics (see scrabbleAnswerText); otherwise it is the blanked word. */
  const scrabbleAnswer = effectiveMode === 'scrabble' && currentCard
    ? scrabbleAnswerText(spellContextText, currentCard.word, wordForm, entry, l2Code, spellingSurface || undefined)
    : '';
  const savedWord = currentCard.word;
  const savedWordInstances = (savedWord as any).instances as Array<{ timestamp: number; form: string; context: SavedWordContext }> | undefined;
  const instances = (savedWordInstances ?? (savedWord.context ? [{ timestamp: savedWord.date ?? 0, form: savedWord.forms?.[0] ?? '', context: savedWord.context as unknown as SavedWordContext }] : []))
    // Old records store an empty default context instance — skip it so the
    // review card doesn't render a dead "…" trigger that copies nothing.
    .filter((inst) => !!inst.context?.text);
  // Multi-instance is a future feature (ADR-0006 / SPEC-066): render only the
  // latest context until the UI explicitly supports adding more instances.
  const displayInstance = instances[instances.length - 1] ?? null;
  const srs = currentCard.srs;
  // Keep later tests hidden until the preceding test has been answered; the
  // current (first unanswered) slot renders its own status below.
  const visibleTestSlots = testSlots.slice(0, testQuestionIndex + 1);

  // Review-mode native menu options (Mixed / Choose / Scrabble / Spell / Recall)
  // with icons.
  const MODE_OPTIONS = [
    { key: 'mixed' as const, label: t('review.mixed_mode'), Icon: Shuffle, sfSymbol: 'shuffle' },
    { key: 'choose' as const, label: t('review.choose_mode'), Icon: ListChecks, sfSymbol: 'checklist' },
    { key: 'scrabble' as const, label: t('review.scrabble_mode'), Icon: Blocks, sfSymbol: 'square.grid.2x2' },
    { key: 'spell' as const, label: t('review.spell_mode'), Icon: Keyboard, sfSymbol: 'keyboard' },
    { key: 'recall' as const, label: t('review.recall_mode'), Icon: Brain, sfSymbol: 'brain' },
  ];
  const currentMode = MODE_OPTIONS.find((m) => m.key === reviewMode) ?? MODE_OPTIONS[1]!;
  const CurrentModeIcon = currentMode.Icon;

  return (
    <PageContainer maxWidth="2xl">
      {/* Mode switch with card counts */}
      <View className="flex-row items-center justify-between px-4 py-4">
        <MenuView
          onPressAction={({ nativeEvent }) => changeReviewMode(nativeEvent.event as ReviewMode)}
          actions={MODE_OPTIONS.map((m) => ({
            id: m.key,
            title: m.label,
            // iOS shows SF Symbols in the native menu; Android uses drawable
            // resources (none here), so the icon is iOS-only — the trigger's
            // lucide icon still reflects the current mode on both platforms.
            ...(Platform.OS === 'ios' ? { image: m.sfSymbol } : {}),
            state: reviewMode === m.key ? ('on' as const) : ('off' as const),
          }))}
        >
          <Pressable className="flex-row items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
            <View className="flex-row items-center gap-2">
              <CurrentModeIcon size={16} color={ICON_PRIMARY} />
              <Text className="text-sm text-foreground">{currentMode.label}</Text>
            </View>
            <ChevronDown size={16} color={ICON_MUTED} />
          </Pressable>
        </MenuView>
        {/* Anki-style colored dots */}
        <View className="flex-row items-center gap-3">
          {cardCounts.newCount > 0 && (
            <View className="flex-row items-center gap-1">
              <View className="h-2 w-2 rounded-full bg-blue-500" />
              <Text className={`text-xs text-blue-600 ${currentCardState === 'new' ? 'underline' : ''}`}>{cardCounts.newCount}</Text>
            </View>
          )}
          {cardCounts.againCount > 0 && (
            <View className="flex-row items-center gap-1">
              <View className="h-2 w-2 rounded-full bg-red-500" />
              <Text className={`text-xs text-red-600 ${currentCardState === 'learning' || currentCardState === 'relearning' ? 'underline' : ''}`}>{cardCounts.againCount}</Text>
            </View>
          )}
          {cardCounts.reviewCount > 0 && (
            <View className="flex-row items-center gap-1">
              <View className="h-2 w-2 rounded-full bg-green-500" />
              <Text className={`text-xs text-green-600 ${currentCardState === 'review' ? 'underline' : ''}`}>{cardCounts.reviewCount}</Text>
            </View>
          )}
        </View>
      </View>

      {/* The card, the pinned answer row and the rating buttons share one
          column; `keyboardSpacerStyle` below closes the bottom of it with the
          keyboard's height while the keyboard is up, which lifts both bottom
          surfaces above the keyboard and shrinks the card to the space that is
          left. Deliberately not KeyboardAvoidingView — see the spacer's comment
          at the top of this screen for why its frame arithmetic came up short. */}
      <View style={{ flex: 1 }}>
      {/* Flashcard — only as tall as content, max height fills remaining space */}
      <View className="px-4 mb-2 flex-1">
        <View className={`max-h-full rounded-xl border border-border bg-card ${isSm ? 'p-8' : 'p-4'}`}>
          {/* The review card hosts spell/scrabble inputs. Without
              keyboardShouldPersistTaps the ScrollView swallows taps meant for
              the spell TextInput (no keyboard on tap) — every other
              text-input ScrollView in the app sets this (SPEC-066).

              The scrabble blocks need more than that: on iOS a JS-responder
              component inside a ScrollView can neither block the scroll
              (`onShouldBlockNativeResponder` is Android-only, and
              RCTScrollViewComponentView only honours a JS responder that is an
              ancestor of the scroll view) nor keep a gesture the scroll view has
              claimed. So the scroll view is declared here as a native gesture
              handler (`Gesture.Native()`, the PaginatedReader pattern) and the
              scrabble tiles block it; `cardScrollPinned` additionally disables
              scrolling outright for the duration of a block gesture. */}
          <GestureDetector gesture={cardScrollGesture}>
            <DemandScrollView keyboardShouldPersistTaps="handled" scrollEnabled={!cardScrollPinned}>
            {/* Context sentences — loop over saved word instances */}
          {instances.length === 0 ? (
            /* No saved context (e.g. word saved from dictionary search):
               show the headword itself so the reviewer knows what's being
               tested. */
            <View className="mb-3 rounded-lg bg-muted/50 p-3">
              <Text className="text-center text-2xl font-bold text-foreground">
                {wordForm}
              </Text>
            </View>
          ) : displayInstance && (
            <View className="mb-3">
              <TextActionMenu key={savedWord.id} text={displayInstance.context.text} l2Code={l2Code} l1Code={baseCode(l1Lang.code)}>
                <TokenizedText
                  text={displayInstance.context.text}
                  ctx={displayInstance.context}
                  l2Code={l2Code}
                  highlightTerms={Array.from(new Set(
                    [
                      displayInstance.form,
                      // The record's context.form is the exact surface saved
                      // (e.g. kana しかるべき) even when the instance form
                      // falls back to the head (然るべき) — the sentence
                      // contains the surface, so it must be matchable.
                      savedWord.context?.form ?? '',
                      ...(savedWord.forms ?? []),
                      savedWord.head ?? '',
                    ].filter((v): v is string => !!v),
                  ))}
                  highlightEntryIds={[savedWord.id]}
                  highlightSaved={false}
                  strictReviewHighlight
                  mode="normal"
                  phoneticsOnHighlight={showTabs}
                  // Spell/scrabble ask for the written form, not the meaning: the
                  // context translation is already shown pre-test by design, so the
                  // target's quick gloss joins it (behind the learner's quick-gloss
                  // setting) instead of waiting for the reveal.
                  quickGlossOnBlank={isSpellLike}
                  blankHighlighted={isSpellLike && !spellSubmitted}
                />
              </TextActionMenu>
              {showContextTranslation && (
                <>
                {sameLangRephrase ? (
                  contextTranslation ? (
                    // Same-language spell mode: a contextual rephrasing of the
                    // target word (server ensures the word itself never
                    // appears). Plain text — do not markdown-render or bold.
                    <View className="mt-2 border-t border-border pt-2">
                      <FootnoteText className="text-xs leading-relaxed text-muted-foreground">
                        {contextTranslation}
                      </FootnoteText>
                    </View>
                  ) : null
                ) : (displayInstance.context.translation || contextTranslation) ? (
                  <View className="mt-2 border-t border-border pt-2">
                    {!contextTranslation && displayInstance.context.translation ? (
                      <FootnoteText className="text-xs leading-relaxed text-muted-foreground">
                        {displayInstance.context.translation.replace(/\*\*/g, '')}
                      </FootnoteText>
                    ) : (
                      <ReviewTranslationMarkdown text={contextTranslation ?? ''} />
                    )}
                  </View>
                ) : null}
                {definitionLine ? (
                  <Text className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {definitionLine}
                  </Text>
                ) : null}
                </>
              )}
              <SavedWordSource review context={displayInstance.context} date={displayInstance.timestamp ?? savedWord.date} locale={baseCode(l1Lang.code)} />
            </View>
          )}

          {/* SRS info (compact) */}
          <Text className="mb-4 text-center text-xs text-muted-foreground">
            {srs.reps === 0 ? t('review.srs_new') : t('review.srs_review',{count:srs.reps})}
            {srs.reps > 0 && srs.rating ? (
              <>{' · '}{Number.isFinite(srs.lastReview)&&srs.lastReview>0
                ? renderTaggedText(t('review.srs_last_rated_at',{date:formatLastReviewedElapsed(srs.lastReview,(key,values)=>t(key,values)),rating:t(`review.${srs.rating}`)}),{mark:chunks=><Text style={{color:RATING_ICON_COLORS[srs.rating!]}}>{chunks}</Text>})
                : renderTaggedText(t('review.srs_last_rating',{rating:t(`review.${srs.rating}`)}),{mark:chunks=><Text style={{color:RATING_ICON_COLORS[srs.rating!]}}>{chunks}</Text>})}</>
            ) : srs.reps > 0 && Number.isFinite(srs.lastReview) && srs.lastReview>0 ? (
              <>{' · '}{t('review.srs_last_reviewed',{date:formatLastReviewedElapsed(srs.lastReview,(key,values)=>t(key,values))})}</>
            ) : null}
          </Text>

          {/* Test progress bar: counts down T = 10 s × totalTests once the
              session starts. Blue while more than 5 s × totalTests remain,
              green otherwise (SPEC-066). */}
          {((effectiveMode === 'choose' && testStartedAt !== null && !rated)
            || (isSpellLike && testStartedAt !== null && !rated && !spellSubmitted)) && (
            <View className="mt-2 w-full">
              <View className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <View
                  className={`h-full rounded-full ${testBarBlue ? 'bg-blue-500' : 'bg-green-500'}`}
                  style={{ width: `${testProgressPct}%` }}
                />
              </View>
            </View>
          )}

          {/* Test results stay on screen; each answered question is followed
              by the next. Questions are generated one at a time through the
              shared manager — a failing test shows its own error + retry +
              diagnostic and never blocks the other test's loading. */}
          {effectiveMode === 'choose' && testSlots.length > 0 ? (
            <View className="mt-2 gap-5" onStartShouldSetResponder={() => true}>
              {visibleTestSlots.map((slot, slotIndex) => {
                const result = testAnswers[slotIndex];
                const isCurrent = slotIndex === testQuestionIndex;
                if (slot.status === 'ready' && slot.question) {
                  return (
                    <View key={`${slot.kind}-${slotIndex}`} className="gap-2 border-t border-border pt-4 first:border-t-0 first:pt-0">
                      <View className="gap-1">
                        <Text className="text-base leading-relaxed font-medium text-foreground">{displaySrsQuestionPrompt(slot.question, displayInstance?.context.text, surfaceFormOf(savedWord, wordForm), t('review.test_definition_prompt'))}</Text>
                        {/* Explicit per-test regeneration: the user can replace a
                            problematic definition or pronunciation test on its
                            own (disabled while another regeneration is in
                            flight or after rating). */}
                        <Pressable
                          onPress={() => handleRegenerateTest(slot.kind)}
                          disabled={rated || regeneratingKind !== null}
                          accessibilityRole="button"
                          accessibilityLabel={t('review.regenerate_question')}
                          className={`self-end max-w-full flex-row items-center gap-1 rounded-md px-2 py-1 active:bg-muted ${rated || regeneratingKind !== null ? 'opacity-40' : ''}`}
                        >
                          {regeneratingKind === slot.kind ? (
                            <ActivityIndicator size="small" color={ICON_MUTED} />
                          ) : (
                            <RefreshCw size={12} color={ICON_MUTED} />
                          )}
                          <Text className="shrink text-right text-xs font-medium text-muted-foreground">{t('review.regenerate_question')}</Text>
                        </Pressable>
                      </View>
                      {slot.question.choices.map((choice, index) => {
                        const isSelected = result?.answer === choice;
                        const isCorrectChoice = Boolean(result) && choice === slot.question!.correctAnswer;
                        const choiceClass = result
                          ? isCorrectChoice ? 'border-green-500 bg-green-500/10' : isSelected ? 'border-destructive bg-destructive/10' : 'border-border bg-background opacity-60'
                          : 'border-border bg-background';
                        return (
                          <Pressable key={`${choice}-${index}`} onPress={() => handleTestAnswer(choice)} disabled={Boolean(result) || !isCurrent} className={`rounded-lg border p-3 ${choiceClass}`}>
                            <Text className="text-foreground"><Text className="font-semibold">{String.fromCharCode(97 + index)}. </Text>{choice}</Text>
                          </Pressable>
                        );
                      })}
                      {result && <Text className={`text-sm font-semibold ${result.correct ? 'text-green-600' : 'text-destructive'}`}>{result.correct ? t('review.answer_correct') : t('review.answer_incorrect')}</Text>}
                    </View>
                  );
                }
                if (slot.status === 'loading') {
                  return (
                    <View key={`${slot.kind}-${slotIndex}`} className="flex-row items-center gap-2 border-t border-border pt-4 first:border-t-0 first:pt-0">
                      <ActivityIndicator size="small" color={ICON_MUTED} />
                      <Text className="text-sm text-muted-foreground">{t('review.loading_test')}</Text>
                    </View>
                  );
                }
                if (slot.status === 'retrying') {
                  return (
                    <View key={`${slot.kind}-${slotIndex}`} className="flex-row items-center gap-2 border-t border-border pt-4 first:border-t-0 first:pt-0">
                      <ActivityIndicator size="small" color={ICON_MUTED} />
                      <Text className="text-sm text-muted-foreground">{t('review.trying_again')}</Text>
                    </View>
                  );
                }
                if (slot.status === 'skipped') {
                  return (
                    <View key={`${slot.kind}-${slotIndex}`} className="border-t border-border pt-4 first:border-t-0 first:pt-0">
                      <Text className="text-xs font-medium text-muted-foreground">{t('review.test_skipped')}</Text>
                    </View>
                  );
                }
                // Terminal error: generic message + retry / skip buttons row,
                // then the Diagnostic disclosure as its own full-width row below.
                return (
                  <View key={`${slot.kind}-${slotIndex}`} className="border-t border-border pt-4 first:border-t-0 first:pt-0">
                    <View className="rounded-lg border border-destructive/40 bg-destructive/10 p-3">
                      <Text className="text-sm text-destructive">{t('review.test_error')}</Text>
                      <View className="mt-2 flex-row items-center gap-4">
                        <Button onPress={() => handleRegenerateTest(slot.kind)} variant="outline" size="sm">
                          <Text className={buttonTextClass('outline')}>{t('action.try_again')}</Text>
                        </Button>
                        <Button onPress={() => handleSkipTest(slot.kind)} variant="outline" size="sm">
                          <Text className={buttonTextClass('outline')}>{t('action.skip')}</Text>
                        </Button>
                      </View>
                      <View className="mt-1 w-full">
                        <DiagnosticButton diagnostic={slot.diagnostic} />
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          ) : effectiveMode === 'choose' ? (
            <Button onPress={handleReveal} variant="outline" size="sm" className="mb-2">
              <Text className={buttonTextClass('outline')}>{t('review.start_test')}</Text>
            </Button>
          ) : isSpellLike && !showTabs && !spellSubmitted ? (
            testStartedAt === null ? (
              scrabbleEntryPending ? (
                // The phonetics for a single-char scrabble answer come from the
                // matched entry, which is still being looked up — wait for it.
                <View className="mb-2 items-center justify-center py-4">
                  <ActivityIndicator size="small" color={ICON_MUTED} />
                </View>
              ) : (
                <Button onPress={handleReveal} variant="outline" size="sm" className="mb-2">
                  <Text className={buttonTextClass('outline')}>{t('review.start_test')}</Text>
                </Button>
              )
            ) : effectiveMode === 'spell' ? (
              // The spell answer row is deliberately NOT rendered inside the
              // card: it is pinned above the keyboard as the footer below, so
              // no amount of context text can push it out of reach.
              null
            ) : (
              // Scrabble: no hint, no submit button — filling the last slot
              // auto-submits (the component calls handleScrabbleSubmit).
              <View className="mt-2 w-full gap-2">
                <Text className="text-center text-sm font-medium text-foreground">{t('review.scrabble_prompt')}</Text>
                <ScrabbleCharInput
                  key={`scrabble-${scrabbleAnswer}-${spellArrange}`}
                  answer={scrabbleAnswer}
                  onSubmit={(arranged) => void handleScrabbleSubmit(arranged)}
                  label={t('review.scrabble_prompt')}
                  keyboardEnabled={supportsScrabbleKeyboard(l2Code)}
                />
              </View>
            )
          ) : !showTabs && effectiveMode === 'recall' ? (
            <Button onPress={handleReveal} variant="outline" size="sm" className="mb-2">
              <Text className={buttonTextClass('outline')}>{t('review.show_definition')}</Text>
            </Button>
          ) : null}

          {isSpellLike && spellSubmitted && spellResult && (
            <View className="mt-2 w-full gap-1">
              <Text className={`text-sm font-semibold ${spellResult.correct ? 'text-green-600' : 'text-destructive'}`}>
                {spellResult.correct ? t('review.answer_correct') : t('review.answer_incorrect')}
              </Text>
              {!spellResult.correct && (
                <>
                  <Text className="text-sm text-muted-foreground">{t('review.spell_your_answer', { answer: spellResult.submitted })}</Text>
                  <Text className="text-sm text-muted-foreground">{t('review.spell_correct_answer', { answer: spellResult.answer })}</Text>
                  <Pressable
                    onPress={handleMarkCorrect}
                    className="mt-1 self-start rounded-md border border-border px-2 py-1"
                    accessibilityRole="button"
                    accessibilityLabel={t('review.mark_correct')}
                  >
                    <Text className="text-xs font-medium text-muted-foreground">{t('review.mark_correct')}</Text>
                  </Pressable>
                </>
              )}
            </View>
          )}

          {showTabs && (
            <View className="mb-2">
              {entry ? (
                <>
                {(recoveredEntryId === currentCard.word.id || savedSnapshot?.recovered) && (
                  <Text className="text-xs text-muted-foreground">{t('review.recovered_definition')}</Text>
                )}
                {entry === savedSnapshot?.entry && savedSnapshot.l1 !== l1Lang.code && (
                  <Text className="text-xs text-muted-foreground">{savedSnapshot.l1.toUpperCase()}</Text>
                )}
                <DictionaryEntryTabs
                  entry={entry}
                  showDefinitionTab
                  embedded
                  l2Code={l2Lang.code}
                  saveContext={displayInstance?.context}
                  contextText={displayInstance?.context?.text}
                  contextForm={displayInstance?.form || wordForm}
                />
                </>
              ) : offlineEntryLookupDone[currentCard.word.id] ? (
                <View className="items-center justify-center py-8">
                  <Text className="text-sm text-muted-foreground">{dictAvailable === false ? t('msg.offline_dictionary_required') : t('msg.no_definition_offline')}</Text>
                  <Button variant="secondary" size="sm" className="mt-2 gap-1.5"
                    accessibilityLabel={t('action.remove_from_saved')}
                    onPress={() => void removeWord(l2Code, currentCard.word.id)}>
                    <SavedWordBookmark saved size={16} tone="secondaryForeground" />
                    <Text className={buttonTextClass('secondary')}>{t('label.saved')}</Text>
                  </Button>
                </View>
              ) : (
                <View className="items-center justify-center py-8"><ActivityIndicator size="small" color={ICON_MUTED} /></View>
              )}
            </View>
          )}

          </DemandScrollView>
          </GestureDetector>
        </View>
      </View>

      {/* Spell answer row — pinned above the software keyboard (SPEC-066). It is
          a sibling of the card rather than part of its scroll content, so it is
          always visible however long the context is: the card scrolls
          independently in the space above it. Same visual language as the card
          so it reads as the bottom of the same flashcard. */}
      {spellAnswerPinned && (
        <View ref={spellFooterRef} className="mx-4 mb-2 rounded-xl border border-border bg-card p-3">
          <View className="w-full gap-2">
            <Text className="text-center text-sm font-medium text-foreground">{t('review.spell_prompt')}</Text>
            <SpellCharInput
              value={spellText}
              onChange={setSpellText}
              expectedLength={spellExpectedLen}
              autoFocus
              label={t('review.spell_prompt')}
              firstCharPlaceholder={spellPlaceholder ?? undefined}
            />
            <View className="w-full items-center">
              <Button onPress={handleSpellSubmit} disabled={!spellText.trim()} variant="default" className="w-full" style={{ maxWidth: 384 }}>
                <Text className={buttonTextClass('default')}>{t('review.submit')}</Text>
              </Button>
            </View>
            {spellHint && spellHintInfoValue && (
              <Text className="text-center text-xs text-muted-foreground">
                {t(
                  spellHintInfoValue.kind === 'phonetic'
                    ? 'review.spell_hint_phonetic'
                    : 'review.spell_hint_orthographic',
                  { char: spellHint },
                )}
              </Text>
            )}
          </View>
        </View>
      )}

      {/* Rating buttons — pinned to bottom with safe area.
          Only shown once the card back is revealed (web parity, SPEC-066):
          recall mode reveals via Show Definition; test mode reveals after the
          final question is answered.
          Rating is never gated by plan: SRS review is a free feature, and the
          free tier's only limit is how many NEW cards a deck may introduce per
          day (ADR-0034 D4, revised 2026-09-16). */}
      {!rated && showTabs && (
        <View className="px-4" style={{ paddingBottom: insets.bottom + 8 }}>
          <View className="flex-row gap-2">
            {RATING_LABELS.map((r) => {
              // Keep the recommendation emphasized, not exclusive.
              const ratingDimmed = !!suggestedRating && r.key !== suggestedRating;
              return (
                <Pressable
                  key={r.key}
                  testID={`review-rating-${r.key}`}
                  accessibilityRole="button"
                  onPress={() => requestRating(r.key)}
                  className="flex-1 items-center rounded-lg py-3"
                  style={{ backgroundColor: RATING_ICON_COLORS[r.key], opacity: ratingDimmed ? 0.5 : 1 }}
                >
                  <Text className="text-center text-sm font-bold text-white">{r.label}</Text>
                  <Text className="mt-0.5 text-center text-xs text-white/70">{currentCard ? nextReviewShortLabelFor(currentCard, r.key) : ''}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}
      {/* SPEC-133 B4 — cross-surface hand-off at the very bottom of the live
          review flow, below the card and its dictionary tabs. The sign-in,
          no-saved-words, all-done and no-due-cards states return earlier, so
          it never appears there. */}
      <Pressable
        onPress={() => void Linking.openURL(webReviewUrl)}
        className="px-4 pt-2"
        accessibilityRole="link"
        accessibilityLabel={t('promo.review_continue_web')}
      >
        <Text className="text-center text-xs text-muted-foreground">
          {renderTaggedText(t('promo.review_continue_web'), {
            web: (chunks) => <Text className="underline">{chunks}</Text>,
          })}
        </Text>
      </Pressable>

      {/* The keyboard's height, as a spacer: this is what lifts the answer row
          and the rating buttons above the keyboard and shrinks the card. It
          sits behind the keyboard while it is up, and collapses to 0 when the
          keyboard closes, so the closed layout is untouched. */}
      <Animated.View style={keyboardSpacerStyle} />
      </View>
    </PageContainer>
  );
}
