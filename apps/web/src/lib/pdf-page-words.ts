import { sentenceContaining } from '@langplayer/utils';

export interface PdfWordBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfPageWord {
  text: string;
  offset: number;
  bounds: PdfWordBounds;
}

export interface PdfPageWordMap {
  text: string;
  words: PdfPageWord[];
}

export interface PdfTextRun {
  text: string;
  bounds: PdfWordBounds | null;
  endOfLine: boolean;
  measure: (text: string) => number;
}

/** Coordinates are fractions of the rendered page, not the window. */
export function buildPdfPageWordMap(runs: PdfTextRun[], locale: string): PdfPageWordMap {
  const words: PdfPageWord[] = [];
  let text = '';
  let segmenter: Intl.Segmenter | undefined;
  let previous: PdfTextRun | undefined;
  try {
    segmenter = new Intl.Segmenter(locale, { granularity: 'word' });
  } catch {
    // Older browsers and unknown locale tags still support Unicode word runs.
  }
  for (const run of runs) {
    if (!run.text.trim()) {
      if (previous && text && !/\s$/u.test(text)) text += ' ';
      previous = run;
      continue;
    }
    if (previous && text && !/\s$/u.test(text) && !/^\s/u.test(run.text)) {
      // PDF text items can split a word at a font boundary.
      const a = previous.bounds;
      const b = run.bounds;
      const joined = a && b && Math.abs(b.y - a.y) < Math.min(a.height, b.height) / 2 &&
        Math.abs(b.x - a.x - a.width) < Math.min(a.height, b.height) * 0.12;
      if (previous.endOfLine || !joined) text += ' ';
    }
    const base = text.length;
    text += run.text;
    previous = run;
    if (!run.bounds) continue;
    const { x, y, width, height } = run.bounds;
    const measured = run.measure(run.text);
    if (!(measured > 0 && width > 0 && height > 0)) continue;
    const parts = segmenter
      ? Array.from(segmenter.segment(run.text)).filter(p => p.isWordLike).map(p => ({ text: p.segment, index: p.index }))
      : Array.from(run.text.matchAll(/[\p{L}\p{M}\p{N}]+/gu), m => ({ text: m[0], index: m.index }));
    for (const part of parts) {
      const start = run.measure(run.text.slice(0, part.index)) / measured;
      const end = run.measure(run.text.slice(0, part.index + part.text.length)) / measured;
      if (!(end > start)) continue;
      const offset = base + part.index;
      const bounds = { x: x + width * start, y, width: width * (end - start), height };
      const prior = words.at(-1);
      if (prior && prior.offset + prior.text.length === offset &&
        Math.abs(prior.bounds.y - y) < Math.min(prior.bounds.height, height) / 2 &&
        Math.abs(prior.bounds.x + prior.bounds.width - bounds.x) < height * 0.12) {
        prior.text += part.text;
        prior.bounds.width = bounds.x + bounds.width - prior.bounds.x;
      } else {
        words.push({ text: part.text, offset, bounds });
      }
    }
  }
  return { text, words };
}

export function pdfWordAt(
  map: PdfPageWordMap, x: number, y: number, locale: string,
): (PdfPageWord & { sentence: string }) | undefined {
  const word = map.words.find(({ bounds: b }) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height);
  if (!word) return;
  const sentence = sentenceContaining(map.text, word.offset, locale);
  return { ...word, sentence: sentence.length <= 700 ? sentence : map.text.slice(Math.max(0, word.offset - 230), word.offset + word.text.length + 230).trim() };
}

export function pdfSelectionEnd(map: PdfPageWordMap, x: number, y: number): PdfPageWord | undefined {
  // Snap through spaces and line breaks, but not onto distant page furniture.
  let nearest: PdfPageWord | undefined;
  let distance = Infinity;
  for (const word of map.words) {
    const b = word.bounds;
    const dx = Math.max(b.x - x, x - b.x - b.width, 0);
    const dy = Math.max(b.y - y, y - b.y - b.height, 0);
    if (dy > b.height || dx > Math.max(0.04, b.height * 2)) continue;
    const score = Math.hypot(dx, dy * 3);
    if (score < distance) { nearest = word; distance = score; }
  }
  return nearest;
}

export function pdfWordRange(map: PdfPageWordMap, first: PdfPageWord, last: PdfPageWord, locale: string) {
  if (first.offset === last.offset) return undefined;
  const start = Math.min(first.offset, last.offset);
  const endWord = first.offset > last.offset ? first : last;
  const end = endWord.offset + endWord.text.length;
  const bounds = map.words.filter(word => word.offset >= start && word.offset < end).map(word => word.bounds);
  const text = map.text.slice(start, end).trim();
  return { text, offset: start, bounds, sentence: sentenceContaining(map.text, start, locale) };
}

export function fittedPdfPageRect(frame: PdfWordBounds, naturalWidth: number, naturalHeight: number): PdfWordBounds | null {
  if (naturalWidth <= 0 || naturalHeight <= 0 || frame.width <= 0 || frame.height <= 0) return null;
  const scale = Math.min(frame.width / naturalWidth, frame.height / naturalHeight);
  const width = naturalWidth * scale;
  const height = naturalHeight * scale;
  return { x: frame.x + (frame.width - width) / 2, y: frame.y + (frame.height - height) / 2, width, height };
}
