import type { PdfEmbeddedRange, PdfPageTextSpan } from './pdf-reader';
import type { PdfViewPoint } from './pdf-page-hit';

// Keep original UTF-16 offsets (including PDF line breaks) for native geometry.
// Apostrophes inside a word are part of it; punctuation at either edge is not.
const TOKEN = /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*/gu;
const SPACE = /\s+/gu;
const HAN_FORM = /^(?:\p{Script=Han}\p{M}*)+$/u;
const HAN_RUN = /(?:\p{Script=Han}\p{M}*)+/gu;
const JAPANESE_FORM = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{M}ー]+$/u;
const JAPANESE_RUN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{M}ー]+/gu;

export type PdfSavedPhrase = PdfEmbeddedRange & { end: number };

export function pdfSavedPhraseAt(phrases: readonly PdfSavedPhrase[], point: PdfViewPoint) {
  return phrases.find(phrase => phrase.bounds.some(box =>
    point.x >= box.x && point.x <= box.x + box.width &&
    point.y >= box.y && point.y <= box.y + box.height,
  ));
}

export function pdfSavedWordSpans(text: string, forms: ReadonlySet<string>, unspacedScript?: 'han' | 'japanese'): PdfPageTextSpan[] {
  if (!text || forms.size === 0) return [];
  const single = new Set<string>();
  const phrases = new Map<string, string[][]>();
  const unspacedForm = unspacedScript === 'japanese' ? JAPANESE_FORM : HAN_FORM;
  const unspacedRun = unspacedScript === 'japanese' ? JAPANESE_RUN : HAN_RUN;
  const unspacedByFirst = new Map<string, string[]>();
  for (const form of forms) {
    const normalized = form.trim().toLowerCase();
    const words = normalized.split(SPACE);
    if (!normalized) continue;
    if (unspacedScript && unspacedForm.test(normalized)) {
      // Index by the first UTF-16 code unit. An exact match below still
      // includes the entire form and respects the original PDF offsets.
      const first = normalized[0]!;
      const bucket = unspacedByFirst.get(first) ?? [];
      bucket.push(normalized);
      unspacedByFirst.set(first, bucket);
    } else if (words.length === 1) single.add(normalized);
    else {
      const bucket = phrases.get(words[0]!) ?? [];
      bucket.push(words);
      phrases.set(words[0]!, bucket);
    }
  }
  const tokens = Array.from(text.matchAll(TOKEN), (match) => ({
    start: match.index!,
    end: match.index! + match[0].length,
    form: match[0].toLowerCase(),
  }));
  const spans: PdfPageTextSpan[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const first = tokens[i]!;
    let longest = 0;
    for (const phrase of phrases.get(first.form) ?? []) {
      if (phrase.length <= longest || i + phrase.length > tokens.length) continue;
      if (phrase.every((form, k) => tokens[i + k]!.form === form && (k === 0
        || /^\s+$/u.test(text.slice(tokens[i + k - 1]!.end, tokens[i + k]!.start))))) {
        longest = phrase.length;
      }
    }
    if (longest) {
      spans.push({ start: first.start, end: tokens[i + longest - 1]!.end });
      i += longest - 1;
    } else if (single.has(first.form)) {
      spans.push({ start: first.start, end: first.end });
    }
  }
  if (!unspacedByFirst.size) return spans;
  for (const bucket of unspacedByFirst.values()) bucket.sort((a, b) => b.length - a.length);
  for (const run of text.matchAll(unspacedRun)) {
    const offset = run.index!;
    for (let i = 0; i < run[0].length;) {
      const form = unspacedByFirst.get(run[0][i]!)?.find(candidate =>
        run[0].startsWith(candidate, i) &&
        // A saved form without a variation selector must not leave half
        // of a grapheme outside the verified native rectangle.
        !/^\p{M}/u.test(run[0].slice(i + candidate.length)));
      if (!form) {
        i += run[0].codePointAt(i)! > 0xffff ? 2 : 1;
        continue;
      }
      const span = { start: offset + i, end: offset + i + form.length };
      // Keep existing explicit spaced phrases intact if there is overlap.
      if (!spans.some(existing => existing.start < span.end && span.start < existing.end)) spans.push(span);
      i += form.length;
    }
  }
  return spans.sort((a, b) => a.start - b.start);
}

/** Match the same pinned canonical head used by Text View, even when a synced
 * saved record lists only an inflected form. The caller resolves and validates
 * entry identity; this helper never guesses stems or expands fuzzy matches. */
export function pdfSavedFormsWithCanonicalHeads<T>(
  source: ReadonlyMap<string, T>, records: readonly T[], canonicalHead: (record: T) => string | undefined,
) {
  const byForm = new Map(source);
  for (const record of records) {
    const form = canonicalHead(record)?.trim().toLowerCase();
    if (form && !byForm.has(form)) byForm.set(form, record);
  }
  return { savedFormSet: new Set(byForm.keys()), savedRecordByForm: byForm };
}

/** Unique visible headword candidates for bounded exact dictionary hydration.
 * Keep this independent from stemming or matching so only confirmed saved IDs
 * can contribute canonical forms. Numbers/punctuation are not dictionary
 * candidates. Page text itself is never modified. */
export function pdfVisibleHeadwordCandidates(text: string, known: ReadonlySet<string>): string[] {
  const candidates = new Set<string>();
  for (const match of text.matchAll(TOKEN)) {
    const word = match[0].toLowerCase();
    if (/\p{L}/u.test(word) && !known.has(word)) candidates.add(word);
  }
  return [...candidates];
}
