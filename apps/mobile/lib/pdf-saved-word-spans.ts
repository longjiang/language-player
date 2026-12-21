import type { PdfEmbeddedRange, PdfPageTextSpan } from './pdf-reader';
import type { PdfViewPoint } from './pdf-page-hit';

// Keep original UTF-16 offsets (including PDF line breaks) for native geometry.
// Apostrophes inside a word are part of it; punctuation at either edge is not.
const TOKEN = /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*/gu;
const SPACE = /\s+/gu;

export type PdfSavedPhrase = PdfEmbeddedRange & { end: number };

export function pdfSavedPhraseAt(phrases: readonly PdfSavedPhrase[], point: PdfViewPoint) {
  return phrases.find(phrase => phrase.bounds.some(box =>
    point.x >= box.x && point.x <= box.x + box.width &&
    point.y >= box.y && point.y <= box.y + box.height,
  ));
}

export function pdfSavedWordSpans(text: string, forms: ReadonlySet<string>): PdfPageTextSpan[] {
  if (!text || forms.size === 0) return [];
  const single = new Set<string>();
  const phrases = new Map<string, string[][]>();
  for (const form of forms) {
    const normalized = form.trim().toLowerCase();
    const words = normalized.split(SPACE);
    if (!normalized) continue;
    if (words.length === 1) single.add(normalized);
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
  return spans;
}
