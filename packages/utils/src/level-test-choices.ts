/** SPEC-127: phrase four parallel vocabulary choices and independently verify the dictionary key. */
import type { LevelTestChoice } from '@langplayer/shared';
import { md5 } from './md5';
import { levelTestTransparentLatin } from './level-test-cognates';

/** What one generation request needs to know. */
export interface LevelTestChoiceRequest {
  head: string;
  pos?: string;
  /** 1–7, used only to describe the word to the model. */
  band: number;
  /** Authoritative dictionary gloss (English), independent of displayed phrasing. */
  definition: string;
  /** Display names, e.g. "French" / "English". */
  l2Name: string;
  l1Name: string;
  /** ISO code, used for the "answer in {language}" line. */
  l1Code: string;
}

/** Every L1 now requires a verified model rendering of the dictionary key. */
export function levelTestNeedsModelKey(_l1Code: string): boolean { return true; }

export const LEVEL_TEST_CONFOUNDER_COUNT = 3;
/** Minimum characters for a spaced (alphabetic) script. */
const MIN_OPTION_LENGTH = 3;
/** Han, kana and hangul pack a word into 1–2 characters; a 2-character gloss is
 *  a definition, not a fragment (a live Chinese run rejected 记者/编辑/律师). */
const MIN_OPTION_LENGTH_CJK = 2;
const MAX_OPTION_LENGTH = 160;
const CJK_OR_KANA = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;

/** Length in user-perceived characters, so one Chinese character counts once. */
function optionLength(text: string): number {
  return [...text.trim()].length;
}

function minimumOptionLength(text: string): number {
  return CJK_OR_KANA.test(text) ? MIN_OPTION_LENGTH_CJK : MIN_OPTION_LENGTH;
}

/** Length-ratio guard: a canonical form is not a length cue, but a chengyu
 *  gloss next to 2-character words is one, so the threshold is looser for CJK. */
function lengthCueRatio(text: string): number {
  return CJK_OR_KANA.test(text) ? 2 : 1.5;
}

/**
 * The prompt.
 *
 * Terse and directive, one rule per failure the validator would reject — the
 * SPEC-066 lesson that a rule-salad prompt is worse than a short one, and that
 * a retry must carry the rejection back rather than resample the same ask.
 */
export function buildLevelTestChoicesPrompt(
  request: LevelTestChoiceRequest,
  retryReason?: string,
): string {
  const pos = request.pos && request.pos !== 'other' ? ` (${request.pos})` : '';
  const lines = [
    `Write four parallel answer options for a ${request.l2Name} vocabulary placement test.`,
    `The learner reads ${request.l1Name}. This is a level-${request.band} word${pos}.`,
    `Word: ${request.head}`,
    `Authoritative dictionary definition (English): ${request.definition}`,
    '',
    `First phrase or translate the correct definition in ${request.l1Name}, retaining every distinct sense and its precision. Do not add restrictions, broaden the meaning, or choose another sense.`,
    `Prefer short, natural everyday equivalents or translations over dictionary-style explanatory prose whenever possible. Use roughly the same compact length and grammatical format for all four options, preserving every distinct sense and its precision.`,
  ];
  if (retryReason) {
    lines.push(
      ``,
      `Your previous answer was rejected: ${retryReason}`,
      `Return a different set that fixes that.`,
    );
  }
  lines.push(
    ``,
    `Return JSON only, exactly this shape: {"correct":"...","confounders":["...","...","..."]}`,
    `Rules:`,
    `- exactly ${LEVEL_TEST_CONFOUNDER_COUNT} wrong definitions and one correct definition, all written in ${request.l1Name}.`,
    `- each wrong option must be wrong for this word but plausible for a word of the same part of speech and register.`,
    `- wrong options must never be synonyms, hypernyms, meronyms, inflections or derived forms of the headword, nor another sense of it. Prefer clearly different actions or roles, not subtle variations of the key. For multiple senses in a gloss, each wrong option must be wrong for every sense; do not paraphrase the same action or outcome.`,
    `- all ${LEVEL_TEST_CONFOUNDER_COUNT + 1} options must be comparable in length, construction, precision and register, with no conspicuous short or long key; no padded filler or synonym lists on only one option.`,
    `- no proper nouns, no quotation marks, and never repeat the word itself inside an option.`,
  );
  return lines.join('\n');
}

/** Parse the model's JSON, tolerating a fenced block or surrounding prose. */
export function parseLevelTestChoices(raw: string): {
  correct?: string;
  confounders: string[];
} {
  const text = String(raw ?? '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return { confounders: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return { confounders: [] };
  }
  if (!parsed || typeof parsed !== 'object') return { confounders: [] };
  const record = parsed as Record<string, unknown>;
  const rawConfounders = Array.isArray(record.confounders) ? record.confounders : [];
  const confounders = rawConfounders
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter(Boolean);
  const correct =
    typeof record.correct === 'string' && record.correct.trim()
      ? record.correct.trim()
      : undefined;
  return { correct, confounders };
}

/** Blind review: no hint which option the writer proposed as correct. */
export function buildLevelTestVerificationPrompt(
  request: LevelTestChoiceRequest,
  choices: LevelTestChoice[],
): string {
  return [
    'Independently grade this vocabulary question. Do not rewrite options or guess.',
    `Language: ${request.l2Name}; answers in ${request.l1Name}; POS: ${request.pos || 'unspecified'}.`,
    `Headword: ${request.head}`,
    `Authoritative dictionary definition (English): ${request.definition}`,
    'Options (ID and text):',
    JSON.stringify(choices),
    'Determine which options are genuinely correct for this word. To pass, exactly one must express the supplied dictionary definition equivalently, retaining all distinct senses and precision (no extra restrictions or broader meaning). All other options must be unambiguously wrong for the word, including alternative senses. All four must use the requested language, equivalent grammatical construction/POS, register, comparable length and detail. Be strict; when uncertain reject.',
    'Check lexical transparency independently of semantic correctness. If the correct option contains a recognizable cognate, sound-alike, transliteration or loanword that reveals the meaning, it fails even if it is the only semantically correct option. Put the exact clue phrase in transparentAnswerClue and set noTransparentAnswerClue=false. If there is no such clue, set transparentAnswerClue to an empty string and noTransparentAnswerClue=true. Historical etymology alone is not a clue; knowledge of grammar/morphology is not automatic exclusion.',
    'Return JSON only: {"matchingIds":["<option ID>"],"equivalent":true,"wrongOptionsDefinitelyWrong":true,"consistentStyle":true,"transparentAnswerClue":"","noTransparentAnswerClue":true,"reason":""}. matchingIds must list every genuinely correct option, not just the best; use false for any failed or uncertain requirement and give a short reason.',
  ].join('\n');
}
export function validateLevelTestVerification(
  raw: string,
  correctChoiceId: string,
  choices: LevelTestChoice[],
): LevelTestChoiceValidation {
  const text = String(raw ?? '').trim();
  let verdict: Record<string, unknown>;
  try {
    const start = text.indexOf('{'), end = text.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('no verdict');
    verdict = JSON.parse(text.slice(start, end + 1));
    if (!verdict || typeof verdict !== 'object' || Array.isArray(verdict)) throw new Error('invalid verdict');
  } catch { return { ok: false, reason: 'semantic verification was malformed' }; }
  const ids = verdict.matchingIds;
  const reason = typeof verdict.reason === 'string' ? verdict.reason.trim().slice(0, 240) : '';
  if (!Array.isArray(ids) || ids.some(id => !choices.some(c => c.id === id))) {
    return { ok: false, reason: 'semantic verification did not return valid option IDs' };
  }
  if (verdict.noTransparentAnswerClue === false || (typeof verdict.transparentAnswerClue === 'string' && verdict.transparentAnswerClue.trim())) return { ok: false, reason: 'transparent answer clue' + (reason ? ': ' + reason : '') };
  if (ids.length !== 1 || ids[0] !== correctChoiceId || verdict.equivalent !== true ||
    verdict.wrongOptionsDefinitelyWrong !== true || verdict.consistentStyle !== true || verdict.noTransparentAnswerClue !== true || verdict.transparentAnswerClue !== '') {
    return { ok: false, reason: 'semantic verification rejected the question' + (reason ? ': ' + reason : '') };
  }
  return { ok: true };
}

function normalize(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

export interface LevelTestChoiceValidation {
  ok: boolean;
  reason?: string;
}

/**
 * The guard that keeps a generated item usable.
 *
 * Every rule here corresponds to a way a 4-option item stops measuring
 * (SPEC-127 § Confound generation): a duplicate option, a distractor that is
 * the answer in disguise, a key that is simply the longest line, or the word
 * quoted inside its own option.
 */
export function validateLevelTestChoices(args: {
  correct: string;
  confounders: string[];
  head: string;
}): LevelTestChoiceValidation {
  const correct = (args.correct ?? '').trim();
  if (!correct) return { ok: false, reason: 'no correct definition' };
  if (args.confounders.length !== LEVEL_TEST_CONFOUNDER_COUNT) {
    return { ok: false, reason: `expected ${LEVEL_TEST_CONFOUNDER_COUNT} confounders` };
  }

  const options = [correct, ...args.confounders].map((option) => option.trim());
  if (options.some((option) => optionLength(option) < minimumOptionLength(option))) {
    return { ok: false, reason: 'an option is too short' };
  }
  if (options.some((option) => optionLength(option) > MAX_OPTION_LENGTH)) {
    return { ok: false, reason: 'an option is too long' };
  }

  const seen = new Set<string>();
  for (const option of options) {
    const key = normalize(option);
    if (seen.has(key)) return { ok: false, reason: 'two options are identical' };
    seen.add(key);
  }

  // A confounder that contains (or is contained by) the key gives it away.
  for (const confounder of args.confounders) {
    const c = normalize(confounder);
    const k = normalize(correct);
    if (c.length >= 4 && k.length >= 4 && (c.includes(k) || k.includes(c))) {
      return { ok: false, reason: 'a confounder overlaps the correct answer' };
    }
  }

  // Answer-length cue: the key must not be the unique longest line.
  const lengths = args.confounders
    .map((option) => optionLength(option))
    .sort((a, b) => b - a);
  const longestConfounder = lengths[0] ?? 0;
  const correctLength = optionLength(correct);
  if (correctLength > longestConfounder * lengthCueRatio(correct) && longestConfounder > 0) {
    return { ok: false, reason: `the correct answer is the longest option (key ${correctLength} characters; longest wrong option ${longestConfounder}). Write longer plausible wrong definitions comparable to the key.` };
  }

  const shortestConfounder = lengths[lengths.length - 1] ?? 0;
  if (shortestConfounder > correctLength * lengthCueRatio(correct)) {
    return { ok: false, reason: 'the correct answer is conspicuously shorter than every wrong option; use parallel phrasing' };
  }
  const allLengths = options.map(optionLength);
  const min = Math.min(...allLengths), max = Math.max(...allLengths);
  if (max > min * (CJK_OR_KANA.test(correct) ? 3 : 2.6)) {
    return { ok: false, reason: 'the four options are too uneven in length; use parallel concise phrasing' };
  }

  // The headword must not appear inside an option.
  const head = normalize(args.head);
  if (head.length >= 3) {
    for (const option of options) {
      if (normalize(option).includes(head)) {
        return { ok: false, reason: 'an option repeats the word' };
      }
    }
  }

  return { ok: true };
}

/** Cheap deterministic hash for a cache key (djb2). */
export function levelTestChoiceHash(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  return (hash >>> 0).toString(36);
}

export function levelTestChoiceCacheKey(args: {
  l2: string;
  l1: string;
  head: string;
  band: number;
  correct: string;
  pos?: string;
}): string {
  return `verified-v4:${args.l2}:${args.l1}:${args.head}:${args.band}:${md5(JSON.stringify([args.pos ?? "", args.correct]))}`;
}

/** Shuffle the four options; returns the options and which one is the key. */
export function assembleLevelTestChoices(
  correct: string,
  confounders: string[],
  random: () => number = Math.random,
): { choices: LevelTestChoice[]; correctChoiceId: string } {
  const texts = [correct.trim(), ...confounders.map((option) => option.trim())];
  const order = texts.map((text, index) => ({ text, index }));
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const swap = order[i]!;
    order[i] = order[j]!;
    order[j] = swap;
  }
  const choices = order.map((entry, position) => ({
    id: `c${position}`,
    text: entry.text,
  }));
  const keyPosition = order.findIndex((entry) => entry.index === 0);
  return { choices, correctChoiceId: choices[keyPosition]?.id ?? choices[0]!.id };
}

// ── Manager ───────────────────────────────────────────────────────────────

export type LevelTestChoiceTransport = (
  prompt: string,
  options: { cache: boolean; maxTokens: number },
) => Promise<string>;

export interface LevelTestChoiceStorage {
  load(): Record<string, { choices: LevelTestChoice[]; correctChoiceId: string }>;
  save(entries: Record<string, { choices: LevelTestChoice[]; correctChoiceId: string }>): void;
}

export interface GeneratedLevelTestChoices {
  choices: LevelTestChoice[];
  correctChoiceId: string;
  keySource: 'entry' | 'model';
}

/** Deterministically unusable choices; the runner must switch candidates. */
export class LevelTestChoiceRejectedError extends Error {
  constructor(reason: string) {
    super(`level-test choices rejected: ${reason}`);
    this.name = 'LevelTestChoiceRejectedError';
  }
}

/**
 * Single-flight generation with a per-item cache and one automatic retry.
 *
 * Serial on purpose: a run never needs two generations at once, and serialising
 * keeps the endpoint's load flat while the prefetch stays one step ahead.
 */
export class LevelTestChoiceManager {
  private cache: Record<string, { choices: LevelTestChoice[]; correctChoiceId: string }>;
  private chain: Promise<unknown> = Promise.resolve();
  private inflight = new Map<string, Promise<GeneratedLevelTestChoices>>();
  private intrinsicRejections = new Map<string, string>();

  constructor(
    private readonly transport: LevelTestChoiceTransport,
    private readonly storage: LevelTestChoiceStorage,
    private readonly options: {
      cacheLimit?: number;
      onLog?: (event: string, data?: Record<string, unknown>) => void;
    } = {},
  ) {
    this.cache = this.storage.load();
  }

  async generate(request: LevelTestChoiceRequest): Promise<GeneratedLevelTestChoices> {
    const key = levelTestChoiceCacheKey({
      l2: request.l2Name,
      l1: request.l1Code,
      head: request.head,
      band: request.band,
      correct: request.definition,
      pos: request.pos,
    });
    const rejection = this.intrinsicRejections.get(key);
    if (rejection) throw new LevelTestChoiceRejectedError(rejection);
    const cached = this.cache[key];
    if (cached) {
      return { ...cached, keySource: 'model' };
    }

    const pending = this.inflight.get(key);
    if (pending) return pending;
    const run = this.chain.then(() => this.generateOnce(request, key));
    this.inflight.set(key, run);
    this.chain = run.catch(() => undefined);
    try { return await run; }
    finally { this.inflight.delete(key); }
  }

  private async generateOnce(
    request: LevelTestChoiceRequest,
    key: string,
  ): Promise<GeneratedLevelTestChoices> {
    if (!request.definition.trim()) throw new LevelTestChoiceRejectedError('missing authoritative definition');
    let reason: string | undefined;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const prompt = buildLevelTestChoicesPrompt(request, reason);
      const raw = await this.transport(prompt, { cache: attempt === 0, maxTokens: 400 });
      const parsed = parseLevelTestChoices(raw);
      const correct = parsed.correct ?? '';
      const validation = validateLevelTestChoices({
        correct,
        confounders: parsed.confounders,
        head: request.head,
      });
      if (validation.ok) {
        // A visible spelling clue can defeat the probabilistic verifier.
        if (levelTestTransparentLatin(request.head, correct)) {
          const clue = 'transparent answer clue: recognizable spelling in the correct option';
          this.intrinsicRejections.set(key, clue);
          if (this.intrinsicRejections.size > 400) this.intrinsicRejections.delete(this.intrinsicRejections.keys().next().value!);
          throw new LevelTestChoiceRejectedError(clue);
        }
        const { choices, correctChoiceId } = assembleLevelTestChoices(correct, parsed.confounders);
        const verificationRaw = await this.transport(
          buildLevelTestVerificationPrompt(request, choices),
          { cache: attempt === 0, maxTokens: 300 },
        );
        const verification = validateLevelTestVerification(verificationRaw, correctChoiceId, choices);
        if (verification.ok) {
          this.remember(key, { choices, correctChoiceId });
          this.options.onLog?.('choices-generated', {
            head: request.head, band: request.band, attempts: attempt + 1, keySource: 'model',
          });
          return { choices, correctChoiceId, keySource: 'model' };
        }
        reason = verification.reason;
        if (reason?.startsWith('transparent answer clue')) {
          this.intrinsicRejections.set(key, reason);
          if (this.intrinsicRejections.size > 400) this.intrinsicRejections.delete(this.intrinsicRejections.keys().next().value!);
          throw new LevelTestChoiceRejectedError(reason);
        }
      } else reason = validation.reason;
      this.options.onLog?.('choices-rejected', {
        head: request.head,
        band: request.band,
        attempt: attempt + 1,
        reason,
      });
    }
    throw new LevelTestChoiceRejectedError(reason ?? 'unknown');
  }

  private remember(
    key: string,
    entry: { choices: LevelTestChoice[]; correctChoiceId: string },
  ): void {
    this.cache[key] = entry;
    const limit = this.options.cacheLimit ?? 400;
    const keys = Object.keys(this.cache);
    if (keys.length > limit) {
      for (const stale of keys.slice(0, keys.length - limit)) delete this.cache[stale];
    }
    try {
      this.storage.save(this.cache);
    } catch {
      // Quota / private mode: the in-memory cache still serves this run.
    }
  }
}
