/**
 * Reader corrective feedback (SPEC-122).
 *
 * Pure, platform-agnostic pieces of the notes-reader report:
 *
 *   text ──▶ buildFeedbackPrompt ──▶ the model names the errors + a grammar hint
 *                                        │
 *        retrieveGrammarCandidates ◀────┘   (local, free, explainable)
 *                                        │
 *   buildGrammarMatchPrompt ──▶ the model picks one id per issue from its shortlist
 *                                        │
 *                          mergeGrammarMatches ──▶ CorrectiveFeedback
 *
 * The split exists because a 1,144-item grammar catalog is a needle-in-a-haystack
 * task for a model: measured on 2026-11-30 it returned a correct id for 1 of 7
 * grammar errors when the whole catalog was in the prompt, and 7 of 8 when the
 * shortlist was (SPEC-122 § Grammar matching). Retrieval is lexical because a
 * Chinese grammar point is usually the literal morpheme the learner got wrong
 * (`了`, `把`, `得`), which keeps every candidate auditable as a real CSV row.
 *
 * Web and mobile share this module; only the transport and the views differ.
 */

import type { AiChatMessage } from '@langplayer/shared';

// ── Types ─────────────────────────────────────────────────────────────────

/** One row of the trimmed catalog (SPEC-117 id + display fields). */
export interface GrammarCatalogItem {
  id: string;
  /** Display title, e.g. `动态助词 了`. */
  title: string;
  /** The atomic item, e.g. `了` or `A比B+形容词`. */
  grammarPoint: string;
  /** `\n`-separated syllabus examples. */
  examples: string;
}

export interface GrammarIssue {
  /** The student's ungrammatical span, an exact substring of the text. */
  quote: string;
  /** The same span, corrected. */
  correction: string;
  /** What is wrong and the rule, in the learner's L1. */
  explanation: string;
  /** The model's name for the rule (retrieval input; never displayed). */
  grammarHint: string;
  /** Resolved SPEC-117 item id, or null when no candidate fitted. */
  itemId: string | null;
  /** The matched row's display title, carried so a chip can label itself before
   *  the full row is fetched; null when there is no match. */
  itemTitle: string | null;
}

export interface VocabularyIssue {
  /** The span as the student wrote it — display only (the diff in the list). */
  quote: string;
  /** The same span corrected — display only. */
  correction: string;
  /**
   * The misused item as a **dictionary headword** (`娇惯`, not `娇惯我`).
   * Lookup input and the fallback card's secondary label.
   */
  word: string;
  /**
   * The better item as a **dictionary headword** (`溺爱`, `反省`, `本事`).
   * This is what the vocabulary card looks up and what gets saved.
   */
  suggestion: string;
  reason: string;
}

export interface CorrectiveFeedback {
  overall: string;
  grammar: GrammarIssue[];
  vocabulary: VocabularyIssue[];
}

/** One turn of a role-play conversation, as the feedback prompt sees it. */
export interface ChatFeedbackTurn {
  /** Who wrote it. Only `student` turns are corrected. */
  speaker: 'student' | 'ai';
  /** Dialogue, a learner-authored action, or the AI's scene narration. */
  kind: 'dialogue' | 'action' | 'narration';
  text: string;
}

/**
 * What the report analyses: a piece of writing, or a conversation.
 *
 * A role-play conversation needs the **whole transcript** as context — the AI's
 * questions and the narration are what the learner's turns answer — but only the
 * learner's turns may be corrected (SPEC-122 § Tasks).
 */
export type CorrectiveFeedbackSource =
  | { kind: 'text'; text: string }
  | {
      kind: 'chat';
      turns: ChatFeedbackTurn[];
      /** The scene the conversation was opened with. */
      situation?: string;
      studentRole?: string;
      aiRole?: string;
    };

/** A catalog item plus its retrieval score. */
export interface GrammarCandidate extends GrammarCatalogItem {
  score: number;
}

/** One adjudicated match, 1-based issue number. */
export interface GrammarMatch {
  issue: number;
  itemId: string | null;
  confidence: 'high' | 'medium' | 'low';
}

// ── Limits ────────────────────────────────────────────────────────────────

/** Issues requested from the model, and kept after parsing. */
export const MAX_FEEDBACK_ISSUES = 8;
/** Candidates per issue sent to the adjudicator. */
export const GRAMMAR_CANDIDATE_LIMIT = 10;
/** A note longer than this is analysed up to the cap (the dialog says so). */
export const MAX_FEEDBACK_CHARS = 24_000;

/**
 * Cut a note to the analysable length.
 *
 * The cap is on characters, not tokens: it exists so a whole-book note cannot
 * turn one click into a 200k-token request, and 24k CJK characters is already
 * far more than a student composition.
 */
export function sliceFeedbackText(text: string): { text: string; truncated: boolean } {
  if (text.length <= MAX_FEEDBACK_CHARS) return { text, truncated: false };
  return { text: text.slice(0, MAX_FEEDBACK_CHARS), truncated: true };
}

/**
 * Cut a transcript to the analysable length, keeping the **latest** turns.
 *
 * A conversation's end is where the learner's current language is; dropping the
 * opening costs context the prompt can live without, dropping the last turns
 * would review a conversation that never happened.
 */
export function sliceChatTurns(turns: ChatFeedbackTurn[]): {
  turns: ChatFeedbackTurn[];
  truncated: boolean;
} {
  const total = turns.reduce((sum, turn) => sum + turn.text.length, 0);
  if (total <= MAX_FEEDBACK_CHARS) return { turns, truncated: false };

  const kept: ChatFeedbackTurn[] = [];
  let used = 0;
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index]!;
    const remaining = MAX_FEEDBACK_CHARS - used;
    if (turn.text.length <= remaining) {
      kept.unshift(turn);
      used += turn.text.length;
      continue;
    }
    // The newest turn alone can exceed the cap; keep its tail rather than
    // dropping the only turn that carries the learner's current language.
    if (kept.length === 0) {
      kept.unshift({ ...turn, text: turn.text.slice(-MAX_FEEDBACK_CHARS) });
    }
    break;
  }
  return { turns: kept, truncated: true };
}

/**
 * How much text the learner actually wrote — the "too short" test.
 *
 * For a chat this deliberately counts only the student's turns: a long AI
 * conversation with one-word answers is still not enough to review.
 */
export function feedbackSourceChars(source: CorrectiveFeedbackSource): number {
  if (source.kind === 'text') return source.text.trim().length;
  return source.turns
    .filter((turn) => turn.speaker === 'student')
    .reduce((sum, turn) => sum + turn.text.trim().length, 0);
}

/** Flatten stored AI Chat messages into feedback turns (dialogue/action/narration). */
export function chatTurnsFromMessages(messages: AiChatMessage[]): ChatFeedbackTurn[] {
  const turns: ChatFeedbackTurn[] = [];
  for (const message of messages) {
    const speaker: ChatFeedbackTurn['speaker'] = message.role === 'user' ? 'student' : 'ai';
    for (const segment of message.segments ?? []) {
      const text = (segment.text ?? '').trim();
      if (!text) continue;
      const kind: ChatFeedbackTurn['kind'] =
        segment.type === 'narration' || segment.type === 'action' ? segment.type : 'dialogue';
      turns.push({ speaker, kind, text });
    }
  }
  return turns;
}

// ── Stage 1: analysis prompt ──────────────────────────────────────────────

export function buildFeedbackPrompt(opts: {
  text: string;
  /** The UI language the prose must be written in. */
  l1Name: string;
  /** The text's language, for the model's framing. */
  l2Name: string;
}): string {
  const { text, l1Name, l2Name } = opts;
  return `You are a ${l2Name} writing tutor reviewing a learner's text. The learner's native language is ${l1Name}.
Analyse the text inside <text> and return ONLY a JSON object — no markdown fences, no commentary.

Schema:
{
  "overall": "3-4 sentences in ${l1Name}, Markdown: what works, then the 2-3 most important things to improve.",
  "grammar": [
    {
      "quote": "an EXACT substring copied from the text (max 40 characters)",
      "correction": "a corrected version of that substring",
      "explanation": "1-2 sentences in ${l1Name}, Markdown: what is wrong and the rule behind it",
      "grammar_hint": "the grammar rule involved, in Chinese, in the style of an HSK syllabus entry (e.g. 动态助词 了, 把字句, 比字句, 结果补语)"
    }
  ],
  "vocabulary": [
    {
      "quote": "an EXACT substring from the text where the word is used",
      "correction": "the same span with the better word",
      "word": "the misused item as a dictionary headword (娇惯, 反省, 本事)",
      "suggestion": "the better item as a dictionary headword (溺爱, 反思, 本事)",
      "reason": "1 sentence in ${l1Name}, Markdown, explaining the difference"
    }
  ]
}

Rules:
- Report only genuine errors; do not rewrite correct sentences.
- "quote" MUST be an exact substring of the text; never paraphrase it.
- Group word order and missing/extra particles under "grammar"; wrong word choice under "vocabulary".
- Never include a vocabulary item whose suggestion is identical to the word.
- Vocabulary \`word\` and \`suggestion\` are DICTIONARY HEADWORDS, not sentences or corrected phrases: the shortest form a learner would look up, with no pronoun, 了 or 的 attached unless it is part of the headword. Put the surrounding sentence in \`quote\`/\`correction\` instead. Example: quote 父母娇惯我 -> correction 父母溺爱我, word 娇惯, suggestion 溺爱 — not word 娇惯我 / suggestion 溺爱我. For 反省自己了 -> 反省了自己, the headword pair is 反省 / 反思.
- A vocabulary suggestion must be a CONTENT word or fixed expression (noun, verb, adjective, adverb, idiom, measure word). Never suggest a bare function word (的, 了, 在, 把, 被, 是, 得, 地, 过, 着) as a vocabulary fix — a structural change belongs under "grammar" instead.
- At most ${MAX_FEEDBACK_ISSUES} grammar items and ${MAX_FEEDBACK_ISSUES} vocabulary items. Fewer is better than padding.
- Escape double quotes inside strings.
- "overall", "explanation" and "reason" are Markdown. Wrap every ${l2Name} word, phrase or sentence you mention in backticks, e.g. \`依赖性\` is the fixed term, so the learner can tap it for a definition. Write those three fields in ${l1Name}.
- Do NOT put backticks or Markdown inside "quote", "correction", "word" or "suggestion": those are plain ${l2Name} strings the app looks up and saves.

<text>
${text}
</text>`;
}

// ── Stage 1 (chat): conversation prompt ───────────────────────────────────

/**
 * The role-play variant of the analysis prompt (SPEC-122 § Tasks).
 *
 * The model sees the whole conversation so it can follow what each learner turn
 * was answering, but the rules fence the correction to the learner's own turns:
 * the AI's Chinese and the scene narration are never marked, and the learner's
 * role-play choices are not language errors.
 */
export function buildChatFeedbackPrompt(opts: {
  turns: ChatFeedbackTurn[];
  l1Name: string;
  l2Name: string;
  situation?: string;
  studentRole?: string;
  aiRole?: string;
}): string {
  const { turns, l1Name, l2Name, situation, studentRole, aiRole } = opts;
  const roles =
    studentRole || aiRole
      ? `The learner played ${studentRole || 'their role'}; the AI played ${aiRole || 'the other role'}.`
      : '';
  const scenario = situation ? `Situation: ${situation}` : '';

  const transcript = turns
    .map((turn) => `[${turn.speaker === 'student' ? 'Student' : 'AI'} · ${turn.kind}] ${turn.text}`)
    .join('\n');

  return `You are a ${l2Name} writing tutor reviewing a role-play conversation between a learner and an AI partner. The learner's native language is ${l1Name}.
${roles}
${scenario}

Analyse ONLY the learner's turns. The AI's turns and the narration are CONTEXT: use them to understand what the learner was responding to, but never correct them, never quote them, and never comment on their language.

Return ONLY a JSON object — no markdown fences, no commentary.

Schema:
{
  "overall": "3-4 sentences in ${l1Name}, Markdown: how the learner handled the conversation linguistically, then the 2-3 most important things to improve.",
  "grammar": [
    {
      "quote": "an EXACT substring copied from a STUDENT turn (max 40 characters)",
      "correction": "a corrected version of that substring",
      "explanation": "1-2 sentences in ${l1Name}, Markdown: what is wrong and the rule behind it",
      "grammar_hint": "the grammar rule involved, in Chinese, in the style of an HSK syllabus entry (e.g. 动态助词 了, 把字句, 比字句, 结果补语)"
    }
  ],
  "vocabulary": [
    {
      "quote": "an EXACT substring from a STUDENT turn where the word is used",
      "correction": "the same span with the better word",
      "word": "the misused item as a dictionary headword (娇惯, 反省, 本事)",
      "suggestion": "the better item as a dictionary headword (溺爱, 反思, 本事)",
      "reason": "1 sentence in ${l1Name}, Markdown, explaining the difference"
    }
  ]
}

Rules:
- Report only genuine language errors in the STUDENT turns; do not rewrite correct sentences.
- "quote" MUST be an exact substring of a Student turn; never paraphrase it.
- Never quote, correct or comment on an AI turn, on the narration, or on the scene itself.
- Do not treat a role-play choice (what the learner decided to say or do) as an error; judge the language only.
- Group word order and missing/extra particles under "grammar"; wrong word choice under "vocabulary".
- Never include a vocabulary item whose suggestion is identical to the word.
- Vocabulary "word" and "suggestion" are DICTIONARY HEADWORDS, not sentences or corrected phrases: the shortest form a learner would look up, with no pronoun, 了 or 的 attached unless it is part of the headword. Put the surrounding sentence in "quote"/"correction" instead. Example: quote 父母娇惯我 -> correction 父母溺爱我, word 娇惯, suggestion 溺爱.
- A vocabulary suggestion must be a CONTENT word or fixed expression (noun, verb, adjective, adverb, idiom, measure word). Never suggest a bare function word (的, 了, 在, 把, 被, 是, 得, 地, 过, 着) as a vocabulary fix — a structural change belongs under "grammar" instead.
- At most ${MAX_FEEDBACK_ISSUES} grammar items and ${MAX_FEEDBACK_ISSUES} vocabulary items. Fewer is better than padding.
- Escape double quotes inside strings.
- "overall", "explanation" and "reason" are Markdown. Wrap every ${l2Name} word, phrase or sentence you mention in backticks, e.g. \`依赖性\`, so the learner can tap it for a definition. Write those three fields in ${l1Name}.
- Do NOT put backticks or Markdown inside "quote", "correction", "word" or "suggestion": those are plain ${l2Name} strings the app looks up and saves.

<conversation>
${transcript}
</conversation>`;
}

// ── Stage 2: adjudication prompt ──────────────────────────────────────────

/**
 * Ask the model to choose one candidate per issue.
 *
 * The candidates are the only ids the model is allowed to name; the client
 * drops anything else (see `mergeGrammarMatches`), so a hallucinated id can
 * never become a chip.
 */
export function buildGrammarMatchPrompt(opts: {
  issues: GrammarIssue[];
  /** One shortlist per issue, aligned by index. */
  candidates: GrammarCandidate[][];
  l2Name: string;
}): string {
  const { issues, candidates, l2Name } = opts;
  const blocks = issues.map((issue, index) => {
    const list = candidates[index] ?? [];
    const lines = list
      .map((candidate) => {
        const examples = candidate.examples
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
          .slice(0, 2)
          .join(' / ');
        return `  ${candidate.id} | ${candidate.title} | ${examples || '—'}`;
      })
      .join('\n');
    return `Issue ${index + 1}: quote="${issue.quote}" correction="${issue.correction}" hint="${issue.grammarHint}"
Candidates:
${lines || '  (none)'}`;
  });

  return `A tutor flagged grammar problems in a ${l2Name} text. For each issue, choose the single HSK 2025 grammar point that best teaches the rule behind it, from that issue's candidate list only.

Return ONLY JSON: {"matches":[{"issue":1,"item_id":"25","confidence":"high"},{"issue":2,"item_id":null,"confidence":"low"}]}
- Use null when no candidate genuinely fits.
- Never invent an id that is not in that issue's candidate list.
- Judge by meaning and by the example sentences, not by string overlap with the quote.
- "confidence" is high, medium or low. Use low when the issue is more a style preference than a rule.

${blocks.join('\n\n')}`;
}

// ── Retrieval ─────────────────────────────────────────────────────────────

const CJK = /[\u3400-\u9fff]/;

/** Keep only letters and digits, lowercased — the comparable skeleton. */
function normalize(value: string): string {
  return (value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

function isCjk(char: string): boolean {
  return CJK.test(char);
}

/**
 * The strings a catalog row can be recognised by.
 *
 * `grammar_point` is atomic (`了`), while a title may carry a label
 * (`动态助词 了`) or a long pattern (`"把"字句1 主语+把+宾语+…`). Both are
 * indexed, and multi-item cells are split on the syllabus separators so
 * `无论……，都/也……` contributes each half.
 */
function keysOf(item: GrammarCatalogItem): string[] {
  const keys = new Set<string>();

  // Both fields are indexed WHOLE. Splitting a pattern on its `/` alternatives
  // (`动词+得/不得`) yields the fragment `动词得`, which is a substring of the
  // hint `助动词得` — that accidentally ranked a potential-complement row above
  // the modal verb the learner actually misused. SPEC-117 already split the
  // multi-item cells, so `grammar_point` needs no separator handling here.
  for (const value of [item.grammarPoint, item.title]) {
    const key = normalize(value || '');
    if (key && isCjk(key)) keys.add(key);
  }

  return [...keys];
}

function uniqueChars(value: string): string[] {
  return [...new Set([...normalize(value)].filter(isCjk))];
}

/** Adjacent CJK pairs — a cheap proxy for "the same label", not just the same letters. */
function cjkBigrams(value: string): Set<string> {
  const chars = [...normalize(value)].filter(isCjk);
  const pairs = new Set<string>();
  for (let index = 0; index < chars.length - 1; index += 1) {
    pairs.add(`${chars[index]!}${chars[index + 1]!}`);
  }
  return pairs;
}

/** Fraction of `needle`'s unique CJK characters present in `haystack`. */
function coverage(needle: string[], haystack: string): number {
  if (needle.length === 0) return 0;
  return needle.filter((char) => haystack.includes(char)).length / needle.length;
}

/**
 * Score one catalog item against one issue.
 *
 * The hint is weighted highest: it is the model's judgement of *what kind of
 * rule* is involved, which survives when the learner's span contains no
 * literal morpheme (an omitted `了`). Single-character keys only match the
 * hint — otherwise every `我` and `一` in the text pulls in pronoun and
 * measure-word rows and drowns the real candidate.
 */
export function scoreGrammarItem(
  item: GrammarCatalogItem,
  issue: Pick<GrammarIssue, 'quote' | 'correction' | 'grammarHint'>,
): number {
  const hint = normalize(issue.grammarHint);
  const span = normalize(`${issue.quote} ${issue.correction}`);
  const hintChars = uniqueChars(issue.grammarHint);
  const title = normalize(item.title);

  let best = 0;
  for (const key of keysOf(item)) {
    const length = [...key].length;
    if (hint.includes(key)) {
      // The hint literally contains the point (or its label + point).
      best = Math.max(best, 30 + Math.min(length, 8) * 3);
    } else if (length >= 2 && span.includes(key)) {
      // The learner's own span contains a specific point.
      best = Math.max(best, 12 + Math.min(length, 8) * 2);
    } else if (length >= 2) {
      // A long pattern row (`…把…`) whose hint is a substring of the key:
      // `把字句` is 3 of 20 key characters, so key-coverage is the wrong
      // direction here.
      if (hintChars.length >= 2 && coverage(hintChars, key) >= 0.8) {
        best = Math.max(best, 20 + Math.min(hintChars.length, 8) * 2);
      } else if (coverage([...new Set([...key].filter(isCjk))], hint) >= 0.8) {
        best = Math.max(best, 8 + coverage([...key], hint) * 4);
      }
    }
  }

  if (best < 20) return best;

  // Tie-break, in two parts:
  //
  // 1. The hint appears verbatim in the title. This is what puts the `把` **pattern**
  //    rows above the `把` measure-word row when the hint names `把字句`.
  // 2. The hint shares characters (and adjacent pairs) with the title's **label** —
  //    the words before the point. Only the label counts, because a pattern row's
  //    point contains placeholders like `动词` that would otherwise match every
  //    hint that happens to say `动词`.
  //
  // Part 2 is what puts `能愿动词 得` (152.05, the děi reading) above
  // `结构助词 得` and `可能补语 动词+得/不得` when the hint says `助动词 得`.
  const hintPhrase = normalize(issue.grammarHint);
  const hintPairs = cjkBigrams(issue.grammarHint);
  let bonus = title.includes(hintPhrase) ? 12 : 0;

  const label = normalize(item.title.split(/\s+/)[0] ?? '');
  if (label && label !== title) {
    const labelPairs = cjkBigrams(label);
    const sharedChars = hintChars.filter((char) => label.includes(char)).length;
    const sharedPairs = [...hintPairs].filter((pair) => labelPairs.has(pair)).length;
    bonus += Math.min(sharedChars, 4) + Math.min(sharedPairs * 2, 6);
  }

  return best + bonus;
}

/**
 * The shortlist for one issue: the top-scoring rows, deterministically ordered.
 *
 * Score, then the shorter title (a specific point beats a long pattern row on a
 * tie), then id, so the same input always produces the same list and the
 * `/chatgpt` response cache actually hits.
 */
export function retrieveGrammarCandidates(
  issue: Pick<GrammarIssue, 'quote' | 'correction' | 'grammarHint'>,
  catalog: GrammarCatalogItem[],
  limit = GRAMMAR_CANDIDATE_LIMIT,
): GrammarCandidate[] {
  return catalog
    .map((item) => ({ ...item, score: scoreGrammarItem(item, issue) }))
    .filter((candidate) => candidate.score > 0)
    .sort((a, b) => b.score - a.score || a.title.length - b.title.length || a.id.localeCompare(b.id))
    .slice(0, limit);
}

// ── Parsing ───────────────────────────────────────────────────────────────

/**
 * Pull the first balanced JSON object out of a model reply.
 *
 * Models wrap JSON in fences, prepend "Here is…", and sometimes echo a second
 * object; a fence-stripping regex alone loses the reply at the first `}` inside
 * a string. The scan tracks string state and escapes, so a `}` in a quote does
 * not end the object.
 */
export function extractJsonObject(raw: string): unknown | null {
  if (!raw) return null;
  const start = raw.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < raw.length; index += 1) {
    const char = raw[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(raw.slice(start, index + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * For fields the app consumes as data rather than prose: `quote`,
 * `correction`, `word`, `suggestion`, `grammar_hint`.
 *
 * The model is told not to wrap these in backticks, but the parser is where
 * that promise has to hold: a stray backtick in `word` would be sent to the
 * dictionary and a stray one in `quote` would show in the diff chip.
 */
function plain(value: unknown): string {
  return text(value).replace(/`/g, '').replace(/\*\*/g, '').trim();
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Validate and normalise a stage-1 reply.
 *
 * Drops what cannot be rendered (no quote, no correction, a "suggestion" that
 * repeats the word) rather than showing a half-empty row. Returns null when the
 * reply is not the expected shape at all, which the caller treats as an error —
 * a blank report must never look like "your text has no problems".
 */
export function parseFeedbackResponse(raw: unknown): CorrectiveFeedback | null {
  const source = typeof raw === 'string' ? extractJsonObject(raw) : raw;
  const root = record(source);
  if (!root) return null;

  const overall = text(root.overall);
  const grammarRaw = Array.isArray(root.grammar) ? root.grammar : [];
  const vocabularyRaw = Array.isArray(root.vocabulary) ? root.vocabulary : [];

  const grammar: GrammarIssue[] = grammarRaw
    .map(record)
    .filter((row): row is Record<string, unknown> => row !== null)
    .map((row) => ({
      quote: plain(row.quote),
      correction: plain(row.correction),
      explanation: text(row.explanation),
      grammarHint: plain(row.grammar_hint) || plain(row.grammarHint),
      itemId: null,
      itemTitle: null,
    }))
    .filter((issue) => issue.quote !== '' && issue.correction !== '')
    .slice(0, MAX_FEEDBACK_ISSUES);

  const vocabulary: VocabularyIssue[] = vocabularyRaw
    .map(record)
    .filter((row): row is Record<string, unknown> => row !== null)
    .map((row) => {
      const word = plain(row.word);
      const suggestion = plain(row.suggestion);
      return {
        // The span is display; the headwords are the lookup/save keys. Falling
        // back keeps a reply from an older prompt shape renderable.
        quote: plain(row.quote) || word,
        correction: plain(row.correction) || suggestion,
        word,
        suggestion,
        reason: text(row.reason),
      };
    })
    .filter(
      (item) =>
        item.word !== '' &&
        item.suggestion !== '' &&
        normalize(item.suggestion) !== normalize(item.word),
    )
    .slice(0, MAX_FEEDBACK_ISSUES);

  if (!overall && grammar.length === 0 && vocabulary.length === 0) return null;
  return { overall, grammar, vocabulary };
}

/** Validate a stage-2 reply into 1-based matches. */
export function parseGrammarMatches(raw: unknown): GrammarMatch[] {
  const source = typeof raw === 'string' ? extractJsonObject(raw) : raw;
  const root = record(source);
  if (!root) return [];
  const list = Array.isArray(root.matches)
    ? root.matches
    : Array.isArray(source)
      ? (source as unknown[])
      : [];

  return list
    .map(record)
    .filter((row): row is Record<string, unknown> => row !== null)
    .map((row) => {
      const issue = Number(row.issue);
      const confidenceRaw = text(row.confidence).toLowerCase();
      const confidence: GrammarMatch['confidence'] =
        confidenceRaw === 'high' || confidenceRaw === 'medium' ? confidenceRaw : 'low';
      return {
        issue: Number.isFinite(issue) ? Math.trunc(issue) : -1,
        itemId: text(row.item_id) || text(row.itemId) || null,
        confidence,
      };
    })
    .filter((match) => match.issue > 0);
}

/**
 * Attach the adjudicated ids to the issues.
 *
 * Three gates, all deliberate:
 * - the issue number must exist,
 * - the id must be in **that issue's** shortlist (a hallucinated id, or one
 *   borrowed from another issue's list, is dropped),
 * - low confidence means no chip.
 */
export function mergeGrammarMatches(opts: {
  feedback: CorrectiveFeedback;
  matches: GrammarMatch[];
  candidates: GrammarCandidate[][];
}): CorrectiveFeedback {
  const { feedback, matches, candidates } = opts;
  const byIssue = new Map(matches.map((match) => [match.issue, match]));

  return {
    ...feedback,
    grammar: feedback.grammar.map((issue, index) => {
      const match = byIssue.get(index + 1);
      if (!match || !match.itemId || match.confidence === 'low') return issue;
      const chosen = (candidates[index] ?? []).find((candidate) => candidate.id === match.itemId);
      return chosen ? { ...issue, itemId: chosen.id, itemTitle: chosen.title } : issue;
    }),
  };
}

// ── Pipeline (shared by web and mobile) ───────────────────────────────────

/** Which of the two model calls is in flight; drives the dialog's status line. */
export type FeedbackStage = 'analyzing' | 'matching';

export interface CorrectiveFeedbackResult {
  feedback: CorrectiveFeedback;
  /** True when the text was longer than MAX_FEEDBACK_CHARS and was cut. */
  truncated: boolean;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

/**
 * Run the whole pipeline: analyse → retrieve → adjudicate.
 *
 * Transport is injected (`ask` and `loadCatalog`) because the web app reaches
 * the model through its own cached route and the mobile app reaches Flask
 * directly; everything above the I/O is identical and lives here so the two
 * clients cannot drift.
 *
 * A **stage-2** failure degrades to the stage-1 report with empty chip slots:
 * losing the chips is a degradation, throwing away the analysis the user
 * already waited for is not. Aborts always propagate. `onDegrade` lets the
 * caller log the failure with its own app prefix.
 */
export async function runCorrectiveFeedback(options: {
  source: CorrectiveFeedbackSource;
  l1Name: string;
  l2Name: string;
  ask: (prompt: string, maxTokens: number) => Promise<string>;
  loadCatalog: () => Promise<GrammarCatalogItem[]>;
  onStage?: (stage: FeedbackStage) => void;
  onDegrade?: (error: unknown) => void;
}): Promise<CorrectiveFeedbackResult> {
  const { source, l1Name, l2Name, ask, loadCatalog, onStage, onDegrade } = options;

  let prompt: string;
  let truncated: boolean;
  if (source.kind === 'text') {
    const sliced = sliceFeedbackText(source.text);
    prompt = buildFeedbackPrompt({ text: sliced.text, l1Name, l2Name });
    truncated = sliced.truncated;
  } else {
    const sliced = sliceChatTurns(source.turns);
    prompt = buildChatFeedbackPrompt({
      turns: sliced.turns,
      l1Name,
      l2Name,
      situation: source.situation,
      studentRole: source.studentRole,
      aiRole: source.aiRole,
    });
    truncated = sliced.truncated;
  }

  onStage?.('analyzing');
  const raw = await ask(prompt, 2000);

  const parsed = parseFeedbackResponse(raw);
  if (!parsed) throw new Error('unparseable feedback response');

  let feedback = parsed;

  if (parsed.grammar.length > 0) {
    const catalog = await loadCatalog();
    const candidates = parsed.grammar.map((issue) =>
      retrieveGrammarCandidates(issue, catalog),
    );

    if (candidates.some((list) => list.length > 0)) {
      onStage?.('matching');
      try {
        const matchesRaw = await ask(
          buildGrammarMatchPrompt({ issues: parsed.grammar, candidates, l2Name }),
          600,
        );
        feedback = mergeGrammarMatches({
          feedback: parsed,
          matches: parseGrammarMatches(matchesRaw),
          candidates,
        });
      } catch (error) {
        if (isAbortError(error)) throw error;
        onDegrade?.(error);
        feedback = parsed;
      }
    }
  }

  return { feedback, truncated };
}
