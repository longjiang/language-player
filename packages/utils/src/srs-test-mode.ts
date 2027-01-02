/** Multiple-choice test scoring shared by web and mobile review screens. */
import { languageNameFromCode, isPhoneticsEligible } from './language';
import { katakanaToHiragana } from './furigana';
import { mergePhraseTokens } from './merge-phrase-tokens';
import type { SrsCardState } from './fsrs-scheduler';
import { isSameEntryId, type LemmatizedToken } from '@langplayer/shared';

/** Review is tied to the exact saved sense; text search ranking cannot replace it. */
export function findReviewEntry<T extends { id: string }>(
  savedId: string,
  l2: string,
  entries: readonly T[],
): T | undefined {
  const match = entries.find((entry) => entry.id === savedId)
    ?? entries.find((entry) => isSameEntryId(savedId, entry.id, l2));
  return match && (match.id === savedId ? match : { ...match, id: savedId });
}

export type TestQuestionKind = 'definition' | 'pronunciation';

/** The user-selectable review mode dropdown values (web + mobile). */
export type ReviewMode = 'mixed' | 'recall' | 'choose' | 'spell' | 'scrabble';

/**
 * Resolve the ACTUAL behavior mode from the selector mode and a card's SRS
 * state. 'mixed' is the default mode: it picks a test style from the card's
 * progress — multiple choice for NEW cards (gentle scaffolding), scrabble for
 * a card reviewed exactly once (rearrange the shuffled characters), and spell
 * for a card reviewed more than once (type it). Returns the concrete behavior
 * mode, never 'mixed'.
 */
/**
 * Resolve the ACTUAL behavior mode from the selector mode and a card's SRS
 * state. 'mixed' is the default mode: it picks a test style from the card's
 * progress — multiple choice for NEW cards (gentle scaffolding), scrabble for a
 * card reviewed exactly once (rearrange the shuffled characters), and spell for
 * a card reviewed more than once (type it). Returns the concrete behavior mode,
 * never 'mixed'.
 */
export function resolveReviewMode(
  mode: ReviewMode,
  cardState: SrsCardState | null,
  reps = 0,
): Exclude<ReviewMode, 'mixed'> {
  if (mode === 'mixed') {
    if (cardState === 'new' || reps === 0) return 'choose';
    if (reps === 1) return 'scrabble';
    return 'spell';
  }
  return mode;
}

/** SPEC-154/066: warm only the immediate next choice card's first question,
 * after explicit intent and when the current card's last question is ready.
 * This keeps a guessed future request from blocking needed current work. */
export function nextReviewPrefetchKind(args:{
  active:boolean;intent:boolean;rated:boolean;
  currentMode:ReviewMode;nextMode:ReviewMode|null;
  currentKinds:readonly TestQuestionKind[];nextKinds:readonly TestQuestionKind[];
  slots:readonly {kind:TestQuestionKind;status:string}[];
}):TestQuestionKind|undefined{
  if(!args.active||!args.intent||args.rated||args.currentMode!=='choose'||args.nextMode!=='choose')return;
  const last=args.currentKinds.at(-1);
  if(!last||!args.currentKinds.every(kind=>args.slots.some(slot=>slot.kind===kind&&(slot.status==='ready'||slot.status==='skipped')))||!args.slots.some(slot=>slot.kind===last&&slot.status==='ready'))return;
  return args.nextKinds[0];
}

export interface SrsTestQuestion {
  kind: TestQuestionKind;
  prompt: string;
  choices: string[];
  correctAnswer: string;
}

// Match only a complete quoted passage, not a substring of the context. The
// model may choose different quote glyphs in different L1s.
const QUESTION_QUOTES = [
  ['"', '"'], ['“', '”'], ['„', '“'], ['«', '»'], ['「', '」'],
  ['『', '』'], ["'", "'"], ['‘', '’'], ['‚', '‘'], ['‹', '›'],
] as const;

function normalizeQuestionText(value: string): string {
  return value.normalize('NFC').replace(/\s+/gu, ' ').trim();
}

function withoutQuotedText(text: string, value: string): string | undefined {
  for (const [open, close] of QUESTION_QUOTES) {
    for (const afterOpen of ['', ' ']) {
      for (const beforeClose of ['', ' ']) {
        const quoted = open + afterOpen + value + beforeClose + close;
        const at = text.indexOf(quoted);
        if (at !== -1) return text.slice(0, at) + ' ' + text.slice(at + quoted.length);
      }
    }
  }
  return undefined;
}

/**
 * SPEC-066: presentation only. If a generated definition question quotes the
 * exact context already visible above it, use the existing localized compact
 * prompt. Never discard a different/additional passage or modify a cached
 * question, its answers, or its pronunciation counterpart.
 */
export function displaySrsQuestionPrompt(
  question: Pick<SrsTestQuestion, 'kind' | 'prompt'>,
  displayedContext: string | undefined,
  target: string,
  localizedTemplate: string,
): string {
  if (question.kind !== 'definition' || !displayedContext || !target || !localizedTemplate.includes('{word}')) {
    return question.prompt;
  }
  const context = normalizeQuestionText(displayedContext);
  const word = normalizeQuestionText(target);
  const withoutTerminalPunctuation = (text: string) => text.replace(/[.!?。！？؟]+$/u, '');
  const stem = withoutTerminalPunctuation(context);
  if (!word || !stem || stem === word || !context.includes(word)) return question.prompt;

  const prompt = normalizeQuestionText(question.prompt);
  // A model may omit or add a terminal full stop/question mark inside quotes.
  // Other wording (including mid-sentence punctuation) must stay identical.
  const repeated = [context, stem, ...['.', '。', '!', '！', '?', '？', '؟'].map((end) => stem + end)]
    .map((candidate) => withoutQuotedText(prompt, candidate))
    .find((rest) => rest !== undefined);
  if (repeated === undefined) return question.prompt;

  const withoutTarget = withoutQuotedText(repeated, word);
  // Require the same target to appear outside the repeated passage. Preserve
  // model wording if it asks about some other word instead.
  const wordAt = repeated.indexOf(word);
  const isWordCharacter = (char: string | undefined) => !!char && /[\p{L}\p{N}\p{M}]/u.test(char);
  const bareWord = wordAt !== -1
    && !isWordCharacter(repeated[wordAt - 1])
    && !isWordCharacter(repeated[wordAt + word.length]);
  const remainder = withoutTarget ?? (bareWord ? repeated.replace(word, () => ' ') : undefined);
  if (remainder === undefined) return question.prompt;
  // A different quoted phrase is pedagogical material, not duplicate chrome.
  // Don't treat apostrophes within contractions as quote delimiters.
  if (/["“”„«»「」『』‹›]|(?<![\p{L}\p{N}])['‘‚].*?['’‘](?![\p{L}\p{N}])/u.test(remainder)) {
    return question.prompt;
  }
  // Also preserve multi-question / additional passage text outside quotes.
  // Remove one terminal question/full-stop first; any other sentence
  // punctuation makes the generated question more than a simple one-liner.
  if (/[.!?。！？؟]/u.test(withoutTerminalPunctuation(remainder.trim()))) return question.prompt;
  return localizedTemplate.replace('{word}', () => target);
}

export interface SrsQuestionResponse {
  kind: string;
  question: string;
  correct_answer: string;
  confounders?: unknown[];
}

/**
 * Parse the JSON object returned by the SRS question prompt.
 *
 * Models occasionally wrap otherwise-valid JSON in a Markdown code fence even
 * though the prompt asks for JSON only. Accept both forms, including a fence
 * whose closing marker was omitted by a truncated response.
 */
export function parseSrsQuestionResponse(raw: unknown): SrsQuestionResponse {
  if (typeof raw !== 'string') {
    throw new Error('SRS test response was not text');
  }

  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)(?:\s*```)?$/i);
  const jsonText = (fenced?.[1] ?? trimmed).trim();
  const parsed: unknown = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('SRS test response was not a JSON object');
  }
  return parsed as SrsQuestionResponse;
}

/** Score a response using the review-mode time bands. */
export function scoreTestAnswer(correct: boolean, elapsedMs: number | null): 1 | 2 | 3 | 4 {
  if (!correct) return 1;
  if (elapsedMs === null) return 3;
  if (elapsedMs <= 5_000) return 4;
  if (elapsedMs <= 10_000) return 3;
  return 2;
}

/** Combine definition/pronunciation scores and map to an FSRS rating. */
export function testScoreToRating(score: number): 'again' | 'hard' | 'good' | 'easy' {
  const normalized = Math.max(1, Math.min(4, Math.floor(score)));
  return (['again', 'hard', 'good', 'easy'] as const)[normalized - 1]!;
}

/**
 * Grade a test result with the SPEC-066 marking rules:
 *
 * - each test scores 0 (wrong) or 1 (right);
 * - the total is scaled so a perfect score would be 2
 *   (`round(correctCount * 2 / numTests)`), so single- and multi-test cards
 *   share one 0–2 scale;
 * - a scaled score above 1 (i.e. 2, all tests correct) is time-adjusted:
 *   slower than 10s per test deducts a point, faster than 5s per test adds
 *   one;
 * - map points → again(0) / hard(1) / good(2) / easy(3).
 *
 * `correctCount` is the number of tests answered correctly; `totalTests` is
 * the number of tests shown (1 or 2); `totalMs` is the total time to complete
 * them.
 */
export function scoreTestResult(
  correctCount: number,
  totalTests: number,
  totalMs: number | null,
): 'again' | 'hard' | 'good' | 'easy' {
  const numTests = Math.max(1, totalTests);
  let points = Math.round((correctCount * 2) / numTests);
  if (points > 1 && totalMs !== null) {
    if (totalMs > 10_000 * numTests) points -= 1;
    else if (totalMs < 5_000 * numTests) points += 1;
  }
  points = Math.max(0, Math.min(3, points));
  return (['again', 'hard', 'good', 'easy'] as const)[points]!;
}

/** Languages whose native orthography does not reliably reveal pronunciation. */
export const DEEP_ORTHOGRAPHY_LANGUAGES = new Set([
  'zh', 'yue', 'ja', 'ko', 'ar', 'fa', 'he', 'hi', 'th', 'my', 'km', 'lo', 'ta', 'te', 'ml', 'bn',
]);

/**
 * Should this card include a pronunciation test?
 *
 * `word` is the **surface form as it appears in the context sentence** (may
 * be inflected): for Japanese, a kana-only surface (e.g. しかるべき) already
 * reveals its reading in the context, so the test is suppressed even when
 * the lemma (然るべき) contains kanji — the learner reads the surface, not
 * the lemma. Other deep-orthography L2s always test pronunciation.
 */
export function needsPronunciationTest(l2Code: string, word?: string): boolean {
  const base = (l2Code.split('-')[0] ?? '').toLowerCase();
  if (!DEEP_ORTHOGRAPHY_LANGUAGES.has(base)) return false;
  // Japanese kana-only words already reveal their reading; pronunciation testing
  // is useful when kanji create an orthography-to-reading ambiguity.
  if (base === 'ja' && word && !/[\u3400-\u4dbf\u4e00-\u9fff]/u.test(word)) return false;
  return true;
}

/**
 * Ordered test kinds for a card, pronunciation before definition.
 *
 * The pronunciation (reading) question comes first so the learner recalls the
 * sound of the word before the meaning; the definition question follows, then
 * the card is rated. Cards whose L2/orthography does not reveal pronunciation
 * get a single definition test only.
 */
export function getTestKinds(l2Code: string, word?: string): TestQuestionKind[] {
  return needsPronunciationTest(l2Code, word)
    ? ['pronunciation', 'definition']
    : ['definition'];
}

/** Minimal saved-word shape the review pages pass to the form helpers below. */
export interface SrsWordFormInfo {
  head?: string;
  forms?: string[];
  context?: { form?: string };
  instances?: Array<{ form?: string }>;
}

/**
 * The surface form as it appears in the saved context sentence (may be
 * inflected, e.g. 押し切られ). Used for the Japanese pronunciation-test
 * presence check: the learner reads this exact form in the context.
 */
export function surfaceFormOf(word: SrsWordFormInfo | undefined, fallback: string): string {
  if (!word) return fallback;
  return (
    word.context?.form
    ?? word.instances?.[word.instances.length - 1]?.form
    ?? fallback
  );
}

/**
 * The lemma (dictionary/head form) of a saved word, e.g. 押し切る for a
 * saved surface 押し切られ. The pronunciation test targets the lemma, never
 * the surface form — the learner is asked to recall the canonical reading.
 */
export function lemmaFormOf(word: SrsWordFormInfo | undefined, fallback: string): string {
  if (!word) return fallback;
  const head = word.head;
  if (typeof head === 'string' && head && head !== '?') return head;
  const first = word.forms?.[0];
  return typeof first === 'string' && first && first !== '?' ? first : fallback;
}

/**
 * The word the pronunciation question must probe, together with a guard that
 * keeps the question and the correct answer about the SAME word.
 *
 * SPEC-066 (2026-09-02 fix): `lemmaFormOf` infers the lemma from
 * `forms[0]` when the saved record has no explicit head — but `forms[]` is
 * length-sorted at save time, so `forms[0]` can be an inflected or kana
 * variant (研ぎすまし / 見せつけ) rather than the lemma (研ぎ澄ます /
 * 見せつける). The correct answer, however, is always the ground-truth
 * reading of the RESOLVED DICTIONARY ENTRY (the true lemma) — producing the
 * mismatch where 「研ぎすまし」怎么读? is answered with とぎすます.
 *
 * The fix: when the resolved entry exists, ITS headword is the lemma — use
 * it for the question. The saved-record inference is only a fallback for
 * cards whose entry cannot be resolved (and matches the old behavior then).
 */
export function pronunciationTargetOf(
  word: SrsWordFormInfo | undefined,
  fallback: string,
  entry?: { head?: string | null } | null,
): string {
  const entryHead = typeof entry?.head === 'string' ? entry.head.trim() : '';
  if (entryHead && entryHead !== '?') return entryHead;
  return lemmaFormOf(word, fallback);
}

/** Normalize an answer for duplicate-choice detection without changing display text. */
export function normalizeTestChoice(choice: string): string {
  return choice.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

/**
 * How many distractors the app asks the model for.
 *
 * It asks for a superset of what a question needs (5) because the model
 * reliably emits some candidates the app must reject — most often the correct
 * reading itself, or a truncated fragment of it (暗澹 → あんたん / あんた).
 * Filtering those still leaves enough to fill a 4-choice question, where asking
 * for exactly 3 made any single bad candidate fatal (SPEC-066).
 */
export const CONFOUNDER_CANDIDATE_COUNT = 5;

/** Distractors a finished multiple-choice question uses (4 choices total). */
export const CONFOUNDER_TARGET_COUNT = 3;

/** Hiragana + the long-vowel mark — the only characters a ja reading may use. */
const JAPANESE_READING = /^[\u3040-\u309fー\s]+$/;

function baseCodeOf(l2Code: string): string {
  return (l2Code.split('-')[0] ?? '').toLowerCase();
}

// ── Spell mode ────────────────────────────────────────────────────────────
//
// Spell mode asks the learner to type the exact surface/inflected form that is
// blanked in the context sentence. The base score is graded by string
// similarity (not a binary right/wrong), then the countdown timer always adds
// or deducts a point, then the result maps to the same four buttons as choose
// mode.
//
// The correct answer is derived from the context sentence itself using the same
// forms the context highlight matches (SPEC-066), so it is the exact text shown
// as the blank (e.g. たじろかせる) — never a reduced record form (たじろか).
// Matching is script-tolerant: Japanese folds hiragana ⇄ katakana, and Chinese
// (zh/yue) compares the simplified & traditional variants (built by the app via
// the same lazy OpenCC conversion the render layer uses).

/**
 * Normalized Levenshtein similarity in [0, 1] (1 = identical after
 * trim/case/whitespace normalization). Used to grade spell-mode answers.
 */
export function stringSimilarity(a: string, b: string): number {
  const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  const x = norm(a);
  const y = norm(b);
  if (x === y) return 1;
  if (x.length === 0 || y.length === 0) return 0;
  const m = x.length;
  const n = y.length;
  let prev = new Array(n + 1).fill(0).map((_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    const cur = new Array(n + 1).fill(0);
    cur[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
    }
    prev = cur;
  }
  return Math.max(0, Math.min(1, 1 - (prev[n] ?? 0) / Math.max(m, n)));
}

/** Hiragana (平仮名) → katakana (片仮名). Used for Japanese spell matching. */
export function hiraganaToKatakana(s: string): string {
  return s.replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
}

/** Hiragana/katakana variants of a Japanese string (original first, deduped). */
export function kanaVariants(text: string): string[] {
  return [...new Set([text, katakanaToHiragana(text), hiraganaToKatakana(text)])];
}

/**
 * Script variants of a string for script-tolerant comparison (original first,
 * deduped).
 *
 * - Japanese: hiragana ⇄ katakana (synchronous, trivial Unicode math).
 * - Chinese (zh/yue): simplified ⇄ traditional is app-side — the apps already
 *   lazily load OpenCC for the render layer, so they supplement with
 *   `toTraditional`/`toSimplified`; here we keep only the original.
 * - Everything else: unchanged.
 */
export function scriptVariants(text: string, l2Code: string): string[] {
  const base = (l2Code.split('-')[0] ?? '').toLowerCase();
  if (base === 'ja') return kanaVariants(text);
  return [text];
}

/**
 * Every form that could be the blanked surface of a saved word in its context
 * sentence (SPEC-066). Shared by `spellBlankText` and `spellSurfaceInTokens` so
 * the two agree on what "matches" the word in the sentence.
 */
function spellMatchableForms(
  word: SrsWordFormInfo | undefined,
  fallback: string,
  entry: {
    head?: string | null;
    alternate?: string | null;
    phonetic_detail?: { kana?: string } | null;
    han_script?: {
      simplified?: string;
      traditional?: string;
      kanji?: string | null;
      hanja?: string | null;
      hangul?: string;
      han?: string;
      hantu?: string;
    } | null;
  } | null | undefined,
): Set<string> {
  const candidates = new Set<string>();
  if (word) {
    if (word.head) candidates.add(word.head);
    for (const f of word.forms ?? []) if (f) candidates.add(f);
    if (word.context?.form) candidates.add(word.context.form);
    for (const inst of word.instances ?? []) if (inst.form) candidates.add(inst.form);
  }
  if (entry) {
    if (entry.head) candidates.add(entry.head);
    if (entry.alternate) candidates.add(entry.alternate);
    if (entry.phonetic_detail?.kana) candidates.add(entry.phonetic_detail.kana);
    const hs = entry.han_script;
    if (hs) {
      if (hs.simplified) candidates.add(hs.simplified);
      if (hs.traditional) candidates.add(hs.traditional);
    }
  }
  candidates.add(fallback);
  candidates.add(surfaceFormOf(word, fallback));
  candidates.add(lemmaFormOf(word, fallback));
  candidates.add(pronunciationTargetOf(word, fallback, entry));
  return candidates;
}

/**
 * The exact text that the context-sentence highlight blanks, derived with the
 * same logic as the highlight (SPEC-066): among the word's matchable forms
 * (saved forms, context/instance surface forms, head, the resolved entry's
 * head/alternate/kana/han_script variants) the longest form that actually
 * appears in the context wins — so `たじろかせる` beats `たじろか`. For Japanese
 * the context is folded to hiragana for matching but the returned text is the
 * exact substring as it appears in the sentence (so script matches the blank).
 * Falls back to `surfaceFormOf` when no form appears.
 */
export function spellBlankText(
  context: string,
  word: SrsWordFormInfo | undefined,
  fallback: string,
  entry: {
    head?: string | null;
    alternate?: string | null;
    phonetic_detail?: { kana?: string } | null;
    han_script?: {
      simplified?: string;
      traditional?: string;
      kanji?: string | null;
      hanja?: string | null;
      hangul?: string;
      han?: string;
      hantu?: string;
    } | null;
  } | null | undefined,
  l2Code: string,
): string {
  const base = (l2Code.split('-')[0] ?? '').toLowerCase();
  const fold = (s: string) => (base === 'ja' ? katakanaToHiragana(s) : s);
  const candidates = spellMatchableForms(word, fallback, entry);

  const foldedContext = fold(context);
  let best = '';
  let bestLen = -1;
  for (const c of candidates) {
    if (!c) continue;
    const fc = fold(c);
    if (!fc) continue;
    const idx = foldedContext.indexOf(fc);
    if (idx === -1) continue;
    const len = base === 'ja' ? fc.length : c.length;
    if (len > bestLen) {
      best = base === 'ja' ? context.slice(idx, idx + fc.length) : c;
      bestLen = len;
    }
  }
  return best || surfaceFormOf(word, fallback);
}

/**
 * Resolve the blanked surface from a **tokenized** context sentence.
 *
 * This is the robust path for records whose saved forms are all lemma-based and
 * therefore can't be matched as a literal substring in the sentence by
 * `spellBlankText`. A classic case (SPEC-066): a card saved before the surface
 * form was stored — e.g. the record carries the kanji lemma 傾げる and its
 * conjugations plus the kana lemma reading かしげる, while the sentence reads
 * `と首をかしげた。`. Since no recorded form equals the inflected surface
 * かしげた, `spellBlankText` falls back to the lemma and reports 傾げる.
 *
 * Tokenizing resolves it exactly the way the context highlight/blank does: the
 * token whose surface or lemma matches one of the matchable forms carries the
 * true surface in its `text`. Returns that surface, or `''` when no token
 * matches (callers then fall back to `spellBlankText`). The token shape accepts
 * the shared `LemmatizedToken` (`text` + `lemmas[].lemma`).
 */
export function spellSurfaceInTokens(
  tokens: Array<{ text: string; lemmas?: Array<{ lemma?: string }> }>,
  word: SrsWordFormInfo | undefined,
  fallback: string,
  entry: {
    head?: string | null;
    alternate?: string | null;
    phonetic_detail?: { kana?: string } | null;
    han_script?: {
      simplified?: string;
      traditional?: string;
      kanji?: string | null;
      hanja?: string | null;
      hangul?: string;
      han?: string;
      hantu?: string;
    } | null;
  } | null | undefined,
): string {
  const forms = spellMatchableForms(word, fallback, entry);
  for (const token of tokens) {
    const surface = token.text ?? '';
    if (!surface) continue;
    if (forms.has(surface)) return surface;
    for (const l of token.lemmas ?? []) {
      if (l?.lemma && forms.has(l.lemma)) return surface;
    }
  }
  return '';
}

/**
 * The blanked surface resolved from a tokenized context, **aligned with the
 * context highlight**.
 *
 * `spellSurfaceInTokens` reads the RAW token stream, so when the lemmatizer
 * fragments an inflected form it returns only the first fragment: MeCab
 * tokenizes そぐわなかった as そぐわ + なかっ + た, and since そぐわ is itself one
 * of the saved forms, the answer resolved to そぐわ — the learner typed the
 * highlighted そぐわなかった and was graded wrong.
 *
 * The context highlight never sees that fragmentation: `TokenizedText` runs
 * `mergePhraseTokens` first, collapsing every contiguous token span that
 * reconstructs to a saved form into one atomic token, and highlights that. This
 * helper runs the SAME merge (same phrase list = the word's matchable forms, so
 * the merged spans are exactly the ones that can highlight) before resolving, so
 * the answer, the character-box count, the hint, and the scrabble blocks all
 * describe the text the learner sees highlighted.
 *
 * Falls back to `spellSurfaceInTokens`' raw-token behavior when the tokens do not
 * tile `text` (the merge bails and returns its input), and returns `''` when
 * nothing matches — callers then fall back to `spellBlankText`.
 */
export function spellSurfaceInContext(
  text: string,
  tokens: Array<{ text: string; lemmas?: Array<{ lemma?: string }> }>,
  word: SrsWordFormInfo | undefined,
  fallback: string,
  entry: {
    head?: string | null;
    alternate?: string | null;
    phonetic_detail?: { kana?: string } | null;
    han_script?: {
      simplified?: string;
      traditional?: string;
      kanji?: string | null;
      hanja?: string | null;
      hangul?: string;
      han?: string;
      hantu?: string;
    } | null;
  } | null | undefined,
): string {
  const forms = spellMatchableForms(word, fallback, entry);
  // `mergePhraseTokens` is typed for the canonical `LemmatizedToken`, while this
  // helper accepts the same loose token shape as `spellSurfaceInTokens` (the
  // mobile tokenizer's local shape is looser). The merge only reads `text` and
  // `lemmas[].lemma`, and returns its input untouched when nothing merges.
  const merged = mergePhraseTokens(text, tokens as LemmatizedToken[], [...forms]);
  return spellSurfaceInTokens(merged, word, fallback, entry);
}

/**
 * The best `stringSimilarity` across every variant pair — the script-tolerant
 * match score. Used both by `scoreSpellResult` and to decide whether a typed
 * answer counts as "correct".
 */
export function bestScriptSimilarity(
  answerVariants: string[],
  correctVariants: string[],
): number {
  let best = 0;
  for (const a of answerVariants) {
    for (const c of correctVariants) {
      const sim = stringSimilarity(a, c);
      if (sim > best) best = sim;
    }
  }
  return best;
}

/**
 * Spell-mode time allowance.
 *
 * SPEC-066 originally gave spell mode a budget of T = 10 s and the same
 * 5 s / 10 s time bands as choose mode. The allowance was doubled
 * (2026-09-xx) because typing the exact blanked surface/inflected form —
 * often through a CJK IME — is much slower than tapping a multiple-choice
 * option. Both the visible countdown AND the grading bands scale together so
 * the blue/green bar stays consistent with the fast/slow scoring: budget
 * 20 s, fast < 10 s → easy, slow > 20 s → hard.
 */
export const SPELL_TEST_TOTAL_MS = 20_000;
export const SPELL_TEST_FAST_MS = 10_000;

/**
 * Grade a spell-mode answer with the SPEC-066 spell rules (2026-09-06 tighten;
 * 2026-09-xx time allowance doubled):
 *
 * - `answerVariants` / `correctVariants` are the script-folded alternatives for
 *   the user's submission and the blanked word (see `scriptVariants`); the best
 *   `stringSimilarity` across all pairs sets the base score;
 * - base points map similarity to 0–2, then the countdown only moves a
 *   *correct* answer (matching choose mode, which only time-adjusts a perfect
 *   score) so the fast bonus can never rescue a wrong or typo'd answer:
 *   - ≥ 0.9 → 2 (correct — essentially exact, script-folded); fast
 *     (< `SPELL_TEST_FAST_MS`) → 3 (easy), slow (> `SPELL_TEST_TOTAL_MS`) →
 *     1 (hard), else → 2 (good);
 *   - 0.7–0.9 → 1 (close — a small typo), regardless of time → hard;
 *   - < 0.7 → 0 (wrong), regardless of time → again;
 * - map points → again(0) / hard(1) / good(2) / easy(3) — the same button
 *   mapping as choose mode.
 */
export function scoreSpellResult(
  answerVariants: string[],
  correctVariants: string[],
  totalMs: number | null,
): 'again' | 'hard' | 'good' | 'easy' {
  const best = bestScriptSimilarity(answerVariants, correctVariants);
  let points = best >= 0.9 ? 2 : best >= 0.7 ? 1 : 0;
  if (points === 2 && totalMs !== null) {
    if (totalMs < SPELL_TEST_FAST_MS) points = 3;
    else if (totalMs > SPELL_TEST_TOTAL_MS) points = 1;
  }
  return (['again', 'hard', 'good', 'easy'] as const)[points]!;
}

// ── Scrabble mode ─────────────────────────────────────────────────────────
//
// Scrabble mode reuses the spell-mode flow (blanked context sentence, Start
// Test gate, countdown budget, script-tolerant grading via `scoreSpellResult`)
// but, instead of typing, the learner ARRANGES the answer's characters. The
// answer characters are shuffled into letter blocks (one block per character,
// same size as the spell character boxes); the learner drags a block onto a
// slot (or taps a block to send it to the first empty slot) until every slot
// is filled, at which point the answer is auto-submitted. No hint is shown.
//
// **Single-character answers are decided by LANGUAGE TYPOLOGY (SPEC-066).** In
// an inflecting language the blanked surface may be a non-head form whose
// reading is not the dictionary head's (surface 渋 しぶ via the saved lemma
// 渋い しぶい), so arranging the entry's phonetics would ask for a reading the
// sentence never shows. Those cards therefore decline scrabble and run as
// **spell mode** — the learner types the character, which is what was blanked.
// In a non-inflecting language a single character IS the word, so scrabble
// arranges its phonetics instead. See `NON_INFLECTING_LANGUAGES`,
// `scrabbleAnswerText`, and `scrabbleFallsBackToSpell`.

/**
 * Languages whose morphology is ANALYTIC (non-inflecting): a word's written
 * surface is also its dictionary form, so one character is a complete,
 * unambiguously-read word and arranging its phonetics is a meaningful test.
 *
 * Every language NOT in this set is treated as **inflecting**, which — for a
 * single-character answer only — makes scrabble decline the card so it runs as
 * **spell mode** (SPEC-066 single-character answers). Rationale: in an
 * inflecting language a single-character surface is often a non-head form, and
 * the dictionary head's reading then disagrees with the word as written in the
 * sentence (surface `渋` read しぶ, saved entry lemma `渋い` read しぶい), so the
 * arranged reading is not an answer the learner can derive from the context.
 *
 * Latin-script analytic languages are listed for completeness: for them
 * `isPhoneticsEligible` already suppresses phonetics, so the scrabble branch
 * runs as spell mode regardless of this classification.
 */
export const NON_INFLECTING_LANGUAGES = new Set([
  // Chinese and the other Han varieties — analytic, one glyph per morpheme.
  'zh', 'cmn', 'yue', 'nan', 'hak', 'wuu', 'hsn', 'cjy', 'cpx', 'czo', 'cdo',
  'czh', 'cng', 'gan', 'lzh', 'och', 'mnp', 'ltc',
  // Analytic Southeast Asian / neighbouring isolating languages.
  'th', 'km', 'lo', 'my', 'bo', 'dz', 'ii', 'ksw', 'mhx',
  // Analytic Latin-script languages (phonetics-suppressed — listed so the
  // classification stays correct if that ever changes).
  'ms', 'id', 'vi', 'za', 'hni',
]);

/**
 * True when the language inflects, i.e. is not in `NON_INFLECTING_LANGUAGES`.
 * Only consulted for single-character answers (see the Scrabble mode notes).
 */
export function isInflectingLanguage(l2Code: string): boolean {
  return !NON_INFLECTING_LANGUAGES.has((l2Code.split('-')[0] ?? '').toLowerCase());
}

export interface ScrabbleBlock {
  /** The character this block holds (one Unicode code point). */
  char: string;
  /** Stable identity so identical characters are distinct blocks. */
  id: number;
}

/**
 * The shuffled letter blocks for a scrabble answer, derived from the same
 * blanked surface form spell mode grades (`spellBlankText`). Each character is
 * a distinct block carrying a stable `id` so duplicate characters (e.g. っ in
 * いって) are separate draggable blocks. Shuffled with a Fisher–Yates over the
 * code-point array so CJK/emoji/surrogate pairs stay intact.
 *
 * `shuffle` must be called ONCE per test (on the Start Test action), not on
 * every render, so the block order stays put while the learner arranges.
 */
/** Fair choice order once per generated test, independent of answer identity. */
export function shuffleTestChoices<T>(choices: readonly T[], random: () => number = Math.random): T[] {
  const result=[...choices];
  for(let i=result.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[result[i],result[j]]=[result[j]!,result[i]!];}
  return result;
}

export function shuffleScrabbleBlocks(answer: string, random: () => number = Math.random): ScrabbleBlock[] {
  const chars = Array.from(answer);
  const blocks = chars.map((char, id) => ({ char, id }));
  // Fisher–Yates in place.
  for (let i = blocks.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const tmp = blocks[i]!;
    blocks[i] = blocks[j]!;
    blocks[j] = tmp;
  }
  return blocks;
}

/**
 * The shape of a dropped-in dictionary entry used by the scrabble helpers.
 * Structurally compatible with what `spellBlankText` / `pronunciationReadingOf`
 * accept, so a `DictionaryEntry` from the review pages can be passed as-is.
 */
export interface SrsScrabbleEntryLike {
  head?: string | null;
  pronunciation?: string;
  alternate?: string | null;
  phonetic_detail?: {
    kana?: string;
    pinyin?: string;
    romanization?: string;
    ipa?: string;
  } | null;
  han_script?: {
    simplified?: string;
    traditional?: string;
    kanji?: string | null;
    hanja?: string | null;
    hangul?: string;
    han?: string;
    hantu?: string;
  } | null;
}

/**
 * The string scrabble mode derives its letter blocks from.
 *
 * Normally identical to `spellBlankText` (the exact surface form blanked in the
 * context sentence). A SINGLE-character answer cannot be meaningfully arranged
 * — the learner would just tap the lone block to submit — so it is substituted
 * according to the language's typology:
 *
 * - **Non-inflecting language** (`!isInflectingLanguage`) → the matched
 *   dictionary entry's phonetics, so the blocks spell out the reading (e.g.
 *   pinyin `wǒ` for 我). The substitution only applies to phonetics-eligible
 *   languages (`isPhoneticsEligible`, e.g. Chinese/Thai — the languages whose
 *   orthography does not reveal their reading). For phonetics-suppressed
 *   languages (Latin-script, Burmese) the "phonetics" would only be the IPA / the
 *   same letter — not a meaningful block set — so those keep the blanked word
 *   and the caller falls back to spell mode for the card (see
 *   `scrabbleFallsBackToSpell`).
 * - **Inflecting language** (ja, ko, ru, ar, …) → no substitution: scrabble
 *   declines a single-character card and it runs as **spell mode** instead
 *   (SPEC-066), so these blocks are never rendered. The blanked surface is
 *   returned so this helper and `scrabbleFallsBackToSpell` agree on the answer.
 *
 * `surface` is an optional pre-resolved blanked surface (e.g. tokenized via
 * `spellSurfaceInContext`). When provided it replaces the `spellBlankText`
 * result so a lemma-only record still grades/derives the true inflected
 * surface (SPEC-066). When omitted, defaults to `spellBlankText`.
 */
export function scrabbleAnswerText(
  context: string,
  word: SrsWordFormInfo | undefined,
  fallback: string,
  entry: SrsScrabbleEntryLike | null | undefined,
  l2Code: string,
  surface?: string,
): string {
  const blanked = surface ?? spellBlankText(context, word, fallback, entry, l2Code);
  if (Array.from(blanked).length === 1) {
    // Inflecting language: a single-character card runs as spell mode
    // (SPEC-066), so no reading is arranged — return the blanked surface.
    if (isInflectingLanguage(l2Code)) return blanked;
    const reading = isPhoneticsEligible(l2Code) ? pronunciationReadingOf(entry, l2Code) : '';
    if (reading) return reading;
  }
  return blanked;
}

/**
 * True when a card whose resolved mode is `scrabble` should instead run as
 * **spell mode**. This is the spelling-time counterpart of
 * `scrabbleAnswerText`, and it fires in two cases, both scoped to a
 * **single-character** answer (a multi-character answer is always arrangeable):
 *
 * - **Inflecting language** (`isInflectingLanguage`) → always spell. The
 *   dictionary head's reading can disagree with the word as written in the
 *   sentence (surface `渋` しぶ vs the saved lemma `渋い` しぶい), so arranging
 *   the entry's phonetics would grade an answer the learner cannot derive from
 *   the context. The learner types the blanked character instead — which is
 *   exactly what the context blanked, and what "spell the missing word" means.
 *   This holds whether scrabble came from **Mixed** mode (`reps === 1`) or from
 *   the learner explicitly selecting Scrabble, so an explicit selection cannot
 *   start a one-block test.
 * - **No usable phonetics** → for a non-inflecting language whose matched entry
 *   exposes no reading, and for every phonetics-suppressed language (Latin
 *   script, Burmese), where the "phonetics" would only be the IPA or the same
 *   letter.
 */
export function scrabbleFallsBackToSpell(
  context: string,
  word: SrsWordFormInfo | undefined,
  fallback: string,
  entry: SrsScrabbleEntryLike | null | undefined,
  l2Code: string,
): boolean {
  const blanked = spellBlankText(context, word, fallback, entry, l2Code);
  if (Array.from(blanked).length > 1) return false;
  // Inflecting language: type the character, never arrange a reading.
  if (isInflectingLanguage(l2Code)) return true;
  const reading = isPhoneticsEligible(l2Code) ? pronunciationReadingOf(entry, l2Code) : '';
  return !reading;
}

/**
 * True when a single-char scrabble card still needs its matched dictionary
 * entry fetched — i.e. the entry is not loaded yet, so its phonetics (the
 * string the blocks are derived from) are not yet available. Used to gate the
 * exact-entry lookup on the review pages and to hold a spinner while it runs.
 *
 * This is deliberately distinct from `scrabbleFallsBackToSpell`: an unloaded
 * entry is a *wait*, not a *fall back* — the card stays in scrabble mode and
 * re-evaluates reactively once the entry arrives (and only then decides between
 * phonetic-scrabble and spell). `scrabbleFallsBackToSpell` is evaluated only
 * after the entry is loaded.
 *
 * Always false for an **inflecting language** (SPEC-066): a single-character
 * card there never becomes scrabble — it runs as spell mode, whose answer comes
 * from the context sentence rather than the entry — so there is no reading to
 * wait for and the card must never sit on the spinner.
 */
export function scrabbleNeedsEntryFetch(
  context: string,
  word: SrsWordFormInfo | undefined,
  fallback: string,
  entry: SrsScrabbleEntryLike | null | undefined,
  l2Code: string,
): boolean {
  // Inflecting language: single-char is spell mode — the entry is not the
  // source of the answer, so never wait for it.
  if (isInflectingLanguage(l2Code)) return false;
  if (entry) return false;
  return Array.from(spellBlankText(context, word, fallback, entry, l2Code)).length === 1;
}

/**
 * Languages whose orthography requires an IME (input-method composition) to
 * type on a standard keyboard — Chinese, Japanese, Korean, and the Han-script
 * Chinese varieties. For these, scrabble mode cannot offer a direct
 * "type the letter" path (the learner would have to compose each character
 * through an IME, which is precisely what the block arrangement avoids), so it
 * stays arrange-only.
 *
 * Every other L2 can be typed letter-by-letter on a physical keyboard (with
 * the appropriate layout), so scrabble mode additionally lets the learner fill
 * the slots by typing — and a keystroke moves a matching letter block into the
 * next available slot (SPEC-066 scrabble keyboard-fill).
 */
const IME_ORTHOGRAPHY_LANGUAGES = new Set([
  'zh', 'yue', 'ja', 'ko',
  // Han-script Chinese varieties: all composed via a CJK IME, gated out too.
  'lzh', 'nan', 'hak', 'wuu', 'hsn', 'cjy', 'cpx', 'czh', 'cdo', 'cng', 'gan', 'mnp',
]);

/**
 * True when the scrabble-mode input may accept a physical-keyboard fill in
 * addition to the block arrangement. False for languages that require an IME
 * (Chinese/Japanese/Korean and Han-script varieties) — see
 * `IME_ORTHOGRAPHY_LANGUAGES`. Both review platforms gate the keyboard-fill
 * path on this so a CJK card never offers direct typing.
 */
export function supportsScrabbleKeyboard(l2Code: string): boolean {
  const base = (l2Code.split('-')[0] ?? '').toLowerCase();
  return !IME_ORTHOGRAPHY_LANGUAGES.has(base);
}

export type SpellHintKind = 'phonetic' | 'orthographic';
export interface SpellHintInfo {
  /** The muted first character to show as the hint. */
  char: string;
  /**
   * Whether the hint derives from the reading (phonetic) or from the written
   * answer (orthographic). Drives the hint's label.
   */
  kind: SpellHintKind;
}

/**
 * The muted first-character hint shown under the spell-mode input.
 *
 * The hint's KIND decides both its label and its source (SPEC-066):
 *
 * - **phonetic** (reading) hint — only for phonetics-eligible languages
 *   (`isPhoneticsEligible`, e.g. Japanese/Chinese/Korean — see `language.ts`)
 *   when the matched **dictionary entry** exposes a reading
 *   (`pronunciationReadingOf`, i.e. EDICT kana / CEDICT pinyin /
 *   romanization). The character is the reading's first character, taken from
 *   the dictionary entry.
 * - **orthographic** (spelling) hint — otherwise: phonetics-suppressed
 *   languages (Latin-script, Burmese) or a phonetic-ruby language whose entry
 *   has no reading. The character is the first character of the **answer** —
 *   the exact text blanked in the context sentence (`spellBlankText`) — never
 *   the dictionary lemma — so the hint always matches the surface form the
 *   learner must type. The optional `ans` arg supplies a pre-resolved surface
 *   (e.g. from `spellSurfaceInContext`) so a lemma-only record still hints from
 *   the true inflected surface.
 *
 * Returns null when no hint applies: a single-character answer (its first char
 * would reveal the whole word) with no pronunciation hint available.
 */
export function spellHintInfo(
  context: string,
  word: SrsWordFormInfo | undefined,
  fallback: string,
  entry: {
    head?: string | null;
    pronunciation?: string;
    alternate?: string | null;
    phonetic_detail?: { kana?: string; pinyin?: string; romanization?: string; ipa?: string } | null;
    han_script?: {
      simplified?: string;
      traditional?: string;
      kanji?: string | null;
      hanja?: string | null;
      hangul?: string;
      han?: string;
      hantu?: string;
    } | null;
  } | null | undefined,
  l2Code: string,
  ans?: string,
): SpellHintInfo | null {
  // A pronunciation-based hint is only meaningful when the language supports
  // phonetic annotation (ruby/romanization). Latin-script languages and
  // Burmese are phonetics-suppressed, so they stay on the orthography hint.
  if (isPhoneticsEligible(l2Code)) {
    const reading = pronunciationReadingOf(entry, l2Code);
    if (reading) return { char: reading[0]!, kind: 'phonetic' };
  }
  // Orthographic hint is derived from the ANSWER (the blanked surface form),
  // not the dictionary lemma, so it always matches what the learner types.
  // `ans` is an optional pre-resolved surface (e.g. tokenized via
  // `spellSurfaceInContext`); when omitted it falls back to `spellBlankText`.
  const answer = ans ?? spellBlankText(context, word, fallback, entry, l2Code);
  if (answer.length > 1) return { char: answer[0]!, kind: 'orthographic' };
  return null;
}

/**
 * The ground-truth reading of a word for a pronunciation question.
 *
 * For EDICT (Japanese) the `pronunciation` field is ROMAJI (e.g. "soru"), not
 * the kana reading the test needs — the reading lives in `alternate` / the
 * `phonetic_detail.kana`. For CEDICT (Chinese) `pronunciation` is the pinyin,
 * so we use that. For Japanese we never fall back to romaji: the test is
 * hiragana-only, so a romaji "correct answer" would be rejected and the whole
 * question would fail. A Japanese entry with no kana reading returns '' so the
 * caller skips the pronunciation test rather than generating a broken one.
 */
export function pronunciationReadingOf(entry: {
  alternate?: string | null;
  pronunciation?: string;
  phonetic_detail?: { kana?: string; pinyin?: string; romanization?: string; ipa?: string } | null;
} | null | undefined, l2Code: string): string {
  if (!entry) return '';
  const base = (l2Code.split('-')[0] ?? '').toLowerCase();
  if (base === 'ja') {
    const kana = entry.alternate ?? entry.phonetic_detail?.kana ?? '';
    return typeof kana === 'string' ? kana.trim() : '';
  }
  if (base === 'zh' || base === 'yue') {
    const pinyin = entry.phonetic_detail?.pinyin ?? entry.pronunciation ?? '';
    if (pinyin) return pinyin.trim();
  }
  return (entry.pronunciation ?? '').trim();
}

/**
 * True when a pronunciation confounder is an "obvious wrong": it contains the
 * correct reading as a substring with extra characters (e.g. つきものぬ or
 * つきものだ from つきもの) or is a truncated fragment of it (e.g. もの or
 * つきも). A learner can dismiss these instantly, so they make the test
 * useless. Duplicates are already filtered before this runs.
 */
export function isObviousPronunciationWrong(choice: string, correctAnswer: string): boolean {
  const a = normalizeTestChoice(choice);
  const b = normalizeTestChoice(correctAnswer);
  if (!a || !b || a === b) return false;
  return (a.includes(b) && a.length > b.length) || (b.includes(a) && b.length > a.length);
}

/**
 * Validate a generated pronunciation question against the obvious-wrong rule.
 * Returns a human-readable reason when invalid, null when OK.
 */
export function validateSrsPronunciationChoices(question: {
  correctAnswer: string;
  choices: string[];
}): string | null {
  for (const choice of question.choices) {
    if (choice === question.correctAnswer) continue;
    if (isObviousPronunciationWrong(choice, question.correctAnswer)) {
      return `confounder "${choice}" is an obvious wrong — it extends or truncates the correct reading "${question.correctAnswer}"`;
    }
  }
  return null;
}

/**
 * Deterministic near-miss readings of a correct kana reading, best-first:
 *
 * 1. **促音 insertion** after the first mora (いちばん → いっちばん) — the most
 *    plausible misreading. Inserted only when the next mora starts with a
 *    consonant: っ cannot follow ん, a vowel, or another っ.
 * 2. **Voicing/devoicing** of each mora (いちばん → いちはん). ち↔ぢ and つ↔づ
 *    are deliberately absent: outside rendaku they read as misspellings rather
 *    than plausible readings, so they make poor confounders.
 * 3. **Gojūon vowel swaps** within the same row (あんたん → あんてん,
 *    あんとん) — the top-up of last resort when the model has not supplied
 *    enough usable candidates. A swapped reading is a plausible-looking
 *    misreading, never the correct reading itself.
 *
 * Appended long vowels are never produced: they contain the correct reading and
 * are rejected by `isObviousPronunciationWrong`.
 */
export function japaneseReadingVariants(correct: string): string[] {
  // ち↔ぢ and つ↔づ are deliberately absent: outside rendaku they read as
  // misspellings rather than plausible readings, so they make poor confounders.
  const VOICE: Record<string, string> = {
    か: 'が', が: 'か', き: 'ぎ', ぎ: 'き', く: 'ぐ', ぐ: 'く', け: 'げ', げ: 'け', こ: 'ご', ご: 'こ',
    さ: 'ざ', ざ: 'さ', し: 'じ', じ: 'し', す: 'ず', ず: 'す', せ: 'ぜ', ぜ: 'せ', そ: 'ぞ', ぞ: 'そ',
    た: 'だ', だ: 'た', て: 'で', で: 'て', と: 'ど', ど: 'と',
    は: 'ば', ば: 'は', ひ: 'び', び: 'ひ', ふ: 'ぶ', ぶ: 'ふ', へ: 'べ', べ: 'へ', ほ: 'ぼ', ぼ: 'ほ',
  };
  // Vowel row あ い う え お; a consonant row keeps the consonant and swaps the
  // vowel. や行 is incomplete in modern kana, so it only offers its own vowels.
  const GOJUON_ROWS = [
    'あいうえお', 'かきくけこ', 'さしすせそ', 'たちつてと', 'なにぬねの',
    'はひふへほ', 'まみむめも', 'やゆよ', 'らりるれろ', 'わをん',
    'がぎぐげご', 'ざじずぜぞ', 'だぢづでど', 'ばびぶべぼ', 'ぱぴぷぺぽ',
  ];
  // Vowels only start a mora for the あ行; ん is a mora without a vowel, so っ
  // can never precede it and it has no vowel to swap.
  const CONSONANT_ROWS = GOJUON_ROWS.slice(1);
  const isConsonantMora = (char: string) =>
    char !== 'ん' && CONSONANT_ROWS.some((row) => row.includes(char));

  const out: string[] = [];
  const seen = new Set<string>();
  const chars = [...correct];
  const push = (value: string) => {
    if (value === correct || seen.has(value)) return;
    seen.add(value);
    out.push(value);
  };

  // 1. 促音 insertion — only before a consonant mora.
  if (chars.length >= 2 && chars[1] && isConsonantMora(chars[1])) {
    push([chars[0]!, 'っ', ...chars.slice(1)].join(''));
  }

  // 2. Voicing / devoicing, one mora at a time.
  chars.forEach((char, index) => {
    const voiced = VOICE[char];
    if (!voiced) return;
    push([...chars.slice(0, index), voiced, ...chars.slice(index + 1)].join(''));
  });

  // 3. Gojūon vowel swaps, nearest vowel first (た → て, と, ち, つ).
  chars.forEach((char, index) => {
    if (char === 'ん') return;
    const row = GOJUON_ROWS.find((candidate) => candidate.includes(char));
    if (!row) return;
    const at = row.indexOf(char);
    [...Array.from({ length: row.length }, (_, i) => i)]
      .filter((other) => other !== at)
      .sort((a, b) => Math.abs(a - at) - Math.abs(b - at) || a - b)
      .forEach((other) => {
        push([...chars.slice(0, index), row[other]!, ...chars.slice(index + 1)].join(''));
      });
  });

  return out;
}

/** Why a model-supplied distractor was not usable. */
export type ConfounderRejectionReason = 'duplicate' | 'wrong-script' | 'obvious-wrong';

export interface RejectedConfounder {
  value: string;
  reason: ConfounderRejectionReason;
}

export interface PronunciationConfounderSelection {
  /** Up to `limit` usable, distinct distractors. */
  confounders: string[];
  /** Every candidate that was dropped, with the reason — surfaced in diagnostics. */
  rejected: RejectedConfounder[];
}

/**
 * Turn the model's distractor candidates into the choices of a pronunciation
 * question, instead of rejecting the whole question when one candidate is bad.
 *
 * The model is asked for `CONFOUNDER_CANDIDATE_COUNT` candidates, but it still
 * tends to include the correct reading itself (the most plausible "near-miss"
 * for a two-kanji word) or a truncated fragment of it. Previously a single such
 * candidate made the question unusable ("Invalid question choices"), and a
 * regeneration re-asked the same prompt, so the same candidates came back. Here
 * the bad candidates are dropped, and — for Japanese, whose reading space is
 * small — the set is topped up with deterministic near-miss readings so a
 * 4-choice question is still produced.
 *
 * Only when fewer than `limit` usable candidates remain (Japanese with no
 * variants left) is the caller told the question is unusable.
 */
export function selectPronunciationConfounders(
  correctAnswer: string,
  candidates: readonly unknown[],
  l2Code: string,
  options: { limit?: number; topUp?: boolean } = {},
): PronunciationConfounderSelection {
  const limit = options.limit ?? CONFOUNDER_TARGET_COUNT;
  const base = baseCodeOf(l2Code);
  const correct = correctAnswer.trim();
  const seen = new Set<string>([normalizeTestChoice(correct)]);
  const confounders: string[] = [];
  const rejected: RejectedConfounder[] = [];

  const accept = (raw: unknown) => {
    if (confounders.length >= limit) return;
    if (typeof raw !== 'string') return;
    const value = raw.trim();
    if (!value) return;
    const key = normalizeTestChoice(value);
    if (seen.has(key)) {
      rejected.push({ value, reason: 'duplicate' });
      return;
    }
    if (base === 'ja' && !JAPANESE_READING.test(value)) {
      rejected.push({ value, reason: 'wrong-script' });
      return;
    }
    if (isObviousPronunciationWrong(value, correct)) {
      rejected.push({ value, reason: 'obvious-wrong' });
      return;
    }
    seen.add(key);
    confounders.push(value);
  };

  for (const candidate of candidates) accept(candidate);

  if (options.topUp !== false && confounders.length < limit && base === 'ja') {
    for (const variant of japaneseReadingVariants(correct)) accept(variant);
  }

  return { confounders: confounders.slice(0, limit), rejected };
}

/**
 * Validate a generated definition question against the answer-length leak
 * (SPEC-066 test mode). The LLM tends to return the correct answer as the
 * longest, most precisely-worded option, so a learner can pick the correct
 * answer by length alone. This is a conservative safety net on top of the
 * prompt's length-mixing directive: it rejects only the egregious case where
 * the correct answer is the *unique* longest option and is at least 1.5× the
 * length of the next-longest option — a very strong length cue. Legitimate
 * length variation passes. Returns a human-readable reason when invalid.
 */
export const DEFINITION_LENGTH_LEAK_RATIO = 1.5;
export function validateSrsDefinitionChoices(question: {
  correctAnswer: string;
  choices: string[];
}): string | null {
  // A distractor such as "tusks? no; hides" leaks the key and is not an option.
  const tokens = (v:string) => normalizeTestChoice(v).normalize('NFC').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const answer=tokens(question.correctAnswer);
  for(const choice of question.choices){
    if(normalizeTestChoice(choice)===normalizeTestChoice(question.correctAnswer))continue;
    const wrong=tokens(choice);
    if(answer.length>=3 && (` ${wrong} `.includes(` ${answer} `) || (/^[\u3400-\u9fff]{2,}$/u.test(answer)&&wrong.includes(answer))))
      return 'distractor repeats the correct answer; use a distinct meaning without commentary';
  }
  const correctLen = question.correctAnswer.trim().length;
  const lengths = question.choices.map((c) => c.trim().length);
  const sortedDesc = [...lengths].sort((a, b) => b - a);
  const max = sortedDesc[0] ?? 0;
  const isUniqueLongest = lengths.filter((l) => l === max).length === 1 && correctLen === max;
  const secondLongest = sortedDesc[1] ?? 0;
  if (isUniqueLongest && max >= DEFINITION_LENGTH_LEAK_RATIO * secondLongest) {
    return `correct answer is the clearly longest option (${correctLen} chars vs next-longest ${secondLongest}) — answer length predicts it`;
  }
  return null;
}

/**
 * Localized prompt wording for the pronunciation question. The app composes the
 * question text deterministically (always the headword's reading) so the LLM is
 * never asked to phrase it — it only supplies distractors. Fallback is English.
 */
const PRONUNCIATION_QUESTION_I18N: Record<string, string> = {
  en: 'How is "{word}" pronounced?',
  // Keyed on the BASE L1 code (e.g. "zh"), matching `baseCode()` — the review
  // pages pass `baseCode(l1.code)` as the l1Code, so "zh-Hans"/"zh-Hant" both
  // arrive as "zh". Keep the full-script keys too as a safety net.
  zh: '「{word}」怎么读？',
  'zh-Hans': '「{word}」怎么读？',
  'zh-Hant': '「{word}」怎麼讀？',
  ja: '「{word}」はどう読みますか？',
  ko: '"{word}"은(는) 어떻게 읽나요?',
  es: '¿Cómo se pronuncia "{word}"?',
  fr: 'Comment prononce-t-on « {word} » ?',
  de: 'Wie wird "{word}" ausgesprochen?',
  it: 'Come si pronuncia "{word}"?',
  pt: 'Como se pronuncia "{word}"?',
  ru: 'Как произносится «{word}»?',
  ar: 'كيف تُنطق «{word}»؟',
  th: 'ออกเสียง "{word}" อย่างไร?',
  vi: 'Từ "{word}" phát âm thế nào?',
  id: 'Bagaimana cara membaca "{word}"?',
  nl: 'Hoe wordt "{word}" uitgesproken?',
  pl: 'Jak wymawia się "{word}"?',
  tr: '"{word}" nasıl okunur?',
};

/**
 * Deterministic, app-owned question text for a pronunciation test — always
 * probes the headword's reading, never a compound's components or the surface
 * form. This is what keeps the question predictable and on-spec.
 */
export function buildPronunciationQuestionText(word: string, l1Code: string): string {
  const base = (l1Code.split('-')[0] ?? '').toLowerCase();
  const template =
    PRONUNCIATION_QUESTION_I18N[l1Code]
    ?? PRONUNCIATION_QUESTION_I18N[base]
    ?? PRONUNCIATION_QUESTION_I18N.en
    ?? 'How is "{word}" pronounced?';
  return template.replace('{word}', word);
}

/**
 * Build the model instruction for a contextual question. The model must return
 * strict JSON so both clients can render the same question and randomize only
 * the answer order locally.
 *
 * Kept intentionally terse and language-specific: the opening names the L2 and
 * the answer notation is chosen from the L2 (hiragana for Japanese, pinyin for
 * Chinese), so a Japanese prompt never mentions Chinese rules and vice versa.
 * Each client-side rejection (bad JSON, wrong kind, blank question, non-hiragana,
 * duplicate choices, substring "obvious wrongs", derived forms) is prevented by
 * one short directive instead of defensive paragraphs.
 */
export function buildSrsQuestionPrompt(input: {
  word: string;
  contextSentence?: string;
  l1Code: string;
  l2Code: string;
  kind: TestQuestionKind;
  definition?: string;
  pronunciation?: string;
}): string {
  const context = input.contextSentence?.trim() || '(No context available.)';
  const baseL2 = (input.l2Code.split('-')[0] ?? '').toLowerCase();
  const langName = languageNameFromCode(baseL2);

  if (input.kind === 'definition') {
    return [
      `Write a multiple-choice quiz that tests the meaning of a ${langName} phrase.`,
      'Ask what the target word means in THIS sentence.',
      `correct_answer + 3 confounders: concise ${input.l1Code} definitions; all 4 distinct.`,
      'Confounders: plausible but clearly wrong for this sentence — never synonyms or other acceptable glosses. Provide only standalone concise definitions, never repeat any correct-answer words as an option, and never include comments or self-corrections. If no defensible contextual answer and three distinct wrong options are possible, return {"kind":"definition","unavailable":true} rather than inventing an answer.',
      // SPEC-066: answer length must never predict the answer. The model tends
      // to make the correct answer the longest, most precisely-worded option,
      // so the learner can cheat by picking the longest. Force every option to
      // be comparable in length and precision.
      'Length-mix the options: make each option comparable in length and precision — no single option may be noticeably longer, shorter, or more precisely worded than the rest, so answer length cannot reveal the correct one.',
      `Word: ${input.word}`,
      `Context: ${context}`,
      input.definition ? `Dictionary gloss (may be a different sense; the sentence takes precedence): ${input.definition}` : '',
      `Output valid JSON only, no markdown: {"kind":"definition","question":"<in ${input.l1Code}>","correct_answer":"...","confounders":["...","...","..."]}`,
    ].filter(Boolean).join('\n');
  }

  // Pronunciation — the answer notation is language-specific. When the app has
  // a ground-truth kana reading it is anchored to the LEMMA headword and the
  // model returns ONLY distractor readings (so the correct answer is never the
  // model's guess — homographs like 反る = そる vs かえる). When NO kana reading
  // is available (e.g. an LLM entry carrying only romaji), the model generates
  // BOTH the correct_answer and the confounders, still anchored to the lemma.
  // The question text is always composed by the app via
  // buildPronunciationQuestionText().
  const notation = baseL2 === 'ja'
    ? 'hiragana only (katakana→hiragana); no romaji/kanji'
    : baseL2 === 'zh' || baseL2 === 'yue'
      ? 'pinyin with tone marks; no Chinese characters'
      : `the standard ${input.l2Code} script`;
  const extraRule = baseL2 === 'ja'
    ? ' For mixed kana+kanji words, keep the written kana identical in every choice and vary only the kanji reading.'
    : '';
  const hasGroundTruth = Boolean(input.pronunciation);
  // Ask for a superset of the 3 distractors a question uses (SPEC-066): the app
  // drops candidates that repeat the correct reading or are fragments of it, and
  // still has enough left to build 4 choices. Asking for exactly 3 made one bad
  // candidate fatal, and a retry reproduced the same bad candidate.
  const wanted = CONFOUNDER_CANDIDATE_COUNT;
  const answerInstruction = hasGroundTruth
    ? `The correct_answer is given. Generate ONLY ${wanted} confounder (wrong) readings — do NOT write a question, do NOT repeat the correct_answer.`
    : `correct_answer + ${wanted} confounders: ${notation}; all distinct.`;
  const countRule = hasGroundTruth
    ? `${wanted} confounders: ${notation}; all ${wanted} distinct and none equal to the correct_answer.`
    : `${wanted + 1} choices total: ${notation}; all distinct.`;
  const confounderRule = 'Confounders: plausible wrong readings or near-misses — never a valid reading of the target, never containing (or contained by) the correct_answer, and never derived/inflected forms of it.' + extraRule;
  const outputShape = hasGroundTruth
    ? `Output valid JSON only, no markdown: {"kind":"pronunciation","confounders":["...","...","...","...","..."]}`
    : `Output valid JSON only, no markdown: {"kind":"pronunciation","correct_answer":"...","confounders":["...","...","...","...","..."]}`;

  return [
    `Write a multiple-choice quiz that tests the pronunciation of the ${langName} headword "${input.word}" — the lemma, never the surface form or a sub-component of a compound.`,
    answerInstruction,
    countRule,
    confounderRule,
    `Word (lemma): ${input.word}`,
    `Context: ${context}`,
    hasGroundTruth ? `correct_answer (the headword's reading): ${input.pronunciation}` : '',
    outputShape,
  ].filter(Boolean).join('\n');
}

// ── Card-front meaning aids (spell / scrabble) ────────────────────────────
//
// Spell and scrabble modes show the context translation *before* the answer is
// submitted (SPEC-066), so the learner knows what the sentence means while
// producing the written form. Two aids build on that: the quick gloss after the
// blanked word (subject to the learner's quick-gloss setting), and one line of
// dictionary definitions under the translation. Neither reveals the spelling or
// the reading, so they are not the first-character/reading hints the scrabble
// no-hint rule suppresses.

/**
 * An entry's definitions as one line for the spell/scrabble card front: each
 * definition trimmed, empty entries dropped, and the list joined by a
 * **script-appropriate semicolon** — fullwidth `；` for Chinese/Japanese/Korean
 * L1s (the punctuation those scripts use) and ASCII `; ` otherwise.
 *
 * Returns `''` when there is nothing to show, so callers skip the element
 * entirely rather than rendering an empty paragraph.
 */
export function formatDefinitionList(
  definitions: readonly string[] | undefined | null,
  l1Code: string,
): string {
  const list = (definitions ?? [])
    .map((d) => (typeof d === 'string' ? d.trim() : ''))
    .filter((d) => d.length > 0);
  if (list.length === 0) return '';
  const base = (l1Code.split('-')[0] ?? '').toLowerCase();
  const separator = base === 'zh' || base === 'ja' || base === 'ko' ? '；' : '; ';
  return list.join(separator);
}
