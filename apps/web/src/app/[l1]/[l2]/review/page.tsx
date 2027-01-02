'use client';
import { ReviewConnection, ReviewPanels, type Panels } from '@/lib/review-bridge';
import { practiceExpiry, reviewPilot as localReviewPilot, ownerHistory as localOwnerHistory, ownerWrites as localOwnerWrites, ownerStudy as localOwnerStudy, ownerAI as localOwnerAI, isWritableFixtureOwner, publicReviewMcp } from '@/lib/review-pilot';
import { useSpeech } from '@/hooks/use-speech';
import { confirmedChoice, createReviewVoice, reviewTask, questionStep } from '@/lib/review-voice';
import { useHostedReviewSession } from '@/lib/hosted-review-session';
import { GuardedReviewSession } from '@/lib/guarded-review-session';
import { isInflectable } from '@langplayer/shared';
import { languageName } from "@/lib/language-data";
import { buildExplainBlockPrompt, buildFallbackTestQuestion, impliesNoInflection } from '@langplayer/utils';
import { useReviewDetail } from '@/lib/review-detail';
import { useReviewLevel } from '@/lib/review-level';
import { pairedReviewInteraction, useStudySurface } from '@/lib/study-time';

import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { StudyDisplay } from '@/components/review/study-display';
import { useSession } from 'next-auth/react';
import { useLanguage } from '@/providers/language-provider';
import { useSavedWordsContext } from '@/providers/saved-words-provider';
import { useSrs } from '@/providers/srs-provider';
import {
  fsrs,
  baseCode,
  effectiveDailyNewLimit,
  formatNextDueLabel,
  formatLastReviewedElapsed,
  getNextReviewInterval,
  dayKey,
  msUntilNextDay,
  deviceTimezone,
  newRatingId,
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
import { copyText } from '@/lib/clipboard';
import { useEntryCache, useEntryByIdCache } from '@langplayer/utils/src/use-entry-cache';
import {
  getCachedEntries,
  getCachedEntryById,
  setCachedEntryById,
  enqueueLookupWords,
  getL1CachedEntry,
  setL1CachedEntry,
} from '@langplayer/utils';
import { lookupL1Text } from '@/lib/l1-lookup';
import { enqueueLemmatize } from '@/lib/lemmatize-queue';
import { toTraditional, toSimplified } from '@/lib/chinese-script';
import { clampTranslationSize } from '@/lib/reader-text-size';
import {
  decomposeWordId,
  isSameEntryId,
  createSavedEntrySnapshot,
  resolveSavedEntrySnapshot,
  type SrsFields,
  type DictionaryEntry,
  type SavedLexicalItemRecord,
} from '@langplayer/shared';
import { useSettingsContext } from '@/providers/settings-provider';
import { useSubscriptionContext } from '@/providers/subscription-provider';
import { buildEntryRoute } from '@/lib/entry-route';
import { authenticatedTranslationFetch } from '@/lib/authenticated-fetch';
import { PYTHON_API_URL } from '@/lib/api-url';
import { Button, buttonVariants } from '@/components/ui/button';
import { TokenizedText } from '@/components/tokenized-text';
import { TextActionMenu } from '@/components/text-action-menu';
import { TranslationSkeleton } from '@/components/ui/translation-skeleton';
import { DictionaryEntryTabs } from '@/components/dictionary-entry-tabs';
import { SavedWordBookmark } from '@/components/dictionary/saved-word-bookmark';
import { SavedWordSource } from '@/components/saved-word-source';
import { SpellCharInput } from '@/components/review/spell-char-input';
import { ScrabbleCharInput } from '@/components/review/scrabble-char-input';
import { useT } from '@/hooks/use-t';
import { useRatingLabels } from '@/components/review/rating-labels';
import { useNewCardLevels } from '@/hooks/use-new-card-levels';
import { log, logwarn } from '@/lib/logger';
import { toast } from 'sonner';
import ReactMarkdown from 'react-markdown';
import {
  Loader2,
  ArrowLeft,
  Bookmark,
  LayoutDashboard,
  CheckCircle2,
  BookOpen,
  RefreshCw,
  Brain,
  ListChecks,
  Keyboard,
  Shuffle,
  Blocks,
  Copy,
  Check,
} from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type Rating = 'again' | 'hard' | 'good' | 'easy';

type TestAnswer = { answer: string; correct: boolean; score: 1 | 2 | 3 | 4; responseTimeMs?: number | null };
function totalMeasuredResponseTime(answers: TestAnswer[], expected: number): number | null {
  const times = answers.filter(Boolean).map(answer => answer.responseTimeMs);
  return times.length === expected && expected > 0 && times.every(t => typeof t === 'number')
    ? times.reduce<number>((sum, t) => sum + (t ?? 0), 0) : null;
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
    const ok = await copyText(diagnosticText);
    if (!ok) {
      log('[SRS Test] diagnostic copy failed', { kind: diagnostic.kind });
      return;
    }
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 1500);
    log('[SRS Test] diagnostic copied', { kind: diagnostic.kind });
  };
  return (
    <div className="w-full">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="text-[10px] font-medium text-muted-foreground underline underline-offset-2 hover:text-highlight-foreground"
        >
          {t('review.diagnostic')}
        </button>
        {open && (
          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label={copied ? t('label.copied') : t('action.copy')}
            className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground underline underline-offset-2 hover:text-highlight-foreground"
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? t('label.copied') : t('action.copy')}</span>
          </button>
        )}
      </div>
      {open && (
        <pre className="mt-1 max-h-48 w-full overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-2 text-[10px] leading-relaxed text-muted-foreground">
          {diagnosticText}
        </pre>
      )}
    </div>
  );
}

type SuggestionEvidence = { basis: 'correctness-only' | 'measured-response-time' | 'learner-override'; responseTimeMs?: number };
type AnswerPresentation = ReviewAnswerPresentation<TestSlot, TestAnswer, SuggestionEvidence>;
type AnswerSnapshot = ReviewAnswerSnapshot<AnswerPresentation>;

/** State saved before a rating, so the user can undo it. */
interface UndoState {
  presentation: AnswerSnapshot;
  wordId: string;
  prevSrs: SrsFields;
  wasLastCard: boolean;
  /** Client id of the rating being undone, so the backend voids its cap slot. */
  ratingId?: string;
}


interface ReviewCard {
  word: SavedLexicalItemRecord;
  srs: SrsFields;
  entry: DictionaryEntry | null;
}

/** First real dictionary-lookup form for a saved word (skips legacy "?"). */
function firstLookupForm(word: SavedLexicalItemRecord): string {
  const candidates = [
    ...(word.forms ?? []),
    word.context?.form,
    ...(word.instances ?? []).map((i) => i.form),
  ];
  return candidates.find((f) => typeof f === 'string' && f && f !== '?') ?? word.id;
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

export default function ReviewPage() {
  return <Suspense><ReviewDestination /></Suspense>;
}

function ReviewDestination() {
  const params = useSearchParams();
  // Never start the independent deck, reconciliation, prefetch or scheduler in display mode.
  return params.get('study') === 'display' ? <StudyDisplay /> : <IndependentReview />;
}

function IndependentReview() {
  const [reviewForeground,setReviewForeground]=useState(false);
  useEffect(()=>{
    const sync=()=>setReviewForeground(!document.hidden&&document.hasFocus());
    sync();document.addEventListener('visibilitychange',sync);window.addEventListener('focus',sync);window.addEventListener('blur',sync);
    return()=>{document.removeEventListener('visibilitychange',sync);window.removeEventListener('focus',sync);window.removeEventListener('blur',sync);};
  },[]);
  const { data: session, status } = useSession();
  const translationOwner=status==='authenticated'&&session?.user?.id&&(session.user as {accessToken?:string}).accessToken?String(session.user.id):null;
  const { l1, l2 } = useLanguage();
  const { savedWords, loaded: wordsLoaded, cloudHydrated, getPendingPutWordIds, rememberEntrySnapshot, removeSavedWord } = useSavedWordsContext();
  const { store, loaded: srsLoaded, cloudHydrated: srsCloudHydrated, updateCard, adoptGuardedReceipt, pruneOrphans, reconcileOrphans } = useSrs();
  const { loaded: settingsLoaded, cloudHydrated: settingsCloudHydrated, tokenizedText, review: { dailyNewLimit: dailyLimit, dayStartHour } } = useSettingsContext();
  const srsCardMeta = useMemo(
    () => ({ timezone: deviceTimezone(), dayStartHour }),
    [dayStartHour],
  );
  const { isPro } = useSubscriptionContext();
  // Free users may not introduce more than the free daily allowance of new
  // cards (ADR-0034 D4, revised 2026-09-16). Reviewing cards already in the
  // deck is never limited, so this only bounds the blue deck.
  const newCardLimit = effectiveDailyNewLimit(dailyLimit, isPro);
  const t = useT();
  const router = useRouter();
  const RATING_LABELS = useRatingLabels();
  const hosted = useHostedReviewSession();
  const hostedActive = !!(publicReviewMcp && hosted?.connected && hosted.ownerId === session?.user?.id && hosted.l1 === l1.code && hosted.l2 === l2.code);
  const reviewPilot = localReviewPilot || hostedActive;
  const ownerHistory = localOwnerHistory || hostedActive;
  const ownerWrites = localOwnerWrites || (hostedActive && !!hosted?.allowWrites);
  const ownerStudy = localOwnerStudy || hostedActive;
  const ownerAI = localOwnerAI || hostedActive;
  const latestPilot = useRef(reviewPilot);
  latestPilot.current = reviewPilot;

  const panels = useRef<Panels>({}).current;
  const writable = isWritableFixtureOwner(session?.user?.email) || (ownerWrites && !!translationOwner);
  const guardedScope = JSON.stringify([session?.user?.id, l1.code, l2.code]);
  const scopedGuard = useRef<{ scope: string; guard: GuardedReviewSession } | null>(null);
  if (scopedGuard.current?.scope !== guardedScope) scopedGuard.current = { scope: guardedScope, guard: new GuardedReviewSession() };
  const guard = scopedGuard.current.guard;
  const guardedScopeRef = useRef(guardedScope);
  guardedScopeRef.current = guardedScope;
  type GuardedTurn = { scope: string; index: number; wordId: string; presentation: AnswerSnapshot; deck: Omit<ReviewCard,'entry'>[] };
  const guardedTurn = useRef<GuardedTurn | null>(null);
  const priorGuardedTurn = useRef<GuardedTurn | null>(null);
  const guardedBusy = guard.busy || !!guard.pending;
  const guardActionRef = useRef<(kind: 'rate' | 'undo' | 'resolve', rating?: Rating) => Promise<boolean>>(async () => false);
  const [pilotTab, setPilotTab] = useState('word');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [showDefinition, setShowDefinition] = useState(false);
  const ownerModeStorageKey = localOwnerHistory && session?.user?.id ? `lp:mcp-owner-review-mode:${session.user.id}` : null;
  const ownerModeStorageKeyRef = useRef(ownerModeStorageKey);
  ownerModeStorageKeyRef.current = ownerModeStorageKey;
  const [reviewMode, setReviewMode] = useState<ReviewMode>(() => {
    if (localReviewPilot) return localOwnerHistory ? 'mixed' : 'recall';
    if (typeof window === 'undefined') return 'mixed';
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem('lp:srs-review-mode');
    } catch {
      // A throwing `localStorage` used to break the whole render: fall back to
      // the default mode instead.
      return 'mixed';
    }
    // Migrate the pre-rename 'test' value to 'choose'.
    if (stored === 'test' || stored === 'choose') return 'choose';
    if (stored === 'scrabble') return 'scrabble';
    if (stored === 'spell') return 'spell';
    if (stored === 'recall') return 'recall';
    // Unset (or already 'mixed') → default to mixed mode.
    return 'mixed';
  });
  useEffect(() => {
    if (!ownerModeStorageKey) return;
    try {
      const mode = window.localStorage.getItem(ownerModeStorageKey);
      setReviewMode(mode === 'test' ? 'choose' : mode === 'choose' || mode === 'recall' || mode === 'spell' || mode === 'scrabble' ? mode : 'mixed');
    } catch { setReviewMode('mixed'); }
  }, [ownerModeStorageKey]);
  /** Generation session id — bumped whenever the current test is invalidated
   *  (mode switch, card change, rating, remove), so stale async results from
   *  the shared manager never land on the wrong card. */
  const testRequestVersionRef = useRef(0);
  const testIntentRef=useRef<{key:string;version:number}|null>(null);
  /** Wall-clock start of the current test (for the 10s/test slow + 5s/test fast
   *  time adjustments in scoreTestResult). Set when a test begins, NOT reset per
   *  question. */
  const testSessionStartRef = useRef(0);

  const changeReviewMode = useCallback((mode: ReviewMode, persist = true) => {
    if (scopedGuard.current?.guard.busy || scopedGuard.current?.guard.pending) return;
    testRequestVersionRef.current += 1;
    setReviewMode(mode);
    setSuggestedRating(null);
    if (latestPilot.current) { setPilotTab('word'); setTestQuestionIndex(0); setTestAnswered(false); setTestScores([]); }
    try {
      if (persist && !localReviewPilot) window.localStorage.setItem('lp:srs-review-mode', mode);
      else if (persist && ownerModeStorageKeyRef.current) window.localStorage.setItem(ownerModeStorageKeyRef.current, mode);
    } catch {
      // Preference only — the mode still applies for this session.
    }
    setTestSlots([]);
    setTestAnswers([]);
    setTestStartedAt(null);
    testSessionStartRef.current = 0;
    setShowDefinition(false);
    setRegeneratingKind(null);
    setSpellText('');
    setSpellArrange(0);
    setSpellSubmitted(false);
    setSpellResult(null);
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
  /** Which test question kind is currently being regenerated (spinner state). */
  const [regeneratingKind, setRegeneratingKind] = useState<TestQuestionKind | null>(null);
  /** "Now" tick for the progress-bar countdown while a test session runs. */
  const [testNow, setTestNow] = useState(0);
  const [suggestedRating, setSuggestedRating] = useState<Rating | null>(null);
  const [suggestionEvidence, setSuggestionEvidence] = useState<SuggestionEvidence>({ basis: 'correctness-only' });
  const [rated, setRated] = useState(false);
  const [initializing, setInitializing] = useState(false);
  /** True when the user just finished reviewing the last due card. */
  const [projection, setProjection] = useState<{rating:string; due:unknown} | null>(null);
  const [practiceDone,setPracticeDone] = useState(false);
  const [justCompleted, setJustCompleted] = useState(false);
  /** Auto-translated context text (fetched on-demand when no saved translation exists). */
  const [rawContextTranslation, setContextTranslation] = useState<string | null>(null);
  const [contextTranslationOwner,setContextTranslationOwner]=useState(translationOwner);
  const contextTranslation=translationOwner&&contextTranslationOwner===translationOwner?rawContextTranslation:null;
  /** True while the context translation above is being fetched. */
  const [contextTranslating, setContextTranslating] = useState(false);
  /** Tokenized current-card context, used to resolve the true blanked surface
   *  when the record carries only lemma forms (SPEC-066). */
  const [currentTokensForCard, setCurrentTokensForCard] = useState<Array<{ text: string; lemmas?: Array<{ lemma?: string }> }> | null>(null);
  /** Per-card L1-translated dictionary entry (fetched on reveal for non-English L1 users).
   *  Batch lookup returns English-only definitions for speed; this provides the
   *  translated version when the user actually interacts with a card. */
  const [resolvedL1Entry, setL1Entry] = useState<DictionaryEntry | null>(null);
  /** Exact saved entry resolved through a text lookup. */
  const [resolvedFallbackEntry, setFallbackEntry] = useState<DictionaryEntry | null>(null);
  const [recoveredEntryId, setRecoveredEntryId] = useState<string | null>(null);
  /** True while the exact saved entry is being fetched for the back side. */
  const [exactEntryLoading, setExactEntryLoading] = useState<Record<string, boolean>>({});
  /** Track the current card's word ID to detect unsave-triggered card changes. */
  const lastCardIdRef = useRef<string | null>(null);
  /** Previous card SRS state saved before a rating, used by the Undo action. */
  const undoRef = useRef<UndoState | null>(null);
  const pendingAnswerRestore = useRef<AnswerSnapshot | null>(null);
  const answerPresentation = useRef<AnswerPresentation>(null!);
  answerPresentation.current = { mode: reviewMode, slots: testSlots, answers: testAnswers, questionIndex: testQuestionIndex, answered: testAnswered,
    selected: testSelectedAnswer, correct: testAnswerCorrect, scores: testScores, spellText, spellSubmitted, spellResult, suggestedRating, evidence: suggestionEvidence };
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
    setSuggestionEvidence(state.evidence);
    setTestStartedAt(null);
    setRegeneratingKind(null);
    setShowDefinition(true);
  }, []);
  useEffect(() => {
    undoRef.current = null;
    pendingAnswerRestore.current = null;
  }, [guardedScope]);
  /** Toast ID of the most recent rating toast, so undo can dismiss it. */
  const ratingToastIdRef = useRef<string | number | null>(null);
  const [day, setDay] = useState(() => dayKey(Date.now(), dayStartHour));

  useEffect(() => {
    const timer = setTimeout(() => {
      setDay(dayKey(Date.now(), dayStartHour));
    }, msUntilNextDay(Date.now(), dayStartHour));
    return () => clearTimeout(timer);
  }, [day, dayStartHour]);

  // The server refuses a write only when it would ADD a card beyond the free
  // tier's daily new-card allowance — reviewing a card already in the deck is
  // never rejected (ADR-0034 D4, revised 2026-09-16). The queue drops that op
  // and keeps flushing; nothing to gate in the UI.
  useEffect(() => {
    const onCapReached = () => {
      log('[SRS Review] new-card allowance reached — the server refused a new card', { isPro });
    };
    window.addEventListener('lp:srs-cap-reached', onCapReached);
    return () => window.removeEventListener('lp:srs-cap-reached', onCapReached);
  }, [isPro]);

  const l2Code = baseCode(l2.code);
  const learner = useReviewLevel(reviewPilot ? translationOwner : null, l2Code);
  const l2SavedWords = useMemo(() => savedWords[l2Code] ?? [], [savedWords, l2Code]);
  const savedIdsRef = useRef(new Set<string>());
  savedIdsRef.current = new Set(l2SavedWords.map((word) => word.id));

  // ── Dictionary levels for today's new-card candidates ──
  // The blue deck is selected and served most-frequent-first (SPEC-066
  // "Level-first new-card ordering"). Levels are resolved from the dictionary
  // (cached entries, then one bounded batch lookup) and gate the auto-init
  // loop below, so today's budget is never spent on the wrong words.
  const { levels: wordLevels, ready: levelsReady } = useNewCardLevels(
    l2Code,
    l2SavedWords,
    store.cards[l2Code],
  );

  // ── Auto-initialize SRS cards up to today's new-card budget ──
  // The blue ("new") deck holds at most `newCardLimit` new cards per local day
  // (the configured limit, bounded by the free daily allowance on the free tier).
  // Once today's budget is used, rated cards are not replaced until tomorrow.
  useEffect(() => {
    if (reviewPilot || !settingsLoaded || !settingsCloudHydrated || !srsLoaded || !wordsLoaded) return;
    // Never auto-create cards from stale local state before the server's SRS
    // cards have been fetched (SPEC-066): a "new" card minted here can
    // overwrite a rated card from another device.
    if (status === 'authenticated' && !srsCloudHydrated) return;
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
    log('[SRS] planNewDeck', {
      l2: l2Code,
      dailyLimit,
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
      log('[SRS] introducedToday cards', introduced);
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
  }, [settingsLoaded, settingsCloudHydrated, srsLoaded, wordsLoaded, status, srsCloudHydrated, l2SavedWords, store, l2Code, newCardLimit, dailyLimit, isPro, dayStartHour, wordLevels, levelsReady, updateCard, reviewPilot]);

  // ── Prune orphaned SRS cards ──
  // An SRS card is only meaningful for a word that's still saved. When a word
  // is unsaved through any path (bookmark toggle, saved list, dictionary popup),
  // its card can linger in srs_progress and later "come back" as a stale "new"
  // card if the word is re-encountered. This effect removes cards for words that
  // are no longer in the saved list, keeping the deck in sync with savedWords.
  useEffect(() => {
    if (reviewPilot || !srsLoaded || !wordsLoaded) return;
    // Never prune while the cloud saved-words hydration is still pending: an
    // empty local list at that point is a loading state, not a real "no saved
    // words" state, and pruning would delete the whole deck (SPEC-066).
    if (status === 'authenticated' && !cloudHydrated) return;
    const savedWordIds = new Set(l2SavedWords.map((sw) => sw.id));

    if (status === 'authenticated') {
      // Authoritative path: reconcile ON THE SERVER (it owns both user_srs_cards
      // and user_saved_words, so it compares a given l2's cards against its
      // saved words and only deletes true orphans). Wait for the server SRS deck
      // to merge first, so we reconcile the post-merge deck and never re-add a
      // just-deleted orphan via the hydration merge. protectedWordIds are words
      // with a pending (unsynced) saved-word PUT — the server skips them so an
      // offline-first save is never flagged as an orphan.
      if (!srsCloudHydrated) return;
      const protectedIds = getPendingPutWordIds(l2Code);
      log(
        '[SRS] prune effect runs l2=%s status=%s srsLoaded=%s wordsLoaded=%s cloudHydrated=%s srsCloudHydrated=%s l2SavedWords=%d decision=%s protected=%d',
        l2Code, status, srsLoaded, wordsLoaded, cloudHydrated, srsCloudHydrated,
        l2SavedWords.length, 'server-reconcile', protectedIds.length,
      );
      void reconcileOrphans(l2Code, protectedIds).catch(() => {
        // Reconcile endpoint unavailable/failed (offline, not yet deployed) →
        // hardened local fallback. NEVER purge the whole deck: a possibly-partial
        // saved-word view must not take out genuinely good cards.
        logwarn('[SRS] reconcileOrphans failed for l2=%s — falling back to hardened local prune', l2Code);
        pruneOrphans(l2Code, savedWordIds, { allowWholeDeckPurge: false });
      });
      return;
    }

    // Anonymous: local-only data, no server. Hardened fallback prune — never
    // purge the whole deck (a partial local view is indistinguishable from a
    // genuinely empty one, and the server reconcile isn't available to decide).
    log(
      '[SRS] prune effect runs l2=%s status=%s srsLoaded=%s wordsLoaded=%s cloudHydrated=%s l2SavedWords=%d decision=%s',
      l2Code, status, srsLoaded, wordsLoaded, cloudHydrated, l2SavedWords.length,
      l2SavedWords.length === 0 ? 'local-fallback-empty' : 'local-fallback',
    );
    pruneOrphans(l2Code, savedWordIds, { allowWholeDeckPurge: false });
  }, [srsLoaded, wordsLoaded, status, cloudHydrated, srsCloudHydrated, l2SavedWords, l2Code, pruneOrphans, reconcileOrphans, getPendingPutWordIds, reviewPilot]);

  // ── Compute the live due deck ──
  const liveDueCards = useMemo((): Omit<ReviewCard, 'entry'>[] => {
    const now = Date.now();
    const langCards: Record<string, SrsFields> = store.cards[l2Code] ?? {};
    const activeNewCardIds = new Set(
      fsrs.getActiveNewCardIds(l2SavedWords, langCards, newCardLimit, wordLevels),
    );
    return l2SavedWords
      .filter((sw) => {
        const srs = langCards[sw.id];
        if (!srs || (reviewPilot && fsrs.isNewCard(srs))) return false;
        if (fsrs.getCardState(srs) === 'new' && !activeNewCardIds.has(sw.id)) return false;
        return srs.due <= now;
      })
      .map((sw) => ({
        word: sw,
        srs: langCards[sw.id] || fsrs.newCard(),
      }))
      // New cards: most-frequent-first (SPEC-066). Review/learning cards:
      // oldest-due-first (compareReviewQueueEntries).
      .sort((a, b) => fsrs.compareReviewQueueEntries(a, b, wordLevels));
  }, [l2SavedWords, store, l2Code, newCardLimit, wordLevels, reviewPilot]);

  // ── Session deck — syncing must never disturb the card on screen ──
  // The deck the learner walks is a SNAPSHOT of the live deck, not a live
  // derivation. Background syncing keeps changing the live deck — a saved-word
  // pull, an SRS card merge, orphan reconciliation, and the new-card mint loop
  // all call setState in the stores below this page — and every one of those
  // used to rebuild the deck array, which moved `cards[currentIndex]` to a
  // different card and remounted the card (and its half-finished test) under
  // the learner. Instead the snapshot is re-derived from the live deck only when
  // the learner advances:
  //   • a rating (`advanceDeck()` in handleRate) or an undo (handleUndo);
  //   • the displayed card's word is no longer saved (the unsave effect below);
  //   • the language pair changes;
  //   • the session deck was empty and cards appeared (first hydration, or new
  //     cards becoming due after the all-done state) — the day's first new card
  //     still starts a session, it just cannot interrupt one in progress.
  // The header counts stay live on purpose: Anki-style counts are progress
  // information, the card is the learner's working state.
  const [deckGen, setDeckGen] = useState(0);
  const [adoptedDeckGen, setAdoptedDeckGen] = useState(-1);
  const [sessionDeck, setSessionDeck] = useState<Omit<ReviewCard, 'entry'>[]>([]);
  const advanceDeck = useCallback(() => setDeckGen((gen) => gen + 1), []);
  const [pendingUndo, setPendingUndo] = useState<UndoState | null>(null);
  const deckIsStale = adoptedDeckGen !== deckGen;
  const deckIsEmptyButLive = sessionDeck.length === 0 && liveDueCards.length > 0;
  const deckAdopted = !guardedBusy && (deckIsStale || deckIsEmptyButLive);
  // Adopt the live deck in-render when it is stale, so an advance shows the next
  // card in the same commit (never a flash of the rated card); other renders
  // walk the frozen snapshot.
  // Override sorting for this adoption only. Subsequent advances use normal priority.
  const dueCards = useMemo(() => {
    if (!deckAdopted) return sessionDeck;
    return pendingUndo ? fsrs.restoreReviewFront(liveDueCards, l2SavedWords, pendingUndo) : liveDueCards;
  }, [deckAdopted, sessionDeck, pendingUndo, liveDueCards, l2SavedWords]);
  useEffect(() => {
    if (!deckAdopted) return;
    setSessionDeck(dueCards);
    setPendingUndo(null);
    setAdoptedDeckGen(deckGen);
  }, [deckAdopted, deckGen, dueCards]);

  const lastHostedActive = useRef(false);
  useEffect(() => {
    if (lastHostedActive.current === hostedActive) return;
    lastHostedActive.current = hostedActive;
    // Disconnect and re-pair can happen while a write is settling. Never
    // rebuild or re-index the answered deck while its receipt is outstanding.
    if (guard.busy || guard.pending) return;
    setPracticeDone(false);
    if (hostedActive) {
      const previousId = dueCards[currentIndex]?.word.id;
      const eligible = dueCards.filter(card => !fsrs.isNewCard(card.srs));
      const index = eligible.findIndex(card => card.word.id === previousId);
      setSessionDeck(eligible);
      setCurrentIndex(Math.max(0, index));
      if (index < 0) changeReviewMode(reviewMode, false);
    } else {
      setCurrentIndex(0);
      changeReviewMode(reviewMode, false);
      advanceDeck();
    }
  // Only a learner opt-in/disconnect changes this session boundary.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostedActive]);

  // Diagnostic (SPEC-066 sync isolation): the session-vs-live deck shape, logged
  // only when it CHANGES. A background sync that leaves the shape identical —
  // the common case, and the point of the isolation — must not emit a line; the
  // effect still runs on every store update so a change that matters is caught.
  // `held: true` marks the reported bug's input: the live deck's card at the
  // current index differs from the one being walked and the session kept it.
  const lastDeckLogRef = useRef('');
  useEffect(() => {
    const shownCardId = dueCards[currentIndex]?.word.id ?? null;
    const liveCardId = liveDueCards[currentIndex]?.word.id ?? null;
    const shape = [
      deckGen,
      deckAdopted ? 'adopt' : 'hold',
      dueCards.length, dueCards[0]?.word.id ?? '-',
      liveDueCards.length, liveDueCards[0]?.word.id ?? '-',
      currentIndex, shownCardId ?? '-', liveCardId ?? '-',
    ].join('|');
    if (shape === lastDeckLogRef.current) return;
    lastDeckLogRef.current = shape;
    log('[SRS] session deck', {
      l2: l2Code,
      gen: deckGen,
      adopted: deckAdopted,
      held: !deckAdopted && !!shownCardId && liveCardId !== shownCardId,
      session: { count: dueCards.length, first: dueCards[0]?.word.id ?? null, current: shownCardId },
      live: { count: liveDueCards.length, first: liveDueCards[0]?.word.id ?? null, current: liveCardId },
      currentIndex,
    });
  }, [deckGen, deckAdopted, dueCards, liveDueCards, currentIndex, l2Code]);

  // ── Pre-fetch dictionary entries for all due cards ──
  // This ensures entries are in the cache before the user reveals a card,
  // avoiding a misleading "no definition" flash. Routes through the shared
  // lazy batch queue so every caller dedupes against the same flush.
  // Batch lookup returns English-only definitions for speed.
  // Per-card L1 translation (if needed) happens on reveal below.
  useEffect(() => {
    if (dueCards.length === 0) return;
    const words = dueCards.map((dc) => ({
      text: dc.word.forms[0] || dc.word.id,
      l2Code,
    }));
    enqueueLookupWords(words, PYTHON_API_URL);
  }, [dueCards, l2Code]);

  // ── Derive entry for the current card from the reactive cache ──
  const currentDueCard = dueCards[currentIndex];
  const activeEntryId = currentDueCard?.word?.id;
  const savedSnapshot = useMemo(() => {
    const liveWord = l2SavedWords.find(word => word.id === activeEntryId);
    return activeEntryId ? resolveSavedEntrySnapshot(activeEntryId, l2Code, liveWord?.entrySnapshot) : undefined;
  }, [activeEntryId, l2Code, l2SavedWords]);
  // A card change renders before batched state-clearing effects run.
  // Do not display or grade against the previous card's entry in that render.
  const l1Entry = resolvedL1Entry?.id === activeEntryId ? resolvedL1Entry : null;
  const fallbackEntry = resolvedFallbackEntry?.id === activeEntryId ? resolvedFallbackEntry : null;
  const wordForm = currentDueCard?.word ? firstLookupForm(currentDueCard.word) : '';
  const allCachedEntries = useEntryCache(l2Code, wordForm);
  const exactCachedEntry = useEntryByIdCache(l2Code, currentDueCard?.word.id ?? '');

  // Try all forms for cache lookup, not just forms[0]
  const cachedEntry = useMemo(() => {
    const sw = currentDueCard?.word;
    if (!sw) return null;
    const exact = findReviewEntry(sw.id, baseCode(l2Code), exactCachedEntry ? [exactCachedEntry] : []);
    if (exact) return exact;
    // Try each form (including kana/kanji variants) to find a cache match
    for (const form of sw.forms) {
      const entries = getCachedEntries(l2Code, form);
      if (entries) {
        const match = findReviewEntry(sw.id, baseCode(l2Code), entries);
        if (match) return match;
      }
    }
    // Fall back to the reactive hook value for forms[0]
    return findReviewEntry(sw.id, baseCode(l2Code), allCachedEntries ?? []) ?? null;
  }, [currentDueCard?.word?.id, currentDueCard?.word?.forms, exactCachedEntry, l2Code, wordForm, allCachedEntries]);

  const currentEntry = useMemo((): DictionaryEntry | null => {
    return savedSnapshot?.entry ?? cachedEntry;
  }, [cachedEntry, savedSnapshot]);

  // ── Merge due cards with the reactive entry ──
  const cards: ReviewCard[] = useMemo(
    () => dueCards.map((dc) => ({
      ...dc,
      entry: dc.word.id === currentDueCard?.word.id ? currentEntry : null,
    })),
    [dueCards, currentDueCard?.word.id, currentEntry],
  );

  // Resolve the blanked surface for a card from its tokenized context. Used by
  // the spell/scrabble answer, box count, hint, and scrabble blocks so a
  // lemma-only record still reports the true inflected surface (SPEC-066). See
  // the `spellingSurface` memo below for the full rationale; this is factored
  // into a callback so the submit handlers can reuse it without a forward ref.
  // The context text goes in too: `spellSurfaceInContext` merges the token
  // stream exactly as the highlight does, so a form the lemmatizer fragmented
  // (そぐわ + なかっ + た → the highlighted そぐわなかった) resolves to the text
  // the learner sees highlighted, not to its first fragment (SPEC-066).
  const resolveSurfaceFor = useCallback((card: ReviewCard): string => {
    const contextText = card.word.context?.text ?? '';
    if (!contextText) return '';
    const tokens = currentTokensForCard;
    if (!tokens || tokens.length === 0) return '';
    const resolvedEntry = l1Entry ?? fallbackEntry ?? card.entry;
    return spellSurfaceInContext(contextText, tokens, card.word, wordForm, resolvedEntry);
  }, [currentTokensForCard, l1Entry, fallbackEntry, wordForm]);

  const nextReviewLabelFor = useCallback((scheduled: SrsFields) => {
    const nextReviewInterval = getNextReviewInterval(scheduled.due, scheduled.lastReview);
    const nextReviewKey = nextReviewInterval.unit === 'minutes'
      ? 'msg.next_review_in_minutes'
      : nextReviewInterval.unit === 'hours'
        ? 'msg.next_review_in_hours'
        : 'msg.next_review_in_days';
    return t(nextReviewKey, { n: nextReviewInterval.value });
  }, [t]);

  // ── Handlers ──

  /** Toast background/border colors matching the rating buttons. */
  const RATING_TOAST_COLORS: Record<Rating, string> = {
    again: '!bg-red-600 !border-red-700',
    hard:  '!bg-orange-500 !border-orange-600',
    good:  '!bg-green-600 !border-green-700',
    easy:  '!bg-blue-600 !border-blue-700',
  };

  const handleRate = useCallback((quality: Rating) => {
    if (rated) return;
    setRated(true);
    let applied = false;
    try {
      const card = cards[currentIndex];
      if (!card || !savedIdsRef.current.has(card.word.id)) return;

      const wasLastCard = currentIndex >= cards.length - 1;
      const updated = fsrs.rate(card.srs, quality);
      updated.ratingId = newRatingId(session?.user?.id, card.word.id);
      updated.rating = quality;
      const nextReviewLabel = nextReviewLabelFor(updated);

      // Keep the revealed card and previous Undo until the local write completes.
      updateCard(l2Code, card.word.id, updated, srsCardMeta);
      applied = true;
      pendingAnswerRestore.current = null;
      undoRef.current = { wordId: card.word.id, prevSrs: { ...card.srs }, wasLastCard, ratingId: updated.ratingId,
        presentation: captureReviewAnswerSnapshot(guardedScopeRef.current, card.word.id, answerPresentation.current) };

      testRequestVersionRef.current += 1;
      setShowDefinition(false); // hide answer immediately for next card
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

      // The learner advanced: re-derive the session deck from the live store so
      // the rated card leaves the deck and anything background syncing brought in
      // (newly minted new cards, a card whose learning step came due) takes over.
      // This — with undo, an unsave of the current card, and a language change —
      // is the ONLY path that may change the card on screen (SPEC-066 sync
      // isolation).
      advanceDeck();

      if (wasLastCard) {
        setJustCompleted(true);
      }

      // Visual feedback via toast — matches button color, includes Undo
      const label = RATING_LABELS.find((r) => r.key === quality);
      if (label) {
        ratingToastIdRef.current = toast(
          <div className="flex items-center justify-between gap-4 w-full">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-white">{label.label}</p>
              <p className="text-xs text-white/80 truncate">{nextReviewLabel}</p>
            </div>
            <button
              onClick={() => handleUndo()}
              className="shrink-0 rounded-lg border border-white/60 px-4 py-1.5 text-sm font-medium text-white hover:bg-white/10 active:opacity-60 transition-colors"
            >
              {t('action.undo')}
            </button>
          </div>,
          {
            duration: 3000,
            className: `${RATING_TOAST_COLORS[quality]} !text-white !border`,
          },
        );
      }
    } catch (error) {
      logwarn('[SRS Review] Rating transition failed', error); // non-info-level: unexpected rating exception needs a stack
      if (!applied) toast.error(t('error.something_went_wrong'));
    } finally {
      // Even a failed local write or feedback error must release the UI lock.
      setTimeout(() => {
        setRated(false);
      }, 400);
    }
  }, [cards, currentIndex, rated, updateCard, l2Code, t, nextReviewLabelFor, advanceDeck]);

  // SPEC-066: dimmed ratings are still available after explicit confirmation.
  const requestRating = useCallback((quality: Rating) => {
    if (scopedGuard.current?.guard.pending || scopedGuard.current?.guard.busy) return;
    if (latestPilot.current) { if (writable) void guardActionRef.current('rate', quality); return; }
    if (rated || !showDefinition) return;
    if (suggestedRating && quality !== suggestedRating) {
      const recommended = RATING_LABELS.find((r) => r.key === suggestedRating)!.label;
      const selected = RATING_LABELS.find((r) => r.key === quality)!.label;
      if (!window.confirm(t('review.confirm_rating_override', { recommended, selected }))) return;
    }
    handleRate(quality);
  }, [rated, showDefinition, suggestedRating, RATING_LABELS, t, handleRate, writable]);

  /** Undo the most recent rating — restores the card's previous SRS state. */
  const handleUndo = useCallback(() => {
    if (scopedGuard.current?.guard.pending || scopedGuard.current?.guard.busy) return;
    if (latestPilot.current) { if (writable) void guardActionRef.current('undo'); return; }
    const state = undoRef.current;
    if (!state || !savedIdsRef.current.has(state.wordId)) return;
    const presentation = matchingReviewAnswer(state.presentation, guardedScopeRef.current, state.wordId);
    if (!presentation) return;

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
    toast.success(t('review.rating_undone'), { id: ratingToastIdRef.current ?? undefined, duration: 1600 });
    ratingToastIdRef.current = null;
  }, [l2Code, updateCard, advanceDeck, srsCardMeta, t, writable, restoreAnsweredPresentation]);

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

    const cardKey = `${l2Code}:${baseCode(l1.code)}:${card.word.id}`;
    const context = card.word.context?.text ?? '';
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
    // Local disposable fixtures must never generate paid questions. Public paired review
    // uses the normal context-aware manager only after the explicit Start/Regenerate.
    if (localReviewPilot || isWritableFixtureOwner(session?.user?.email)) {
      const language = baseCode(l1.code);
      const candidates = cards.flatMap(({word}) => {
        if (word.id === card.word.id) return [];
        const snapshot = resolveSavedEntrySnapshot(word.id,l2Code,word.entrySnapshot);
        const cached = language === 'en'
          ? findReviewEntry(word.id,l2Code,getCachedEntries(l2Code,firstLookupForm(word))??[])
          : undefined;
        if (kind === 'pronunciation') {
          const reading = pronunciationReadingOf(snapshot?.entry ?? cached, l2Code);
          return reading ? [reading] : [];
        }
        const definition = snapshot?.l1 === language ? snapshot.entry.definitions?.[0] : cached?.definitions?.[0];
        return definition ? [definition] : [];
      });
      const question = buildFallbackTestQuestion({
        kind, word:targetWord, l1Code:language, l2Code,
        correctAnswer:(kind==='pronunciation' ? pronunciationReadingOf(entryForQuestion,l2Code)
          : entryForQuestion?.definitions?.[0]) ?? '',
        ...(kind === 'pronunciation' ? { readingCandidates: candidates } : { definitionCandidates: candidates }),
        definitionQuestionText:t('review.test_definition_prompt'),
      });
      setTestSlots(prev=>prev.map((slot,i)=>i!==index?slot:question
        ? {kind,status:'ready',question} : {kind,status:'error'}));
      return;
    }
    const manager = getSrsTestManager();
    log('[SRS Test] slot load started', { l2Code, word: targetWord, kind, index, priority, regenerate });
    const result = await manager.requestTest({
      cardKey,
      priority,
      input: {
        kind,
        wordForm: targetWord,
        context,
        l1Code: baseCode(l1.code),
        l2Code,
        regenerate,
        definition: context.trim() ? undefined : entryForQuestion?.definitions?.[0],
        // The pronunciation ground truth is the headword's KANA reading when the
        // dictionary has one (EDICT's `pronunciation` field is romaji, not the
        // kana the test needs). When absent (LLM entry with only romaji) the
        // manager falls back to the model-supplied correct answer.
        pronunciation: kind === 'pronunciation'
          ? pronunciationReadingOf(entryForQuestion, l2Code)
          : entryForQuestion?.pronunciation,
      },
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
    log('[SRS Test] slot load settled', { l2Code, word: targetWord, kind, index, ok: result.ok });
  }, [cards, currentIndex, currentEntry, l1Entry, fallbackEntry, wordForm, l1.code, l2Code, t, session?.user?.email]);

  /**
   * Start the current card's test. The pronunciation test is loaded first (an
   * instant cache hit when it was prefetched); the definition test is only
   * loaded after the pronunciation one is answered.
   */
  const startTest = useCallback(async () => {
    const card = cards[currentIndex];
    if (!card || testSlots.length > 0) return;
    const sessionVersion = ++testRequestVersionRef.current;
    testIntentRef.current={key:JSON.stringify([l2Code,l1.code,card.word.id,card.word.context?.text??'',card.word.context?.form??'',card.word.instances?.[0]?.timestamp??card.word.date]),version:sessionVersion};
    // The pronunciation test only appears when the SURFACE form in the
    // context contains kanji (Japanese) — the learner reads the surface, not
    // the lemma.
    const kinds: TestQuestionKind[] = getTestKinds(l2Code, surfaceFormOf(card.word, wordForm));
    log('[SRS Test] start test', { l2Code, word: wordForm, kinds, cardKey: `${l2Code}:${baseCode(l1.code)}:${card.word.id}` });
    setShowDefinition(false);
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
  }, [cards, currentIndex, wordForm, l1.code, l2Code, testSlots.length, loadSlot]);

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
    setTestAnswers((prev) => prev.slice(0, index));
    setTestScores((prev) => { const next = [...prev]; next.splice(index); return next; });
    setTestQuestionIndex(index);
    setTestStartedAt(null);
    testSessionStartRef.current = 0;
    setTestSelectedAnswer(null);
    setTestAnswerCorrect(null);
    setTestAnswered(false);
    setSuggestedRating(null);
    setShowDefinition(false);
    log('[SRS Test] regenerate requested', { l2Code, word: wordForm, kind, index });
    void loadSlot(index, kind, sessionVersion, 'user', true).finally(() => {
      if (sessionVersion === testRequestVersionRef.current) setRegeneratingKind(null);
    });
  }, [cards, currentIndex, wordForm, l2Code, testSlots, regeneratingKind, loadSlot]);

  // SPEC-154: no paid speculative work until Start Test has been requested
  // and the last current choice question is ready. One next question only.
  useEffect(()=>{
    if (latestPilot.current) return;
    const current=cards[currentIndex],card=cards[currentIndex+1];
    if(!current||!card)return;
    const currentKey=JSON.stringify([l2Code,l1.code,current.word.id,current.word.context?.text??'',current.word.context?.form??'',current.word.instances?.[0]?.timestamp??current.word.date]);
    const version=testRequestVersionRef.current;
    const currentKinds=getTestKinds(l2Code,surfaceFormOf(current.word,firstLookupForm(current.word)));
    const word=firstLookupForm(card.word);
    const nextKinds=getTestKinds(l2Code,surfaceFormOf(card.word,word));
    const kind=nextReviewPrefetchKind({
      active:reviewForeground,intent:testIntentRef.current?.key===currentKey&&testIntentRef.current?.version===version,
      rated,currentMode:resolveReviewMode(reviewMode,fsrs.getCardState(current.srs),current.srs.reps),
      nextMode:resolveReviewMode(reviewMode,fsrs.getCardState(card.srs),card.srs.reps),
      currentKinds,nextKinds,slots:testSlots,
    });
    if(!kind)return;
    const manager=getSrsTestManager();
    let live=true;
    const lease=()=>live&&testRequestVersionRef.current===version;
    const cardKey=`${l2Code}:${baseCode(l1.code)}:${card.word.id}`;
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
        context:card.word.context?.text??'',l1Code:baseCode(l1.code),l2Code,
        pronunciation,
      },
    }).catch(()=>{});
    return()=>{live=false;manager.cancelInvalidPrefetches();};
  },[reviewMode,currentIndex,cards,l2Code,l1.code,rated,testSlots,reviewForeground]);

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
      log('[SRS Test] session started', { l2Code, word: wordForm, tests: testSlots.length });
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
    log('[SRS Test] test skipped', { l2Code, word: wordForm, kind, index });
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
    const numTests = testSlots.filter((slot, i) => i !== index && slot.status !== 'skipped').length;
    const correctCount = testAnswers.reduce((n, a) => (a?.correct ? n + 1 : n), 0);
    const totalMs = latestPilot.current ? totalMeasuredResponseTime(testAnswers, numTests) : Date.now() - testSessionStartRef.current;
    const rating = numTests > 0 ? scoreTestResult(correctCount, numTests, totalMs) : null;
    setSuggestionEvidence(totalMs === null ? { basis: 'correctness-only' } : { basis: 'measured-response-time', responseTimeMs: totalMs });
    setSuggestedRating(rating);
    setTestScores([]);
    setTestStartedAt(null);
    setShowDefinition(true);
    setTestQuestionIndex(kinds.length - 1);
    setTestStartedAt(null);
  }, [cards, currentIndex, testSlots, testAnswers, testQuestionIndex, wordForm, l2Code, loadSlot]);

  /**
   * Start the current card's spell test. Unlike choose mode there is no LLM
   * generation and no question slot — the timer starts immediately so the
   * progress bar counts down while the learner types the blanked word.
   */
  const startSpell = useCallback(() => {
    const card = cards[currentIndex];
    if (!card) return;
    testRequestVersionRef.current += 1;
    setShowDefinition(false);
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
    log('[SRS Spell] session started', { l2Code, word: wordForm, correct: surfaceFormOf(card.word, wordForm) });
  }, [cards, currentIndex, wordForm, l2Code]);

  /**
   * Grade a submitted spell/scrabble answer. Shared by both handlers: they
   * differ only in where the submitted string comes from (typed text vs. the
   * arranged blocks). Grades by similarity with `correctAnswer` — for spell the
   * blanked surface form, for scrabble the string the blocks were derived from
   * (which, for a single-character answer, is the entry's phonetics) —
   * time-adjust with the countdown, then map to the rating buttons via
   * scoreSpellResult. When correct, `correctAnswer` is that same string.
   */
  const gradeSpellLikeAnswer = useCallback(async (submitted: string, correctAnswer: string, responseTimeMs?: number) => {
    const card = cards[currentIndex];
    if (!card || spellSubmitted) return;
    const totalMs = latestPilot.current ? responseTimeMs ?? null : testSessionStartRef.current > 0
      ? Math.max(0, Date.now() - testSessionStartRef.current)
      : null;
    // Script-tolerant matching: compare every variant pair and take the best.
    const [answerVariants, correctVariants] = await Promise.all([
      buildSpellVariants(submitted, l2Code),
      buildSpellVariants(correctAnswer, l2Code),
    ]);
    const rating = scoreSpellResult(answerVariants, correctVariants, totalMs);
    const correct = bestScriptSimilarity(answerVariants, correctVariants) >= 0.9;
    setSuggestionEvidence(totalMs === null ? { basis: 'correctness-only' } : { basis: 'measured-response-time', responseTimeMs: totalMs });
    setSuggestedRating(rating);
    setSpellSubmitted(true);
    setSpellResult({ correct, answer: correctAnswer, submitted });
    testSessionStartRef.current = 0;
    setTestStartedAt(null);
    setShowDefinition(true);
    log('[SRS Spell] answer submitted', { l2Code, word: wordForm, submitted, correct: correctAnswer, correctMatch: correct, totalMs, rating });
  }, [cards, currentIndex, spellSubmitted, wordForm, l2Code]);

  /**
   * Submit the spell-mode answer (typed text).
   */
  const handleSpellSubmit = useCallback(async (spoken?:string, responseTimeMs?:number) => {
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
              card.word.context?.text ?? '',
              card.word,
              wordForm,
              l1Entry ?? fallbackEntry ?? card.entry,
              l2Code,
            ))
      : '';
    await gradeSpellLikeAnswer(spoken ?? spellText, correctAnswer, responseTimeMs);
  }, [gradeSpellLikeAnswer, spellText, cards, currentIndex, wordForm, l2Code, l1Entry, fallbackEntry, resolveSurfaceFor]);

  /**
   * Start the current card's scrabble test. Identical to spell mode except
   * there is no typed text — the learner arranges shuffled letter blocks, and
   * submitting happens automatically when the last slot is filled.
   */
  const startScrabble = useCallback(() => {
    const card = cards[currentIndex];
    if (!card) return;
    testRequestVersionRef.current += 1;
    setShowDefinition(false);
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
      card.word.context?.text ?? '',
      card.word,
      wordForm,
      l1Entry ?? fallbackEntry ?? card.entry,
      l2Code,
      resolveSurfaceFor(card) || undefined,
    );
    log('[SRS Scrabble] session started', { l2Code, word: wordForm, correct });
  }, [cards, currentIndex, wordForm, l2Code, l1Entry, fallbackEntry, resolveSurfaceFor]);

  /**
   * Submit the scrabble-mode answer — called automatically when the LAST block
   * slot is filled (there is no submit button and no hint). `arranged` is the
   * string built from the blocks in slot order.
   */
  const handleScrabbleSubmit = useCallback(async (arranged: string, responseTimeMs?: number) => {
    const card = cards[currentIndex];
    // The correct answer is the same string the blocks were derived from —
    // a single-char answer arranges the matched entry's phonetics (see
    // scrabbleAnswerText), so grading must compare against that reading.
    // Pass the surface resolved from the tokenized context (resolveSurfaceFor)
    // so a lemma-only record still grades the true inflected surface.
    const correctAnswer = card
      ? scrabbleAnswerText(
          card.word.context?.text ?? '',
          card.word,
          wordForm,
          l1Entry ?? fallbackEntry ?? card.entry,
          l2Code,
          resolveSurfaceFor(card) || undefined,
        )
      : '';
    log('[SRS Scrabble] blocks arranged (auto-submit)', { l2Code, word: wordForm, arranged, correctAnswer });
    await gradeSpellLikeAnswer(arranged, correctAnswer, responseTimeMs);
  }, [gradeSpellLikeAnswer, cards, currentIndex, wordForm, l2Code, l1Entry, fallbackEntry, resolveSurfaceFor]);

  /**
   * Override a spell/scrabble answer the grader judged incorrect but the learner
   * knows is right (e.g. an accepted script variant like 締め付け vs 締めつけ).
   * Flips the result to correct and promotes the suggested rating to Good so the
   * learner can rate it as normal.
   */
  const handleMarkCorrect = useCallback(() => {
    setSuggestedRating('good');
    setSuggestionEvidence({ basis: 'learner-override' });
    setSpellResult((prev) => (prev ? { ...prev, correct: true } : prev));
  }, []);

  const handleReveal = useCallback(() => {
    const card = cards[currentIndex];
    const mode = resolveReviewMode(reviewMode, card ? fsrs.getCardState(card.srs) : null, card?.srs.reps ?? 0);
    if (mode === 'choose') { void startTest(); return; }
    if (mode === 'spell') { void startSpell(); return; }
    if (mode === 'scrabble') {
      // The phonetics-based scrabble needs the matched entry loaded. If it is
      // still loading (an LLM entry is fetched by id only on reveal, which is
      // after the test), wait on the spinner rather than starting the wrong mode.
      const scrabbleEntry = card ? (l1Entry ?? fallbackEntry ?? card.entry) : null;
      if (card && scrabbleNeedsEntryFetch(card.word.context?.text ?? '', card.word, wordForm, scrabbleEntry, l2Code)) {
        return;
      }
      // Once loaded: a single-char answer with no usable phonetics runs as spell.
      const fallsBack = card
        ? scrabbleFallsBackToSpell(card.word.context?.text ?? '', card.word, wordForm, scrabbleEntry, l2Code)
        : false;
      if (fallsBack) { void startSpell(); return; }
      void startScrabble();
      return;
    }
    setSuggestedRating(null);
    setShowDefinition(true);
  }, [reviewMode, cards, currentIndex, startTest, startSpell, startScrabble, wordForm, l1Entry, fallbackEntry, l2Code]);

  const handleTestAnswer = useCallback((answer: string, responseTimeMs?: number) => {
    log('[SRS Test] answer clicked', { word: wordForm, questionIndex: testQuestionIndex, answer, testAnswered, hasTimer: Boolean(testStartedAt), alreadyAnswered: Boolean(testAnswers[testQuestionIndex]), answerCount: testAnswers.length, questionCount: testSlots.length });
    if (!testStartedAt || testAnswers[testQuestionIndex]) {
      log('[SRS Test] answer ignored', { word: wordForm, questionIndex: testQuestionIndex, reason: !testStartedAt ? 'timer missing' : 'question already answered' });
      return;
    }
    const slot = testSlots[testQuestionIndex];
    const question = slot?.status === 'ready' ? slot.question : undefined;
    if (!question) {
      log('[SRS Test] answer ignored', { word: wordForm, questionIndex: testQuestionIndex, reason: 'question missing' });
      return;
    }
    const isCorrect = answer === question.correctAnswer;
    const elapsedMs = latestPilot.current ? responseTimeMs ?? null : Date.now() - testStartedAt;
    const score = scoreTestAnswer(isCorrect, elapsedMs);
    const currentCardForKinds = cards[currentIndex]?.word;
    const kinds: TestQuestionKind[] = getTestKinds(l2Code, surfaceFormOf(currentCardForKinds, wordForm));
    log('[SRS Test] answer accepted', { word: wordForm, questionIndex: testQuestionIndex, correct: isCorrect, score, isFinal: testQuestionIndex === kinds.length - 1 });
    setTestScores((previous) => [...previous, score]);
    setTestAnswers((previous) => {
      // slice() (not spread): a skipped test leaves a hole in testAnswers, and
      // array spread materializes holes as real `undefined`, which the reduce()
      // below then throws on (Cannot read properties of undefined 'correct').
      // slice() keeps the hole, and reduce() skips holes — the SPEC-066
      // "skipped tests do not count toward scoring" invariant.
      const next = previous.slice();
      next[testQuestionIndex] = { answer, correct: isCorrect, score, responseTimeMs: elapsedMs };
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
      testAnswers.reduce((n, a) => (a?.correct ? n + 1 : n), 0) + (isCorrect ? 1 : 0);
    const totalMs = latestPilot.current ? totalMeasuredResponseTime([...testAnswers.filter(Boolean), { answer, correct: isCorrect, score, responseTimeMs: elapsedMs }], numTests) : Date.now() - testSessionStartRef.current;
    const rating = scoreTestResult(correctCount, numTests, totalMs);
    // Always reveal the dictionary back after the final answer, correct or wrong.
    setSuggestionEvidence(totalMs === null ? { basis: 'correctness-only' } : { basis: 'measured-response-time', responseTimeMs: totalMs });
    setSuggestedRating(rating);
    setTestScores([]);
    setTestStartedAt(null);
    setShowDefinition(true);
    setTestQuestionIndex(kinds.length - 1);
    setTestStartedAt(null);
  }, [testAnswered, testStartedAt, testAnswers, testSlots, testQuestionIndex, testScores, wordForm, l2Code, cards, currentIndex, loadSlot]);

  // ── Clamp currentIndex if it exceeds the cards array (cards shrunk after removal) ──
  useEffect(() => {
    if (cards.length > 0 && currentIndex >= cards.length) {
      setCurrentIndex(cards.length - 1);
    }
  }, [cards.length, currentIndex]);

  // ── When the displayed card's word is no longer saved, advance ──
  // The session deck is frozen against background syncing, so the card can no
  // longer change under the learner for any other reason. An unsave from
  // another surface (saved-words list, dictionary popup, another device's pull)
  // is still a genuine reason to move on: drop it from the session deck and
  // reset the test to the front.
  useEffect(() => {
    const card = cards[currentIndex];
    const currentId = card?.word.id ?? null;
    if (!currentId) return;
    const restored = matchingReviewAnswer(pendingAnswerRestore.current, guardedScopeRef.current, currentId);
    if (restored && savedIdsRef.current.has(currentId)) {
      pendingAnswerRestore.current = null;
      lastCardIdRef.current = currentId;
      restoreAnsweredPresentation(restored);
      return;
    }
    // The first card is not a change. The auto-loader effect runs before this
    // effect on the initial render, so invalidating here would discard the
    // first request and leave its spinner stuck on a stale response.
    if (lastCardIdRef.current === null && savedIdsRef.current.has(currentId)) {
      lastCardIdRef.current = currentId;
      return;
    }
    const stillSaved = l2SavedWords.some((sw) => sw.id === currentId);
    if (currentId === lastCardIdRef.current && stillSaved) return;
    lastCardIdRef.current = currentId;
    if (!stillSaved) {
      log('[SRS] displayed card was unsaved — advancing the session deck', {
        l2: l2Code,
        wordId: currentId,
        index: currentIndex,
        remaining: cards.length - 1,
      });
      // Re-derive the session deck: the live deck no longer contains this card.
      advanceDeck();
    }
    if (!rated) {
      testRequestVersionRef.current += 1;
      setShowDefinition(false);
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
    }
  }, [cards, currentIndex, rated, l2SavedWords, l2Code, advanceDeck, restoreAnsweredPresentation]);

  // ── Reset justCompleted when new cards become due ──
  useEffect(() => {
    if (!reviewPilot && cards.length > 0 && justCompleted) {
      setJustCompleted(false);
      // Also reset currentIndex to start from the beginning of the new batch
      setCurrentIndex(0);
    }
  }, [cards.length, justCompleted, reviewPilot]);

  // ── Reset session state when language changes ──
  useEffect(() => {
    setJustCompleted(false);
    setCurrentIndex(0);
    // The new language pair has its own deck: drop the previous snapshot and
    // re-derive it from the new language's live deck.
    setSessionDeck([]);
    advanceDeck();
  }, [l2Code, advanceDeck]);

  // ── Keyboard shortcuts after reveal: 1–4 request a rating;
  // Space/Enter accept the suggestion (Good in Recall). ──
  // The same confirmation path handles a non-recommended key or click.
  useEffect(() => {
    if ((reviewPilot && !writable) || !showDefinition || rated) return;

    const handler = (e: KeyboardEvent) => {
      // Don't intercept when typing in inputs
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      const key = e.key;
      let rating: Rating | null = null;
      if (key === '1') rating = 'again';
      else if (key === '2') rating = 'hard';
      else if (key === '3') rating = 'good';
      else if (key === '4') rating = 'easy';
      else if (key === ' ' || key === 'Enter') rating = suggestedRating ?? 'good';

      if (rating) {
        e.preventDefault();
        if (e.repeat) return;
        log('[SRS Review] keyboard rate', { rating, suggestedRating, isPro });
        requestRating(rating);
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [showDefinition, rated, suggestedRating, isPro, requestRating, writable]);

  // ── Keyboard shortcuts (before reveal: Space/Enter to reveal) ──
  useEffect(() => {
    if (showDefinition || rated) return;

    const handler = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        handleReveal();
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [showDefinition, rated, handleReveal]);

  // ── Keyboard shortcut: Ctrl/Cmd+Z to undo the last rating ──
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if ((e.metaKey || e.ctrlKey) && e.key === 'z') {
        e.preventDefault();
        handleUndo();
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [handleUndo]);

  // ── Anki-style card counts (new / again / review) ──
  // Must be BEFORE any conditional returns (React hooks rule).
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
    log('[SRS] cardCounts', {
      l2: l2Code,
      ...cardCounts,
      dailyLimit,
      newCardLimit,
      isPro,
      dayStartHour,
      remaining: budget.remaining,
      savedWords: l2SavedWords.length,
      cards: Object.keys(langCardsForCounts).length,
    });
  }, [cardCounts, dailyLimit, newCardLimit, isPro, dayStartHour, l2Code, l2SavedWords, langCardsForCounts]);

  const currentCard = cards[currentIndex];
  const { speak } = useSpeech(l2Code);
  const [reviewVoice] = useState(createReviewVoice);
  useEffect(() => () => reviewVoice.stop(), [reviewVoice, currentCard?.word.id, guardedScope, hosted?.id, reviewPilot, reviewMode]);
  const detailKey = (ownerHistory || writable) && showDefinition && currentCard && !practiceDone
    ? '/srs/review-detail/'+encodeURIComponent(l2Code)+'/'+encodeURIComponent(currentCard.word.id) : null;
  const detail = useReviewDetail(detailKey, guardedScope);
  const detailData = detail.data;
  const reviewSurface = useStudySurface('review',l2Code,!!currentCard && (!reviewPilot || (ownerStudy && !practiceDone)));
  const currentCardState = currentCard ? fsrs.getCardState(currentCard.srs) : null;

  // The behavior mode for the CURRENT card: 'mixed' resolves to choose for new
  // cards, scrabble for a card reviewed exactly once, and spell for a card
  // reviewed more than once (SPEC-066 mixed mode).
  let effectiveMode = resolveReviewMode(reviewMode, currentCardState, currentCard?.srs.reps ?? 0);
  // A single-character scrabble answer is a trivial one-block tap, so scrabble
  // arranges the matched entry's phonetics instead. The entry (and its reading)
  // may not be loaded yet — for LLM entries it is fetched by id only on reveal,
  // which is *after* the test. While it loads we hold a spinner (a wait); once
  // the entry is available we decide: phonetics → scrabble, none → spell (a
  // fall back). SPEC-066 scrabble single-char.
  let scrabbleEntryPending = false;
  if (effectiveMode === 'scrabble' && currentCard) {
    const scrabbleEntry = l1Entry ?? fallbackEntry ?? currentCard.entry;
    const scrabbleCtx = currentCard.word.context?.text ?? '';
    if (scrabbleNeedsEntryFetch(scrabbleCtx, currentCard.word, wordForm, scrabbleEntry, l2Code)) {
      // Entry not loaded yet — wait for it (spinner); re-evaluate when it lands.
      scrabbleEntryPending = true;
    } else if (Array.from(spellBlankText(scrabbleCtx, currentCard.word, wordForm, scrabbleEntry, l2Code)).length === 1) {
      // Entry loaded but has no usable phonetics → fall back to spell.
      effectiveMode = scrabbleFallsBackToSpell(scrabbleCtx, currentCard.word, wordForm, scrabbleEntry, l2Code)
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
  // sentence, so for a lemma-only record no form matches and it falls back to
  // the lemma — making the spell/scrabble answer, box count, and hint all
  // point at the wrong text. Tokenizing the context recovers the true surface
  // exactly as the context blank does: the token whose surface/lemma matches
  // one of the word's matchable forms. This memo re-resolves whenever the
  // card, its entry, or the mode changes.
  const spellingSurface = useMemo(() => {
    if (!currentCard) return '';
    if (!isSpellLike) return '';
    return resolveSurfaceFor(currentCard);
  }, [currentCard, isSpellLike, resolveSurfaceFor]);

  // Tokenize the current card's context so the surface above can be resolved
  // from the sentence (shared batch lemmatization; a cache hit where the
  // already-rendered TokenizedText has lemmatized the same line). Reset the
  // cached tokens on card change so a stale line never drives the next card.
  useEffect(() => {
    setCurrentTokensForCard(null);
    if (!currentCard) return;
    const contextText = currentCard.word.context?.text ?? '';
    if (!contextText) return;
    let cancelled = false;
    enqueueLemmatize(contextText, l2Code)
      .then((tokens) => { if (!cancelled) setCurrentTokensForCard(tokens); })
      .catch(() => { /* leave null — fall back to spellBlankText */ });
    return () => { cancelled = true; };
  }, [currentCard?.word.id, l2Code]);

  const definitionTestAnswered = effectiveMode === 'choose'
    && testSlots.some((slot, index) => slot.kind === 'definition' && Boolean(testAnswers[index]));
  // Spell/scrabble mode keeps the context translation visible throughout (the
  // learner sees the translated sentence with the bolded term even before the
  // test starts, per SPEC-066 spell mode).
  const showContextTranslation = showDefinition || definitionTestAnswered || isSpellLike;
  // When the learner's L1 == L2 (zh/zh-Hans/zh-Hant are equivalent via
  // baseCode), the context "translation" is the same language and — with the
  // target bolded — would leak the blanked word in spell/scrabble mode. So in
  // those modes we replace the sentence translation with a contextual
  // rephrasing of the target word (server `rephrase_term`), so the target word
  // never appears.
  const sameLangRephrase = isSpellLike && baseCode(l1.code) === l2Code;

  // ── Test progress bar (SPEC-066) ──
  // Counts down a total budget of T = 10 s × totalTests. Blue while more than
  // 5 s × totalTests remain (still inside the fast window that earns the +1
  // bonus); green once past that threshold (racing the 10 s/test slow mark).
  // Spell/scrabble mode has exactly one test and a doubled allowance (budget
  // 20 s, fast < 10 s) because typing the blanked form (often via a CJK IME)
  // or arranging the blocks is much slower than tapping a choice.
  const isSpellTest = isSpellLike;
  const testTotalTests = isSpellTest ? 1 : Math.max(1, testSlots.filter((slot) => slot.status !== 'skipped').length);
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
    if (reviewPilot || testStartedAt === null || rated) return;
    const timer = setInterval(() => setTestNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [testStartedAt, rated]);
  /** Every form the saved word can appear as: canonical, legacy context, and
   *  per-instance surfaces (multi-token selections like "got even with me"
   *  saved under the canonical "to get even with someone"). */
  const highlightForms = useMemo(() => {
    const sw = currentCard?.word;
    if (!sw) return [];
    const set = new Set<string>(sw.forms ?? []);
    if (sw.context?.form) set.add(sw.context.form);
    for (const inst of sw.instances ?? []) if (inst.form) set.add(inst.form);
    return [...set];
  }, [currentCard?.word]);

  // Target highlight for the context sentence: match by ALL of the saved
  // word's forms (head + inflections) and by dictionary-entry id — not just
  // the exact `context.form`. The sentence may contain an inflected surface
  // form (e.g. 言い寄りました) that differs from the head form (言い寄る); the
  // dictionary tabs already use this highlightForms + highlightEntryIds
  // pattern. Stable id array so TokenizedText's highlightEntryIdSet memo
  // doesn't churn on every render.
  const targetHighlightEntryIds = useMemo(
    () => (currentCard ? [currentCard.word.id] : []),
    [currentCard?.word.id],
  );

  // ── Clear stale context translation when card changes ──
  useEffect(() => {
    setContextTranslation(null);
    setContextTranslating(false);
  }, [currentCard?.word.id]);

  // ── Per-card L1 dictionary lookup (non-English L1 users) ──
  // Batch lookup returns English-only definitions for speed. When the user
  // reveals a card and their L1 is not English, fetch the L1-translated
  // entry so they see definitions in their language.
  useEffect(() => {
    // Also runs for spell/scrabble cards before the reveal: their card front
    // shows the entry's definitions, which must be in the learner's L1.
    if ((!showDefinition && !isSpellLike) || l1.code === 'en') return;
    const card = cards[currentIndex];
    if (!card) return;
    const sw = card.word;
    const form = firstLookupForm(sw);
    // Skip if we already have an L1 entry for this word
    if (l1Entry?.id === sw.id) return;

    // Reuse an L1-translated entry already fetched elsewhere (e.g. by the
    // dictionary popup) — keyed by entry id, so the same entry's definitions
    // are translated only once instead of on every reveal.
    const cached = getL1CachedEntry(l2Code, l1.code, sw.id);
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
        (sw as { head?: string }).head,
        sw.context?.form,
        ...(sw.instances ?? []).map((i) => i.form),
      ].filter((f): f is string => typeof f === 'string' && !!f && f !== '?')),
    ];

    // lookupL1Text dedupes concurrent fetches and caches each result by entry
    // id, so the popup and this back side always share the exact translation.
    let cancelled = false;
    (async () => {
      for (const candidate of candidates) {
        if (cancelled) return;
        const results = await lookupL1Text(candidate, l2Code, l1.code).catch(() => []);
        // Only accept the exact saved entry — a text-lookup can return a
        // different entry (e.g. EDICT instead of the saved LLM entry) and
        // would make the bookmark read "not saved".
        const match = results.find((e) => isSameEntryId(sw.id, e.id, baseCode(l2.code))) ?? null;
        if (match) {
          const normalized = match.id === sw.id ? match : { ...match, id: sw.id };
          setL1CachedEntry(l2Code, l1.code, normalized);
          setL1Entry(normalized);
          const snapshot = createSavedEntrySnapshot(sw.id, baseCode(l2.code), l1.code, normalized);
          if (!latestPilot.current && snapshot) rememberEntrySnapshot(l2Code, sw.id, snapshot);
          return;
        }
      }
      if (!cancelled) setL1Entry(null);
    })();
    return () => { cancelled = true; };
  }, [showDefinition, isSpellLike, currentIndex, cards, l1.code, l2Code, l1Entry?.id, currentEntry?.id]);

  // ── Resolve the exact saved entry before showing the back side ──
  // The batch lookup caches curated entries by text; a saved LLM-generated
  // entry may not be in the cache yet, so fetch it by its exact id on reveal.
  // Never render a different entry under the saved word's id — that makes
  // the bookmark read "not saved" for an entry that is actually saved.
  useEffect(() => {
    const sw = currentCard?.word;
    if (!sw || fallbackEntry || l1Entry?.id === sw.id) return;
    // Run on reveal, and also while a single-char scrabble card is waiting for
    // its entry's phonetics (the test runs before reveal, so the exact-id fetch
    // — the only path to an LLM entry — must fire early).
    if (!showDefinition && !scrabbleEntryPending) return;
    const id = sw.id;
    // An English cache hit must not block the L1 fetch — the whole point of
    // this effect is to replace the English definitions with translated ones.
    const cachedL1 = getL1CachedEntry(l2Code, l1.code, id);
    if (cachedL1 && isSameEntryId(id, cachedL1.id, baseCode(l2.code))) {
      const normalized = cachedL1.id === id ? cachedL1 : { ...cachedL1, id };
      setL1Entry(normalized);
      const snapshot = createSavedEntrySnapshot(id, baseCode(l2.code), l1.code, normalized);
      if (!latestPilot.current && snapshot) rememberEntrySnapshot(l2Code, id, snapshot);
      return;
    }

    let cancelled = false;
    setExactEntryLoading((prev) => ({ ...prev, [id]: true }));
    (async () => {
      const base = baseCode(l2.code);
      const form = firstLookupForm(sw);
      log('[review] exact-entry resolve', {
        id,
        form,
        forms: sw.forms,
        contextForm: sw.context?.form,
        instanceForms: (sw.instances ?? []).map((i) => i.form),
      });
      let exactFound = false;
      try {
        const decomposed = decomposeWordId(id, base);
        if (decomposed) {
          const res = await fetch(
            `${PYTHON_API_URL}/dictionary/entry?l2=${base}&dict=${encodeURIComponent(decomposed.dict)}&id=${encodeURIComponent(decomposed.id)}&l1=${baseCode(l1.code)}`,
          );
          if (res.ok) {
            const data = await res.json();
            const entry = data?.entry as DictionaryEntry | undefined;
            const matches = !!entry && isSameEntryId(id, entry.id, base);
            log('[review] exact-entry fetch', {
              id,
              dict: decomposed.dict,
              entryId: entry?.id,
              status: res.status,
              matches,
            });
            if (!cancelled && matches) {
              // Cache under the saved id even when the API returns the scoped
              // form (e.g. "ja-…" for a saved "llm-ja-…" id).
              const normalized = entry.id === id ? entry : { ...entry, id };
              setCachedEntryById(l2Code, normalized);
              // The /dictionary/entry response was requested with the user's
              // L1, so it is already translated — promote it to the L1 entry.
              setL1CachedEntry(l2Code, l1.code, normalized);
              setL1Entry(normalized);
              const snapshot = createSavedEntrySnapshot(id, base, l1.code, normalized);
              if (!latestPilot.current && snapshot) rememberEntrySnapshot(l2Code, id, snapshot);
              exactFound = true;
            }
          }
        }
      } catch {
        // Network failure — fall through to the text-lookup fallback.
      }

      if (!cancelled && !exactFound) {
        const popup = findSavedLlmPopupQuery(id, base, sw);
        if (popup) {
          try {
            const results = await lookupL1Text(popup.text, l2Code, l1.code, popup.surface);
            const restored = findReviewEntry(id, base, results);
            if (!cancelled && restored?.dictionary?.id === 'llm') {
              setFallbackEntry(restored);
              setRecoveredEntryId(id);
              const snapshot = createSavedEntrySnapshot(id, base, l1.code, restored, true);
              if (!latestPilot.current && snapshot) rememberEntrySnapshot(l2Code, id, snapshot);
              exactFound = true;
            }
          } catch { /* keep exact-only fallback */ }
        }
      }

      // The saved id may be stale (e.g. the dictionary was updated and the old
      // EDICT row no longer resolves). Search saved forms only for the exact ID; never substitute another sense.
      if (!cancelled && !exactFound) {
        const pickBest = (results: DictionaryEntry[]): DictionaryEntry | undefined =>
          findReviewEntry(id, base, results);

        const candidates = [
          ...new Set([
            form,
            ...(sw.forms ?? []),
            sw.context?.form,
            ...(sw.instances ?? []).map((i) => i.form),
          ].filter((f): f is string => typeof f === 'string' && !!f && f !== '?')),
        ];
        let cacheFound: DictionaryEntry | undefined;
        for (const candidate of baseCode(l1.code) === 'en' ? candidates : []) {
          const fromCache = pickBest(getCachedEntries(base, candidate) ?? []);
          if (fromCache) {
            cacheFound = fromCache;
            break;
          }
        }
        if (cacheFound) {
          log('[review] fallback cache hit', { id, candidate: cacheFound.id, head: cacheFound.head });
          setFallbackEntry(cacheFound);
          // Batch cache definitions are English; only persist them as English.
          const snapshot = createSavedEntrySnapshot(id, base, 'en', cacheFound);
          if (!latestPilot.current && snapshot) rememberEntrySnapshot(l2Code, id, snapshot);
        } else {
          try {
            for (const candidate of candidates) {
              if (cancelled) break;
              const results = await lookupL1Text(candidate, l2Code, l1.code);
              log('[review] fallback lookup', {
                id,
                candidate,
                count: results.length,
                results: results.map((r) => ({ id: r.id, head: r.head, match_type: r.match_type })),
              });
              const found = pickBest(results);
              if (!cancelled && found) {
                setFallbackEntry(found);
                const snapshot = createSavedEntrySnapshot(id, base, l1.code, found);
                if (!latestPilot.current && snapshot) rememberEntrySnapshot(l2Code, id, snapshot);
                break;
              }
            }
          } catch {
            // Keep the no-definition state.
          }
        }
        if (!cancelled && !exactFound && !cacheFound) {
          log('[review] no definition after fallback', { id });
        }
      }
      if (!cancelled) {
        setExactEntryLoading((prev) => ({ ...prev, [id]: false }));
      }
    })();
    return () => { cancelled = true; };
  }, [
    showDefinition,
    scrabbleEntryPending,
    currentCard?.word.id,
    currentEntry,
    fallbackEntry,
    l2Code,
    l1.code,
    l2.code,
  ]);

  // Clear L1 entry when card changes
  useEffect(() => {
    setL1Entry(null);
    setFallbackEntry(null);
  }, [currentCard?.word.id]);

  // ── Auto-translate context text after the definition test (or back reveal) ──
  // The translation shows on the SRS review card regardless of the user's
  // display.translation setting — the review surface always shows the
  // translation, unlike the video/reader surfaces which respect the toggle.
  useEffect(() => {
    if(contextTranslationOwner!==translationOwner){setContextTranslationOwner(translationOwner);setContextTranslation(null);}
    if (!showContextTranslation||!translationOwner) {setContextTranslation(null);setContextTranslating(false);return;}

    const ctxText = currentCard?.word.context?.text;
    const savedTranslation = currentCard?.word.context?.translation;
    // When the learner's L1 == L2 (zh/zh-Hans/zh-Hant are equivalent), the
    // context "translation" is the same language and — with the target bolded —
    // would leak the blanked word in spell mode. In that case we always fetch a
    // contextual rephrasing of the target word (server `rephrase_term`) instead
    // of a sentence translation, and we ignore any saved translation.
    if (!ctxText) {
      setContextTranslation(null);
      setContextTranslating(false);
      return;
    }

    const targetForm = currentCard?.word.context?.form
      ?? currentCard?.word.forms[0]
      ?? currentCard?.word.id;
    // Pre-mark the exact source surface. The general API's form matcher
    // intentionally searches substrings, which is unsuitable for review.
    const markedText = targetForm && markReviewTranslationText(ctxText, targetForm, l2Code)
      || (currentCard && markReviewTranslationText(ctxText, resolveSurfaceFor(currentCard), l2Code));
    if (!sameLangRephrase && !markedText && savedTranslation) {
      setContextTranslation(null);
      setContextTranslating(false);
      return;
    }

    let cancelled = false; const controller=new AbortController();
    const fetchTranslation = async () => {
      setContextTranslating(true);
      try {
        // A premarked sentence has its own cache key (old substring-bold
        // cached translations cannot be reused). Only rephrasing needs form.
        const res = await authenticatedTranslationFetch(translationOwner,`${PYTHON_API_URL}/translate`, {
          signal:controller.signal,
          method: 'POST',
          headers: { 'Content-Type': 'application/json','X-LP-Surface':'review' },
          body: JSON.stringify({
            text: sameLangRephrase ? ctxText : markedText || ctxText.replace(/\*\*/g, ''),
            l1: baseCode(l1.code),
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
              wordId: currentCard?.word.id,
              head: wordForm,
              source: sameLangRephrase ? 'rephrase-api' : 'api',
              length: translated.length,
            });
          }
        }
      } catch { /* network error — silently ignore */ }
      finally {
        if (!cancelled) setContextTranslating(false);
      }
    };
    fetchTranslation();
    return () => { cancelled = true; controller.abort(); };
  }, [translationOwner,contextTranslationOwner,showContextTranslation, sameLangRephrase, currentCard?.word.context?.text, currentCard?.word.context?.form, l2Code, l1.code, resolveSurfaceFor]);

  // ── Render states ──

  // For authenticated users, wait for the row-API hydration to finish
  // (even when the account is genuinely empty) so we don't flash a false
  // "no cards to review" state while the cloud store is still loading.
  //
  // `initializing` (the auto-init loop minting today's new cards) only gates
  // the loading state while there is NOTHING to show. It used to gate
  // unconditionally, so a background sync that minted a card — or the mobile
  // pull-merge that re-created one — replaced the whole review surface with a
  // spinner and unmounted the card the learner was answering (SPEC-066 sync
  // isolation). New cards join the session deck when the learner advances.
  const isLoading = status === 'loading' || !settingsLoaded || !settingsCloudHydrated || !wordsLoaded || !srsLoaded
    || (initializing && cards.length === 0)
    // Same "nothing to show" guard for the level lookup: the deck is waiting
    // for today's new-card levels, and there is no card to display yet.
    || (!levelsReady && cards.length === 0)
    || (status === 'authenticated' && (!cloudHydrated || !srsCloudHydrated));

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <BookOpen className="w-12 h-12 text-muted-foreground" />
        <p className="text-muted-foreground">{t('msg.sign_in_to_review')}</p>
        <Link href="/login">
          <Button>{t('action.sign_in')}</Button>
        </Link>
      </div>
    );
  }

  // No saved words at all
  if (l2SavedWords.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <BookOpen className="w-12 h-12 text-muted-foreground" />
        <h2 className="text-xl font-semibold">{t('msg.no_words_to_review')}</h2>
        <p className="text-muted-foreground text-center max-w-md">
          {t('msg.save_words_to_build_deck')}
        </p>
        <Link href={`/${l1.code}/${l2.code}/explore`}>
          <Button>{t('action.explore_videos')}</Button>
        </Link>
      </div>
    );
  }

  // Translated day words for the next-review label — the util cannot localize
  // them itself (Hermes has no Intl.RelativeTimeFormat).
  const dayWords = {
    today: t('time.today'),
    tomorrow: t('time.tomorrow'),
    yesterday: t('time.yesterday'),
  };

  // Shared completion/no-due state: the same screen whether the learner
  // just completed today's deck or opened Review with nothing due.
  if (justCompleted || cards.length === 0) {
    const langCards: Record<string, SrsFields> = store.cards[l2Code] ?? {};
    const nextDue = Object.values(langCards)
      .filter((c) => c.due > Date.now())
      .sort((a, b) => a.due - b.due)[0];

    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <CheckCircle2 className="w-12 h-12 text-green-500" />
        <h2 className="text-xl font-semibold">{t('msg.all_done_for_now')}</h2>
        <p className="text-muted-foreground text-center whitespace-pre-line max-w-xl">
          {t('msg.no_cards_due_desc', {
            total: Object.keys(langCards).length,
            deck: l2.name,
            followUp: nextDue
              ? t('msg.next_review_date', {
                  date: formatNextDueLabel(nextDue.due, l1.code, new Date(), dayWords),
                })
              : t('msg.save_more_words'),
          })}
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link href={`/${l1.code}/${l2.code}/saved-words`} className={buttonVariants({ variant: 'outline' })}>
            <Bookmark className="size-4" /> {t('title.saved_words')}
          </Link>
          <Link href={`/${l1.code}/${l2.code}/dashboard`} className={buttonVariants({ variant: 'outline' })}>
            <LayoutDashboard className="size-4" /> {t('title.dashboard')}
          </Link>
        </div>
      </div>
    );
  }

  if (!currentCard) return null;

  // Prefer the L1-translated entry (fetched on reveal for non-English users)
  // over the cached English-only entry from batch lookup.
  const entry = l1Entry ?? fallbackEntry ?? currentCard.entry;

  /** One-line meaning aid for the spell/scrabble card front (SPEC-066): the
   *  entry's definitions, semicolon-joined, shown under the context translation
   *  (also shown pre-test in those modes by design). Suppressed when L1 == L2 —
   *  the rephrase guard above exists so the target word never appears, and a
   *  definition written in the target language would break that. */
  const definitionLine = isSpellLike && !sameLangRephrase
    ? formatDefinitionList(entry?.definitions, l1.code)
    : '';
  const wordCtx = currentCard.word.context ?? { form: wordForm, text: '', textTitle: '' };
  const srs = currentCard.srs;
  /** Muted first-character hint for the spell-mode input (reading or answer),
   *  with its kind (phonetic vs orthographic) so the label matches the hint. */
  const spellHintInfoValue = effectiveMode === 'spell'
    ? spellHintInfo(
        currentCard.word.context?.text ?? '',
        currentCard.word,
        wordForm,
        entry,
        l2Code,
        spellingSurface || undefined,
      )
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
   *  the exact text the learner is asked to type. Computed inline (not a hook)
   *  because it sits after the `!currentCard` early-return guard. */
  const spellExpectedLen = effectiveMode === 'spell' && currentCard
    ? Array.from(
        spellingSurface
          || spellBlankText(
              currentCard.word.context?.text ?? '',
              currentCard.word,
              wordForm,
              entry,
              l2Code,
            ),
      ).length
    : 0;
  /** The correct scrabble answer — the scrabble mode derives its letter blocks
   *  (and shuffle) from this exact string, so the block count matches the
   *  spelling test. For a single-character answer this is the matched entry's
   *  phonetics (see scrabbleAnswerText); otherwise it is the blanked word. */
  const scrabbleAnswer = effectiveMode === 'scrabble' && currentCard
    ? scrabbleAnswerText(
        currentCard.word.context?.text ?? '',
        currentCard.word,
        wordForm,
        entry,
        l2Code,
        spellingSurface || undefined,
      )
    : '';
  // Keep later tests hidden until the preceding test has been answered; the
  // current (first unanswered) slot renders its own status below.
  const visibleTestSlots = testSlots.slice(0, testQuestionIndex + 1);

  // The controller has no store access. Every action acts on this render's
  // existing controls and respects the page's current card and test slot.
  const nextPractice = () => {
    if (!reviewPilot || !showDefinition || panels.player || panels.popup) return false;
    setProjection(null);
    changeReviewMode(reviewMode, false);
    if (currentIndex + 1 >= cards.length) setPracticeDone(true);
    else setCurrentIndex(currentIndex + 1);
    return true;
  };
  const guardedAction = async (kind: 'rate' | 'undo' | 'resolve', quality?: Rating) => {
    if (!writable || guard.busy || panels.player || panels.popup) return false;
    if (kind !== 'resolve' && guard.pending) return false;
    if (kind === 'rate' && (!showDefinition || practiceDone || !quality || rated ||
      !savedIdsRef.current.has(currentCard.word.id))) return false;
    if (kind !== 'rate' && guardedTurn.current?.scope !== guardedScope) return false;
    const previousTurn = guardedTurn.current;
    if (kind === 'rate') priorGuardedTurn.current = previousTurn;
    if (kind === 'rate') guardedTurn.current = {
      deck: dueCards,
      scope: guardedScope, index: currentIndex, wordId: currentCard.word.id,
      presentation: captureReviewAnswerSnapshot(guardedScope, currentCard.word.id, answerPresentation.current),
    };
    const turn = guardedTurn.current;
    if (!turn || turn.deck[turn.index]?.word.id !== turn.wordId ||
        (kind === 'resolve' && (guard.pending?.wordId !== turn.wordId || guard.pending.l2 !== l2Code))) return false;
    const resolvingRate = kind === 'resolve' && guard.pending?.kind === 'rate';
    setRated(true);
    try {
      const receipt = kind === 'rate'
        ? await guard.rate(l2Code, turn.wordId, currentCard.srs, quality!)
        : kind === 'undo' ? await guard.undo(l2Code) : await guard.resolve();
      if (guardedScopeRef.current !== turn.scope || receipt.wordId !== turn.wordId ||
          receipt.l2 !== l2Code) return false;
      // Indices belong to the submitted deck, never to a re-sorted live deck.
      setSessionDeck(turn.deck);
      setAdoptedDeckGen(deckGen);
      adoptGuardedReceipt(l2Code, receipt.wordId, receipt.state);
      setProjection(null);
      if (receipt.kind === 'undo') {
        const presentation = matchingReviewAnswer(turn.presentation, guardedScope, receipt.wordId);
        if (!presentation) return false;
        pendingAnswerRestore.current = turn.presentation;
        restoreAnsweredPresentation(presentation);
        setCurrentIndex(turn.index);
        setPracticeDone(false);
        guardedTurn.current = null;
        toast.success(t('review.rating_undone'));
      } else {
        // Same as ordinary review: only a confirmed receipt advances.
        // The guarded turn remains available for Undo on the next card.
        pendingAnswerRestore.current = null;
        changeReviewMode(reviewMode, false);
        if (turn.index + 1 >= turn.deck.length) setPracticeDone(true);
        else setCurrentIndex(turn.index + 1);
        toast(nextReviewLabelFor(receipt.state), {
          action: { label: t('action.undo'), onClick: () => { void guardActionRef.current('undo'); } },
          duration: 3000,
        });
      }
      return true;
    } catch {
      if (guardedScopeRef.current !== turn.scope) return false;
      if (resolvingRate && guard.outcome === 'never_applied') {
        const answer = matchingReviewAnswer(turn.presentation, guardedScope, turn.wordId);
        if (answer && savedIdsRef.current.has(turn.wordId)) {
          setSessionDeck(turn.deck);
          setAdoptedDeckGen(deckGen);
          setCurrentIndex(turn.index);
          setPracticeDone(false);
          pendingAnswerRestore.current = turn.presentation;
          restoreAnsweredPresentation(answer);
        }
        guardedTurn.current = priorGuardedTurn.current;
      } else if (!guard.pending) guardedTurn.current = previousTurn;
      toast.error(t('error.something_went_wrong'));
      return false;
    } finally { setRated(false); }
  };
  guardActionRef.current = guardedAction;
  const slot = testSlots[testQuestionIndex];
  const step = questionStep(effectiveMode, showDefinition, !!testStartedAt,
    scrabbleEntryPending || regeneratingKind !== null, slot);
  const writeState = () => ({
    writable, canUndo: writable && !!guard.lastRating && !guard.pending, writePending: !!guard.pending,
    writeOutcome: guard.outcome,
    ...(guard.pending ? {nextAction:'resolve', pendingKind:guard.pending.kind} : {}),
  });
  const connection = (reviewPilot || publicReviewMcp) && session.user?.email && (
    <ReviewConnection owner={session.user.id ? {id:String(session.user.id),l1:l1.code,l2:l2Code} : undefined} attention={pause=>pairedReviewInteraction(reviewSurface,pause)} key={l1.code+":"+l2Code} email={ownerHistory ? session.user.email+'|'+session.user.id : session.user.email} expires={practiceExpiry(session.user)}
      identity={JSON.stringify([l1.code,l2Code,currentCard.word.id,reviewMode,effectiveMode,testQuestionIndex,testRequestVersionRef.current,guard.pending?.operationId,step.phase,slot?.status,slot?.question?.choices,showDefinition,pilotTab])}
      panels={panels}
      state={() => practiceDone ? {learner,phase:'complete',remaining:0,...writeState()} : ({
        learner,l1:l1.code,l2:l2Code,remaining:cards.length-currentIndex,mode:reviewMode,effectiveMode,
        voice:{
          ...reviewTask(effectiveMode, testStartedAt && slot?.question ? slot.kind : undefined,
            effectiveMode === 'scrabble' && scrabbleAnswer !== (spellingSurface || spellBlankText(wordCtx.text ?? '', currentCard.word, wordForm, entry, l2Code)), l2Code),
          playback:reviewVoice.status(), canRequestSpeech:showDefinition && !panels.player,
        },
        awaitingNext:false, scrabble:panels.scrabble?.state(), ...step,
        ...(showDefinition || !isSpellLike ? {target:wordCtx.form || wordForm,context:wordCtx.text} :
          {hint:entry?.definitions?.[0]??null,context:null}),
        ...(showDefinition ? {tab:pilotTab,definitions:entry?.definitions,lemma:entry?.head,levels:entry?.levels,
          reading:entry ? pronunciationReadingOf(entry,l2Code) || null : null,
          entryId:entry?.id, levelBasis:entry?.levelBasis ?? null, partOfSpeech:entry?.part_of_speech,
          gender:entry?.classifier?.filter(c=>c.kind==='gender') ?? null,
          inflections:pilotTab==='inflections'?panels.inflections?.state():undefined,
          external:pilotTab==='external'?panels.external?.state():undefined,
          history:detailData?.history??null, historyMore:!!detailData?.next, detailStatus:detail.status,
          sentenceAI:ownerAI, sentencePending:detail.pending, explanation:detailData?.explanation??null,
          translation:contextTranslation??wordCtx.translation??detailData?.translation??null,
          source:wordCtx.textTitle??wordCtx.videoTitle??wordCtx.source?.title??null,
          provenance:{kind:wordCtx.readerKind??wordCtx.source?.capturedVia, cue:wordCtx.starttime,
            savedAt:currentCard.word.instances?.findLast(i=>i.context===wordCtx||JSON.stringify(i.context)===JSON.stringify(wordCtx))?.timestamp??currentCard.word.date,
            occurrences:currentCard.word.instances?.length??null},
          savedAt:currentCard.word.date,
          forms:currentCard.word.forms,lastReview:currentCard.srs.last_review,due:currentCard.srs.due,reps:currentCard.srs.reps,
          spelling:spellResult??null,
          correct:spellResult?.correct??testAnswers.at(-1)?.correct??null,
          ratingRecommendation:suggestedRating ? { rating:suggestedRating, ...suggestionEvidence } : null,
          projection, dailyLimit, newCardLimit, cardCounts,
          sentence:panels.sentence?.state(), popup:panels.popup?.state(),videos:pilotTab==='examples'?panels.videos?.state():undefined,
          corpus:pilotTab==='corpus'?panels.corpus?.state():undefined,player:panels.player?.state()}:{}),
        ...writeState(),
      })}
      act={async action=>{
        if(action.kind==='speak') {
          if(action.part==='stop'){reviewVoice.stop();return true;}
          if(!showDefinition||practiceDone||panels.player||guard.busy||guard.pending)return false;
          return reviewVoice.play(speak,l2Code,action.part==='target'?wordCtx.form||wordForm:wordCtx.text||'');
        }
        if(action.kind==='video'||action.kind==='rate'||action.kind==='undo'||action.kind==='next')reviewVoice.stop();
        if(action.kind==='rate')return guardedAction('rate',action.rating);
        if(action.kind==='undo'||action.kind==='resolve')return guardedAction(action.kind);
        if(practiceDone||guard.busy||guard.pending)return false;
        if(action.kind==='media'||action.kind==='seek')return panels.player?.act(action)??false;
        if(panels.player)return false;
        if (action.kind === 'dismiss' || action.kind === 'token')
          return showDefinition && !!panels.sentence?.act(action);
        if (panels.popup) return showDefinition && action.kind === 'sense' && panels.popup.act(action);
        if (action.kind === 'preview') {
          if (!showDefinition) return false;
          setProjection({rating:action.rating, due:fsrs.rate(currentCard.srs, action.rating).due});
          return true;
        }
        switch(action.kind){
          case 'historyMore':
            return showDefinition && detail.more();
          case 'sentence': {
            if(!showDefinition || !translationOwner || !ownerAI || !wordCtx.text || !action.confirmedCost)return false;
            if(action.feature==='translate' && (contextTranslation||wordCtx.translation||detailData?.translation))return false;
            const body = action.feature==='translate'
              ? {text:wordCtx.text,l1:baseCode(l1.code),l2:l2Code}
              : {cache:true,prompt:buildExplainBlockPrompt({
                  templates:{
                    header:t('prompt.explain_block_header'),item1:t('prompt.explain_block_item1'),
                    item2:t('prompt.explain_block_item2'),ticks:t('prompt.explain_ticks'),
                    contextLabel:t('prompt.explain_context_label'),textLabel:t('prompt.explain_text_label'),
                  },l2Code,l1Name:l1.name,l2Name:languageName(l2Code,l1.code),text:wordCtx.text,
                })};
            return detail.sentence(translationOwner, action.feature, body);
          }
          case 'markCorrect':
            if(!isSpellLike||!spellSubmitted||!spellResult||spellResult.correct)return false;
            handleMarkCorrect();return true;
          case 'skip':
            if(!slot||!['ready','error'].includes(slot.status)||showDefinition||testAnswers[testQuestionIndex])return false;
            handleSkipTest(slot.kind);return true;
          case 'regenerate':
            if(!slot||regeneratingKind!==null||!['error','ready'].includes(slot.status))return false;
            handleRegenerateTest(slot.kind);return true;
          case 'mode':changeReviewMode(action.mode);return true;
          case 'start':if(step.nextAction!=='start' && step.nextAction!=='waitForRecall')return false;handleReveal();return true;
          case 'choice': {
            if(step.nextAction!=='waitForAnswer'||testAnswers[testQuestionIndex]||testAnswered||
              effectiveMode!=='choose'||slot?.status!=='ready'||!slot.question||!action.confirmed)return false;
            const selected=confirmedChoice(slot.question.choices,action.number);
            if(!selected)return false;
            handleTestAnswer(selected,action.responseTimeMs);
            return true;
          }
          case 'answer':
            if(step.nextAction!=='waitForAnswer'||testAnswers[testQuestionIndex]||spellSubmitted)return false;
            if(effectiveMode==='choose'){
              if(!slot?.question?.choices.includes(action.text))return false;
              handleTestAnswer(action.text, action.responseTimeMs);
            }else if(effectiveMode==='spell'){setSpellText(action.text);await handleSpellSubmit(action.text,action.responseTimeMs)}
            else if(effectiveMode==='scrabble')return !!panels.scrabble?.act(action);
            else return false;
            return true;
          case 'reveal':
            if(showDefinition)return false;
            testRequestVersionRef.current+=1;setTestStartedAt(null);setTestSlots([]);setSuggestedRating(null);setShowDefinition(true);return true;
          case 'next':return !writable && nextPractice();
          case 'tab':
            if(!showDefinition||!entry)return false;
            if(action.tab==='inflections' && (!isInflectable(l2Code) || impliesNoInflection(l2Code,entry.part_of_speech)))return false;
            setPilotTab(action.tab);return true;
          case 'video':case 'filter':return !!(showDefinition&&pilotTab==='examples'&&panels.videos?.act(action));
          case 'corpus':return !!(showDefinition&&pilotTab==='corpus'&&panels.corpus?.act(action));
          default:return false;
        }
      }}/>
  );

  if (reviewPilot && practiceDone) return <div className="max-w-2xl mx-auto px-4 py-8">{connection}<h2>{t('msg.all_done_for_now')}</h2></div>;

  // Review-mode dropdown options (Mixed / Choose / Scrabble / Spell / Recall)
  // with icons.
  const MODE_OPTIONS = [
    { key: 'mixed' as const, label: t('review.mixed_mode'), Icon: Shuffle },
    { key: 'choose' as const, label: t('review.choose_mode'), Icon: ListChecks },
    { key: 'scrabble' as const, label: t('review.scrabble_mode'), Icon: Blocks },
    { key: 'spell' as const, label: t('review.spell_mode'), Icon: Keyboard },
    { key: 'recall' as const, label: t('review.recall_mode'), Icon: Brain },
  ];
  return (
    <div className="max-w-2xl mx-auto px-4 py-8">
      {connection}
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <Select disabled={rated || !!guard.pending} value={reviewMode} onValueChange={(v) => changeReviewMode(v as ReviewMode)}>
          <SelectTrigger className="w-[190px]">
            {/* SelectValue mirrors the selected item's content (icon + label) so
                the trigger shows the current mode's icon exactly once. */}
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {MODE_OPTIONS.map((m) => (
              <SelectItem key={m.key} value={m.key} textValue={m.label}>
                <span className="flex items-center gap-2"><m.Icon className="h-4 w-4" />{m.label}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-sm text-muted-foreground flex items-center gap-2 text-xs">
            {cardCounts.newCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-blue-500 inline-block" />
                <span className={`text-blue-600 dark:text-blue-400 tabular-nums ${currentCardState === 'new' ? 'underline decoration-2 underline-offset-4' : ''}`}>{cardCounts.newCount}</span>
              </span>
            )}
            {cardCounts.againCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-red-500 inline-block" />
                <span className={`text-red-600 dark:text-red-400 tabular-nums ${currentCardState === 'learning' || currentCardState === 'relearning' ? 'underline decoration-2 underline-offset-4' : ''}`}>{cardCounts.againCount}</span>
              </span>
            )}
            {cardCounts.reviewCount > 0 && (
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-green-500 inline-block" />
                <span className={`text-green-600 dark:text-green-400 tabular-nums ${currentCardState === 'review' ? 'underline decoration-2 underline-offset-4' : ''}`}>{cardCounts.reviewCount}</span>
              </span>
            )}
          </span>
      </div>

      {/* Card — reveal is button/keyboard-only: tapping the card no longer
          flips it (accidental taps revealed the answer before the user was
          ready). Rating stays on the explicit buttons below.
          No `select-none` here: it was added (821e570b, 2026-07-18) only to stop
          tap-gestures from selecting text, and those gestures were removed with
          the reveal change (aacce97a8, 2026-09-02). Leaving it on made every
          child — context sentence, definitions, examples, translations, test
          diagnostics — unselectable and uncopyable. Decorative annotations
          (ruby readings, the inline quick gloss, blanked-token underscores)
          keep their own `select-none` so a copied passage excludes them. */}
      <div
        className="bg-card border rounded-xl p-4 sm:p-8 mb-6 min-h-[220px] flex flex-col items-center justify-center"
      >
        {/* Context sentence — always visible, tokenized/interactive */}
        {wordCtx.text && (
          <div className="mb-4 text-left w-full">
            <TextActionMenu key={currentCard.word.id}
              text={wordCtx.text}
              l2Code={l2Code}
              l1Code={baseCode(l1.code)}
            >
              <ReviewPanels.Provider value={reviewPilot && showDefinition ? panels : null}>
              <TokenizedText
                text={wordCtx.text}
                l2Code={l2Code}
                highlightForm={wordCtx.form}
                highlightForms={highlightForms}
                highlightEntryIds={targetHighlightEntryIds}
                highlightSaved={false}
                strictReviewHighlight
                mode="normal"
                phoneticsOnHighlight={showDefinition}
                // Spell/scrabble modes ask for the written form, not the meaning:
                // the context translation is already shown pre-test by design, so
                // the target's quick gloss joins it (behind the learner's
                // quick-gloss setting) instead of waiting for the reveal.
                quickGlossOnHighlight={showDefinition || isSpellLike}
                quickGlossOnBlank={isSpellLike}
                blankHighlighted={isSpellLike && !spellSubmitted}
                context={wordCtx}
              />
              </ReviewPanels.Provider>
            </TextActionMenu>
            <SavedWordSource review context={wordCtx} date={currentCard.word.instances?.findLast(i=>i.context===wordCtx||JSON.stringify(i.context)===JSON.stringify(wordCtx))?.timestamp??currentCard.word.date} className="mt-2" />
            {showContextTranslation && (
              <>
              {sameLangRephrase ? (
                contextTranslating && !contextTranslation ? (
                  <TranslationSkeleton text={wordCtx.text} className="mt-2 border-t border-border pt-2" barClassName="h-3" />
                ) : contextTranslation ? (
                  // Same-language spell mode: a contextual rephrasing of the
                  // target word (server ensures the word itself never appears).
                  // Plain text — do not markdown-render or bold anything.
                  <div
                    className="mt-2 leading-relaxed text-muted-foreground border-t border-border pt-2"
                    style={{ fontSize: `${clampTranslationSize(tokenizedText.translationSize)}rem` }}
                  >
                    {contextTranslation}
                  </div>
                ) : null
              ) : (
                <>
                  {!wordCtx.translation && !contextTranslation && contextTranslating && (
                    <TranslationSkeleton text={wordCtx.text} className="mt-2 border-t border-border pt-2" barClassName="h-3" />
                  )}
                  {(wordCtx.translation || contextTranslation) && (
                    !contextTranslation && wordCtx.translation ? (
                      <p
                        className="mt-2 leading-relaxed text-muted-foreground border-t border-border pt-2"
                        style={{ fontSize: `${clampTranslationSize(tokenizedText.translationSize)}rem` }}
                      >
                        {wordCtx.translation.replace(/\*\*/g, '')}
                      </p>
                    ) : (
                      <div
                        className="mt-2 leading-relaxed text-muted-foreground border-t border-border pt-2"
                        style={{ fontSize: `${clampTranslationSize(tokenizedText.translationSize)}rem` }}
                      >
                        <ReactMarkdown
                          components={{
                            p: ({ children }) => <span>{children}</span>,
                            strong: ({ children }) => (
                              <strong className="font-semibold text-highlight-foreground">{children}</strong>
                            ),
                          }}
                        >
                          {contextTranslation ?? ''}
                        </ReactMarkdown>
                      </div>
                    )
                  )}
                </>
              )}
              {definitionLine && (
                <p
                  className="mt-1 leading-relaxed text-muted-foreground"
                  style={{ fontSize: `${clampTranslationSize(tokenizedText.translationSize)}rem` }}
                >
                  {definitionLine}
                </p>
              )}
              </>
            )}
          </div>
        )}

        {/* No saved context (e.g. word saved from dictionary search):
            show the headword itself so the reviewer knows what's being tested. */}
        {!wordCtx.text && (
          <div className="mb-4 p-3 bg-muted/50 rounded-lg w-full text-center">
            <p className="text-2xl font-bold text-foreground">{wordForm}</p>
          </div>
        )}

        {/* SRS info (compact) */}
        <p className="text-xs text-muted-foreground mb-4">
          {srs.reps === 0 ? t('review.srs_new') : t('review.srs_review', {count:srs.reps})}
          {srs.reps > 0 && srs.rating ? (
            <>{' · '}{Number.isFinite(srs.lastReview)&&srs.lastReview>0
              ? t.rich('review.srs_last_rated_at',{date:formatLastReviewedElapsed(srs.lastReview,(key,values)=>t(key,values)),rating:t(`review.${srs.rating}`),mark:chunks=><span className={{again:'text-red-600 dark:text-red-400',hard:'text-orange-600 dark:text-orange-400',good:'text-green-600 dark:text-green-400',easy:'text-blue-600 dark:text-blue-400'}[srs.rating!]}>{chunks}</span>})
              : t.rich('review.srs_last_rating',{rating:t(`review.${srs.rating}`),mark:chunks=><span className={{again:'text-red-600 dark:text-red-400',hard:'text-orange-600 dark:text-orange-400',good:'text-green-600 dark:text-green-400',easy:'text-blue-600 dark:text-blue-400'}[srs.rating!]}>{chunks}</span>})}</>
          ) : srs.reps > 0 && Number.isFinite(srs.lastReview) && srs.lastReview>0 ? (
            <>{' · '}{t('review.srs_last_reviewed',{date:formatLastReviewedElapsed(srs.lastReview,(key,values)=>t(key,values))})}</>
          ) : null}
        </p>

        {/* Test progress bar: counts down T = 10 s × totalTests once the
            session starts. Blue while more than 5 s × totalTests remain,
            green otherwise (SPEC-066). */}
        {!reviewPilot && ((effectiveMode === 'choose' && testStartedAt !== null && !rated)
          || (isSpellLike && testStartedAt !== null && !rated && !spellSubmitted)) && (
          <div className="mt-4 w-full">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full rounded-full transition-[width] duration-100 ${testBarBlue ? 'bg-blue-500' : 'bg-green-500'}`}
                style={{ width: `${testProgressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Test results stay on screen; each answered question is followed by
            the next. Questions are generated one at a time through the shared
            manager — a failing test shows its own error + retry + diagnostic
            and never blocks the other test's loading. */}
        {effectiveMode === 'choose' && testSlots.length > 0 ? (
          <div className="mt-4 w-full space-y-6 text-left">
            {visibleTestSlots.map((slot, slotIndex) => {
              const result = testAnswers[slotIndex];
              const isCurrent = slotIndex === testQuestionIndex;
              if (slot.status === 'ready' && slot.question) {
                return (
                  <div key={`${slot.kind}-${slotIndex}`} className="space-y-3 border-t border-border pt-4 first:border-t-0 first:pt-0">
                    <div className="flex flex-col gap-1">
                      <p className="break-words text-base leading-relaxed font-medium text-foreground">{displaySrsQuestionPrompt(slot.question, wordCtx.text, surfaceFormOf(currentCard.word, wordForm), t('review.test_definition_prompt'))}</p>
                      {/* Explicit per-test regeneration: the user can replace a
                          problematic definition or pronunciation test on its own
                          (disabled while another regeneration is in flight or
                          after rating). */}
                      <button
                        type="button"
                        onClick={() => handleRegenerateTest(slot.kind)}
                        disabled={rated || regeneratingKind !== null}
                        className="flex max-w-full items-center gap-1 self-end rounded-md px-2 py-1 text-right text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-default disabled:opacity-40"
                        title={t('review.regenerate_question')}
                      >
                        {regeneratingKind === slot.kind ? (
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span className="min-w-0 break-words">{t('review.regenerate_question')}</span>
                      </button>
                    </div>
                    {slot.question.choices.map((choice, index) => {
                      const isSelected = result?.answer === choice;
                      const isCorrectChoice = Boolean(result) && choice === slot.question!.correctAnswer;
                      const choiceClass = result
                        ? isCorrectChoice ? 'border-green-500 bg-green-500/10' : isSelected ? 'border-destructive bg-destructive/10' : 'border-border bg-background opacity-60'
                        : 'border-border bg-background hover:border-primary';
                      return (
                        <button key={`${choice}-${index}`} type="button" disabled={Boolean(result) || !isCurrent} onClick={() => handleTestAnswer(choice)} className={`w-full rounded-lg border px-4 py-3 text-left text-sm disabled:cursor-default ${choiceClass}`}>
                          <span className="mr-2 font-semibold">{String.fromCharCode(97 + index)}.</span>{choice}
                        </button>
                      );
                    })}
                    {result && <p className={`text-sm font-semibold ${result.correct ? 'text-green-600' : 'text-destructive'}`}>{result.correct ? t('review.answer_correct') : t('review.answer_incorrect')}</p>}
                  </div>
                );
              }
              if (slot.status === 'loading') {
                return (
                  <div key={`${slot.kind}-${slotIndex}`} className="flex items-center gap-2 border-t border-border pt-4 text-sm text-muted-foreground first:border-t-0 first:pt-0">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{t('review.loading_test')}</span>
                  </div>
                );
              }
              if (slot.status === 'retrying') {
                return (
                  <div key={`${slot.kind}-${slotIndex}`} className="flex items-center gap-2 border-t border-border pt-4 text-sm text-muted-foreground first:border-t-0 first:pt-0">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{t('review.trying_again')}</span>
                  </div>
                );
              }
              if (slot.status === 'skipped') {
                return (
                  <div key={`${slot.kind}-${slotIndex}`} className="border-t border-border pt-4 text-xs font-medium text-muted-foreground first:border-t-0 first:pt-0">
                    {t('review.test_skipped')}
                  </div>
                );
              }
              // Terminal error: generic message + retry / skip buttons row,
              // then the Diagnostic disclosure as its own full-width row below.
              return (
                <div key={`${slot.kind}-${slotIndex}`} className="border-t border-border pt-4 first:border-t-0 first:pt-0" role="alert">
                  <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
                    <p className="text-destructive">{t('review.test_error')}</p>
                    <div className="mt-2 flex items-center gap-4">
                      <button
                        type="button"
                        onClick={() => handleRegenerateTest(slot.kind)}
                        disabled={rated || regeneratingKind !== null}
                        className="rounded-md border border-destructive/40 px-3 py-1.5 text-sm font-medium hover:bg-destructive/10 disabled:opacity-40"
                      >
                        {t('action.try_again')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSkipTest(slot.kind)}
                        disabled={rated}
                        className="rounded-md border border-border px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted disabled:opacity-40"
                      >
                        {t('action.skip')}
                      </button>
                    </div>
                    <div className="mt-1 w-full">
                      <DiagnosticButton diagnostic={slot.diagnostic} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : effectiveMode === 'choose' ? (
          <Button onClick={handleReveal} variant="outline" size="lg" className="mt-4 gap-2">
            {t('review.start_test')}
          </Button>
        ) : isSpellLike && !showDefinition && !spellSubmitted ? (
          testStartedAt === null ? (
            scrabbleEntryPending ? (
              // The phonetics for a single-char scrabble answer come from the
              // matched entry, which is still being fetched — wait for it.
              <div className="mt-4 flex justify-center py-4" aria-label={t('review.loading_test')}>
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <Button onClick={handleReveal} variant="outline" size="lg" className="mt-4 gap-2">
                {t('review.start_test')}
              </Button>
            )
          ) : effectiveMode === 'spell' ? (
            <div className="mt-4 w-full space-y-3 text-center">
              <label htmlFor="spell-input" className="block text-sm font-medium text-foreground">{t('review.spell_prompt')}</label>
              <SpellCharInput
                value={spellText}
                onChange={setSpellText}
                onSubmit={() => void handleSpellSubmit()}
                expectedLength={spellExpectedLen}
                autoFocus
                id="spell-input"
                label={t('review.spell_prompt')}
                firstCharPlaceholder={spellPlaceholder ?? undefined}
              />
              <div className="flex justify-center">
                <Button onClick={() => void handleSpellSubmit()} disabled={!spellText.trim()} variant="default" className="w-full max-w-sm">
                  {t('review.submit')}
                </Button>
              </div>
              {spellHint && spellHintInfoValue && (
                <p className="text-xs text-muted-foreground">
                  {t(
                    spellHintInfoValue.kind === 'phonetic'
                      ? 'review.spell_hint_phonetic'
                      : 'review.spell_hint_orthographic',
                    { char: spellHint },
                  )}
                </p>
              )}
            </div>
          ) : (
            // Scrabble: no hint, no submit button — filling the last slot
            // auto-submits (the component calls handleScrabbleSubmit).
            <div className="mt-4 w-full space-y-3 text-center">
              <label htmlFor="scrabble-input" className="block text-sm font-medium text-foreground">{t('review.scrabble_prompt')}</label>
              <ReviewPanels.Provider value={reviewPilot ? panels : null}>
              <ScrabbleCharInput
                key={`scrabble-${scrabbleAnswer}-${spellArrange}`}
                answer={scrabbleAnswer}
                onSubmit={(arranged, responseTimeMs) => void handleScrabbleSubmit(arranged,responseTimeMs)}
                id="scrabble-input"
                label={t('review.scrabble_prompt')}
                keyboardEnabled={supportsScrabbleKeyboard(l2Code)}
              />
              </ReviewPanels.Provider>
            </div>
          )
        ) : !showDefinition && effectiveMode === 'recall' ? (
          <Button onClick={handleReveal} variant="outline" size="lg" className="mt-4 gap-2">
            {t('review.show_definition')}
          </Button>
        ) : null}

        {isSpellLike && spellSubmitted && spellResult && (
          <div className="mt-4 w-full text-left space-y-1">
            <p className={`text-sm font-semibold ${spellResult.correct ? 'text-green-600' : 'text-destructive'}`}>
              {spellResult.correct ? t('review.answer_correct') : t('review.answer_incorrect')}
            </p>
            {!spellResult.correct && (
              <>
                <p className="text-sm text-muted-foreground">{t('review.spell_your_answer', { answer: spellResult.submitted })}</p>
                <p className="text-sm text-muted-foreground">{t('review.spell_correct_answer', { answer: spellResult.answer })}</p>
                <button
                  onClick={handleMarkCorrect}
                  className="mt-1 inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {t('review.mark_correct')}
                </button>
              </>
            )}
          </div>
        )}

        {showDefinition && (
          <div className="mt-4 w-full text-left space-y-3">
            {entry ? (
              <>
              {(recoveredEntryId === currentCard.word.id || savedSnapshot?.recovered) && (
                <p className="text-xs text-muted-foreground">{t('review.recovered_definition')}</p>
              )}
              {entry === savedSnapshot?.entry && savedSnapshot.l1 !== l1.code && (
                <p className="text-xs text-muted-foreground">{savedSnapshot.l1.toUpperCase()}</p>
              )}
              <ReviewPanels.Provider value={reviewPilot ? panels : null}>
              <DictionaryEntryTabs
                {...(reviewPilot ? {activeTab:pilotTab,onTabChange:setPilotTab} : {})}
                entry={entry}
                showDefinitionTab
                embedded
                l2Code={l2Code}
                l1Code={baseCode(l1.code)}
                saveContext={{ ...wordCtx, form: wordCtx.form || wordForm }}
                contextText={wordCtx.text}
                contextForm={wordCtx.form}
                onCardClick={(e) => { const dictId = e.dictionary?.id ?? 'llm'; router.push(buildEntryRoute(l1.code, l2.code, dictId, e.id)); }}
              />
              </ReviewPanels.Provider>
              </>
            ) : exactEntryLoading[currentCard.word.id] ? (
              <div className="flex justify-center py-4"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
            ) : (
              <div className="space-y-2 text-center">
                <p className="text-muted-foreground italic text-sm">{t('review.no_definition_available')}</p>
                <Button variant="secondary" size="sm" className="gap-1.5"
                  aria-label={t('action.remove_from_saved')}
                  disabled={reviewPilot} onClick={() => removeSavedWord(l2Code, currentCard.word.id)}>
                  <SavedWordBookmark saved className="size-4" /> {t('label.saved')}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Rating buttons (only visible after reveal) */}
      {reviewPilot && !writable && showDefinition && <Button className="mt-4" onClick={nextPractice}>{t('action.next')}</Button>}
      {(!reviewPilot || writable) && showDefinition && (
        <>
          {/* Rating is never gated by plan: SRS review is a free feature, and
              the free tier's only limit is how many NEW cards a deck may
              introduce per day (ADR-0034 D4, revised 2026-09-16). */}
          <div className="grid grid-cols-4 gap-3">
            {RATING_LABELS.map(({ key, label, color, keyShortcut }) => (
              <button
                key={key}
                onClick={() => requestRating(key)}
                type="button"
                // Gecko can otherwise restore a runtime-disabled button on reload (SPEC-066).
                {...{ autoComplete: 'off' }}
                disabled={rated || !!guard.pending}
                className={`${color} ${suggestedRating && key !== suggestedRating ? 'opacity-50' : ''} text-white rounded-lg py-3 px-2 text-sm font-medium transition-all
                  hover:scale-105 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed
                  flex flex-col items-center gap-1`}
              >
                <span className="flex items-center gap-1.5">
                  {label}
                  <kbd className="inline-flex items-center justify-center w-5 h-5 rounded bg-white/20 text-xs font-mono">
                    {keyShortcut}
                  </kbd>
                </span>
                <span className="text-xs opacity-80">{currentCard ? nextReviewLabelFor(fsrs.rate(currentCard.srs, key)) : ''}</span>
              </button>
            ))}
          </div>

          {/* Keyboard shortcuts hint */}
          <p className="text-center text-xs text-muted-foreground mt-4">
            {t.rich('review.shortcut_hint', {
              k1: () => <kbd className="px-1 py-0.5 bg-muted rounded text-xs mx-0.5">1</kbd>,
              k2: () => <kbd className="px-1 py-0.5 bg-muted rounded text-xs mx-0.5">4</kbd>,
              space: () => <kbd className="px-1 py-0.5 bg-muted rounded text-xs mx-0.5">Space</kbd>,
              enter: () => <kbd className="px-1 py-0.5 bg-muted rounded text-xs mx-0.5">Enter</kbd>,
            })}
          </p>
        </>
      )}

      {/* SPEC-133 A8 — cross-surface hand-off. Only in the live review flow,
          at the very bottom (below the card and its dictionary tabs); never in
          the sign-in, "no saved words", "all done" or "no cards due" states. */}
      <p className="mt-8 text-center text-xs text-muted-foreground">
        {t.rich('promo.review_continue_mobile', {
          mobile: (chunks) => (
            <Link href="/get-apps#mobile" className="underline transition-colors hover:text-foreground">
              {chunks}
            </Link>
          ),
        })}
      </p>
    </div>
  );
}
