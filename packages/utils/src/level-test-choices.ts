/**
 * Level Test confounds (SPEC-127 § Confound generation).
 *
 * The test's only model dependency: for one headword, write three definitions
 * that are plausible-but-wrong for it. The app owns the key whenever it can
 * (English L1 = the entry's own definition); for any other L1 the model must
 * also render the key, because the dictionary's definitions are English and a
 * second translation call per item would double the run's cost and latency.
 *
 * The split is one field: `keySource: 'entry' | 'model'` on the item, and the
 * result screen never shows it. Both paths go through the same validator.
 */

import type { LevelTestChoice } from '@langplayer/shared';

/** What one generation request needs to know. */
export interface LevelTestChoiceRequest {
  head: string;
  pos?: string;
  /** 1–7, used only to describe the word to the model. */
  band: number;
  /** The entry's definition (English), the key when the learner's L1 is English. */
  definition: string;
  /** Display names, e.g. "French" / "English". */
  l2Name: string;
  l1Name: string;
  /** ISO code, used for the "answer in {language}" line. */
  l1Code: string;
}

/** The model must also render the key when the L1 is not English. */
export function levelTestNeedsModelKey(l1Code: string): boolean {
  return ((l1Code || 'en').split('-')[0] ?? 'en').toLowerCase() !== 'en';
}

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
  const needsKey = levelTestNeedsModelKey(request.l1Code);
  // A banded index without POS data reports "other"; do not offer it to the
  // model as if it were a grammatical class.
  const pos = request.pos && request.pos !== 'other' ? ` (${request.pos})` : '';
  const shape = needsKey
    ? '{"correct": "...", "confounders": ["...", "...", "..."]}'
    : '{"confounders": ["...", "...", "..."]}';
  const lines = [
    `You write the wrong answer options for a ${request.l2Name} vocabulary placement test.`,
    `The learner reads ${request.l1Name}. The word is a level-${request.band} ${request.l2Name} word${pos}.`,
    ``,
    `Word: ${request.head}`,
    `Its definition: ${request.definition}`,
    ``,
  ];
  if (!needsKey) {
    const length = optionLength(request.definition);
    lines.push(
      `The correct option is the definition above, exactly ${length} characters; do not rewrite it.`,
      `Make each wrong option approximately ${Math.max(3, Math.ceil(length * 0.85))}–${Math.max(3, Math.ceil(length * 1.15))} characters, in a natural comparable phrase.`,
    );
  }
  if (needsKey) {
    lines.push(
      `Also give that definition in ${request.l1Name}, keeping the same sense (this becomes the correct option).`,
    );
  }
  if (retryReason) {
    lines.push(
      ``,
      `Your previous answer was rejected: ${retryReason}`,
      `Return a different set that fixes that.`,
    );
  }
  lines.push(
    ``,
    `Return JSON only, exactly this shape: ${shape}`,
    `Rules:`,
    `- exactly ${LEVEL_TEST_CONFOUNDER_COUNT} wrong definitions, written in ${request.l1Name}.`,
    `- each one must be wrong for this word but plausible for a word of the same part of speech and register.`,
    `- never a synonym, hypernym, meronym, inflection or derived form of it, and never another sense of it. For multiple senses in a gloss, each wrong option must be wrong for every sense; do not paraphrase the same action or outcome.`,
    `- all ${LEVEL_TEST_CONFOUNDER_COUNT + 1} options must be similar in length and precision; none may be the longest or most technical.`,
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

  // The headword must not appear inside an option.
  const head = normalize(args.head);
  if (head.length >= 3) {
    for (const option of args.confounders) {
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
}): string {
  return `${args.l2}:${args.l1}:${args.head}:${args.band}:${levelTestChoiceHash(args.correct)}`;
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
    const needsKey = levelTestNeedsModelKey(request.l1Code);
    const key = levelTestChoiceCacheKey({
      l2: request.l2Name,
      l1: request.l1Code,
      head: request.head,
      band: request.band,
      correct: request.definition,
    });
    const cached = this.cache[key];
    if (cached) {
      return { ...cached, keySource: needsKey ? 'model' : 'entry' };
    }

    const pending = this.inflight.get(key);
    if (pending) return pending;
    const run = this.chain.then(() => this.generateOnce(request, needsKey, key));
    this.inflight.set(key, run);
    this.chain = run.catch(() => undefined);
    try { return await run; }
    finally { this.inflight.delete(key); }
  }

  private async generateOnce(
    request: LevelTestChoiceRequest,
    needsKey: boolean,
    key: string,
  ): Promise<GeneratedLevelTestChoices> {
    if (!needsKey && optionLength(request.definition) < minimumOptionLength(request.definition)) {
      throw new LevelTestChoiceRejectedError('fixed definition is too short');
    }
    let reason: string | undefined;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const prompt = buildLevelTestChoicesPrompt(request, reason);
      const raw = await this.transport(prompt, { cache: attempt === 0, maxTokens: 400 });
      const parsed = parseLevelTestChoices(raw);
      const correct = needsKey ? (parsed.correct ?? '') : request.definition;
      const validation = validateLevelTestChoices({
        correct,
        confounders: parsed.confounders,
        head: request.head,
      });
      if (validation.ok) {
        const { choices, correctChoiceId } = assembleLevelTestChoices(
          correct,
          parsed.confounders,
        );
        this.remember(key, { choices, correctChoiceId });
        this.options.onLog?.('choices-generated', {
          head: request.head,
          band: request.band,
          attempts: attempt + 1,
          keySource: needsKey ? 'model' : 'entry',
        });
        return { choices, correctChoiceId, keySource: needsKey ? 'model' : 'entry' };
      }
      reason = validation.reason;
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
