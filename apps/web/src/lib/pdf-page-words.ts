import { segmentSentences, type PopupContextRange } from '@langplayer/utils';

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
  const positionedRuns: { run: PdfTextRun; base: number; bounds: PdfWordBounds; measured: number }[] = [];
  try {
    segmenter = new Intl.Segmenter(locale, { granularity: 'word' });
  } catch {
    // Older browsers fall back to Unicode fragments.
  }
  for (const run of runs) {
    if (!run.text.trim()) {
      if (previous && text && !/\s$/u.test(text)) text += ' ';
      previous = run;
      continue;
    }
    if (previous && text && !/\s$/u.test(text) && !/^\s/u.test(run.text)) {
      const a = previous.bounds;
      const b = run.bounds;
      const joined = a && b && Math.abs(b.y - a.y) < Math.min(a.height, b.height) / 2 &&
        Math.abs(b.x - a.x - a.width) < Math.min(a.height, b.height) * 0.12;
      if (previous.endOfLine || !joined) text += ' ';
    }
    const base = text.length;
    // PDF font maps sometimes emit a Kangxi radical in place of the
    // visually identical Han character. This narrow Unicode fold preserves
    // UTF-16 length, so positionedRuns still measures the original glyphs.
    text += run.text.replace(/[\u2f00-\u2fd5]/gu, glyph => glyph.normalize('NFKC'));
    previous = run;
    if (!run.bounds) continue;
    const measured = run.measure(run.text);
    if (measured > 0 && run.bounds.width > 0 && run.bounds.height > 0) {
      positionedRuns.push({ run, base, bounds: run.bounds, measured });
    }
  }

  // Segment the reconstructed text, not individual PDF runs: a run can split
  // a word at a font change, or contain many words with no separating space.
  const parts = segmenter
    ? Array.from(segmenter.segment(text)).filter(p => p.isWordLike).map(p => ({ text: p.segment, index: p.index }))
    : Array.from(text.matchAll(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]\p{M}*|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{M}\p{N}])+/gu),
        m => ({ text: m[0], index: m.index }));
  let firstRun = 0;
  for (const part of parts) {
    const end = part.index + part.text.length;
    while (firstRun < positionedRuns.length &&
      positionedRuns[firstRun]!.base + positionedRuns[firstRun]!.run.text.length <= part.index) firstRun++;
    let bounds: PdfWordBounds | undefined;
    for (let i = firstRun; i < positionedRuns.length; i++) {
      const { run, base, bounds: b, measured } = positionedRuns[i]!;
      if (base >= end) break;
      const from = run.measure(run.text.slice(0, Math.max(0, part.index - base))) / measured;
      const to = run.measure(run.text.slice(0, end - base)) / measured;
      if (!(to > from)) continue;
      const x = b.x + b.width * from;
      const right = b.x + b.width * to;
      if (bounds) {
        const left = Math.min(bounds.x, x);
        const top = Math.min(bounds.y, b.y);
        bounds = { x: left, y: top, width: Math.max(bounds.x + bounds.width, right) - left,
          height: Math.max(bounds.y + bounds.height, b.y + b.height) - top };
      } else {
        bounds = { x, y: b.y, width: right - x, height: b.height };
      }
    }
    if (bounds) words.push({ text: part.text, offset: part.index, bounds });
  }
  return { text, words };
}

export function pdfWordAt(
  map: PdfPageWordMap, x: number, y: number, locale: string,
): (PdfPageWord & { sentence: string; focus?: PopupContextRange }) | undefined {
  const word = map.words.find(({ bounds: b }) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height);
  if (!word) return;
  return { ...word, ...pdfContextWindow(map.text, word.offset, word.offset + word.text.length, locale, true) };
}

function pdfContextWindow(
  source: string, start: number, end: number, locale: string, compact = false,
): { sentence: string; focus?: PopupContextRange } {
  const segment = segmentSentences(source, locale).find(item => item.start <= start && start < item.end);
  const limit = compact && (!segment || segment.text.trim().length > 700);
  const left = limit ? Math.max(segment?.start ?? 0, start - 230) : segment?.start ?? 0;
  const right = limit ? Math.min(segment?.end ?? source.length, end + 230) : segment?.end ?? source.length;
  const value = source.slice(left, right);
  const trimmedStart = left + value.length - value.trimStart().length;
  const sentence = value.trim();
  const focus = { start: start - trimmedStart, end: Math.min(sentence.length, end - trimmedStart) };
  return { sentence, focus: focus.start >= 0 && focus.start < focus.end ? focus : undefined };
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
  return { text, offset: start, bounds, ...pdfContextWindow(map.text, start, end, locale) };
}

/** Whole forms only. Mark each positioned word of an exactly matched saved phrase. */
export function pdfSavedMatches(map: PdfPageWordMap, forms: ReadonlySet<string>) {
  const phrases: { first: PdfPageWord; last: PdfPageWord }[] = [];
  if (!forms.size) return { phrases, bounds: [] };
  const normalize = (value: string) => value.trim().normalize('NFC').toLowerCase().replace(/\s+/gu, ' ');
  const saved = new Set<string>();
  const phraseLengths = new Map<string, number>();
  for (const form of forms) {
    const normalized = normalize(form);
    if (!normalized) continue;
    saved.add(normalized);
    const [first, ...rest] = normalized.split(' ');
    if (first && rest.length) phraseLengths.set(first, Math.max(rest.length + 1, phraseLengths.get(first) ?? 0));
  }
  const marked = new Set<number>();
  const { text, words } = map;
  for (let i = 0; i < words.length; i++) {
    const first = words[i]!;
    const head = normalize(first.text);
    if (saved.has(head)) marked.add(i);
    const limit = Math.min(words.length, i + (phraseLengths.get(head) ?? 0));
    for (let j = i + 1; j < limit; j++) {
      const end = words[j]!;
      if (!saved.has(normalize(text.slice(first.offset, end.offset + end.text.length)))) continue;
      phrases.push({ first, last: end });
      for (let k = i; k <= j; k++) marked.add(k);
    }
  }
  phrases.sort((a, b) => (b.last.offset + b.last.text.length - b.first.offset) -
    (a.last.offset + a.last.text.length - a.first.offset));
  return { phrases, bounds: words.filter((_, i) => marked.has(i)).map(word => word.bounds) };
}

export function pdfSavedWordBounds(map: PdfPageWordMap, forms: ReadonlySet<string>): PdfWordBounds[] {
  return pdfSavedMatches(map, forms).bounds;
}

export type PdfGlossLabel = { text: string; bounds: PdfWordBounds };

export function pdfSavedGlossTargets(map: PdfPageWordMap, matches: ReturnType<typeof pdfSavedMatches>) {
  const marked = new Set(matches.bounds);
  const covered = new Set<PdfPageWord>();
  const labels: PdfGlossLabel[] = [];
  for (const { first, last } of matches.phrases) {
    if (covered.has(first)) continue;
    const words = map.words.filter(word => word.offset >= first.offset && word.offset <= last.offset);
    for (const word of words) covered.add(word);
    const firstLine = words.filter(word => Math.abs(word.bounds.y - first.bounds.y) < first.bounds.height / 2);
    const maxX = Math.max(...firstLine.map(word => word.bounds.x + word.bounds.width));
    labels.push({
      text: map.text.slice(first.offset, last.offset + last.text.length).replace(/\s+/gu, ' '),
      bounds: { ...first.bounds, width: maxX - first.bounds.x },
    });
  }
  for (const word of map.words) {
    if (marked.has(word.bounds) && !covered.has(word)) labels.push({ text: word.text, bounds: word.bounds });
  }
  return labels.sort((a, b) => a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x).slice(0, 10);
}

export function pdfSavedPhraseForWord(
  map: PdfPageWordMap, phrases: ReturnType<typeof pdfSavedMatches>['phrases'], word: PdfPageWord, locale: string,
) {
  const phrase = phrases.find(({ first, last }) => word.offset >= first.offset && word.offset <= last.offset);
  const range = phrase && pdfWordRange(map, phrase.first, phrase.last, locale);
  return range && { ...range, text: range.text.replace(/\s+/gu, ' ') };
}

export function fittedPdfPageRect(frame: PdfWordBounds, naturalWidth: number, naturalHeight: number): PdfWordBounds | null {
  if (naturalWidth <= 0 || naturalHeight <= 0 || frame.width <= 0 || frame.height <= 0) return null;
  const scale = Math.min(frame.width / naturalWidth, frame.height / naturalHeight);
  const width = naturalWidth * scale;
  const height = naturalHeight * scale;
  return { x: frame.x + (frame.width - width) / 2, y: frame.y + (frame.height - height) / 2, width, height };
}
