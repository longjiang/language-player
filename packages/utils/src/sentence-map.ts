/**
 * Sentence-to-sentence mapping between an L2 block and its translation.
 *
 * Translations are fetched per block (paragraph), not per sentence, so the
 * reader derives the mapping client-side. A block's text can carry **hard line
 * breaks** (a book's verse / address / specimen block, an OCR'd caption block);
 * the readers render those breaks as real line breaks, and the backend returns
 * the translation with the same line structure (SPEC-006). The mapping is
 * therefore two-level, and in this order:
 *
 *   1. **Lines** — the block and its translation are split at hard breaks
 *      first. A break is structure, not prose: two columns that agree on their
 *      lines must agree on them no matter how many sentences each line holds,
 *      so line k of the translation always answers line k of the L2 text. When
 *      the counts differ (a source with a stray trailing break, an older
 *      cached translation) lines align proportionally by position.
 *   2. **Sentences within a line** — each line is segmented by sentence-final
 *      punctuation, and an L2 sentence pairs with the translation sentence of
 *      its own line whose position within that line is nearest.
 *
 * The result is that hovering a token always lands in the right translation
 * LINE, and as close as possible within it. Text with no hard breaks behaves
 * exactly as a single line, i.e. the previous sentence-only behaviour.
 *
 * v1 alignment inside a line is approximate by design: it trusts the
 * translation to keep sentence order, which LLM paragraph translations
 * typically do. When segmentation fails, callers get `null` and simply render
 * the plain translation.
 */

/** Char range in a source string; end exclusive. */
export interface SentenceRange {
  start: number;
  end: number;
}

export interface SentenceMap {
  /** Translation sentences in order — render these to cover the full text. */
  tr: SentenceRange[];
  /** l2[i] ↔ tr[i] aligned pairs (proportional when the counts differ). */
  pairs: { l2: SentenceRange; tr: SentenceRange }[];
}

/** Sentence-final punctuation (L2 scripts + Latin + common L1 scripts). */
const FINAL_PUNCT = /[。！？；．｡.!?;…]/u;
/** Trailing quotes/brackets that stay attached to their sentence. */
const CLOSERS = /["”'』」）)\]】]/u;
/** Common abbreviations whose trailing dot must not end a sentence. */
const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'st', 'vs', 'etc', 'ie', 'eg', 'no', 'prof',
  'sr', 'jr', 'dept', 'fig', 'approx', 'min', 'max', 'jan', 'feb', 'mar',
  'apr', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec',
]);

/** True when `text[i]` is a hard line break (LF or CR; CRLF is one run). */
function isBreak(text: string, i: number): boolean {
  const ch = text[i];
  return ch === '\n' || ch === '\r';
}

/**
 * Hard-line ranges of `text`. Each range INCLUDES its trailing break, so the
 * slices concatenate back to the original string exactly (the renderer relies
 * on that to reproduce the breaks). A text without breaks is one range.
 */
function lineRanges(text: string): SentenceRange[] {
  const out: SentenceRange[] = [];
  const n = text.length;
  let start = 0;
  let i = 0;
  while (i < n) {
    if (isBreak(text, i)) {
      let j = i;
      while (j < n && isBreak(text, j)) j++;
      out.push({ start, end: j });
      start = j;
      i = j;
    } else {
      i++;
    }
  }
  if (start < n) out.push({ start, end: n });
  return out;
}

/** True when `text[i]` ends a sentence (with cheap false-split guards). */
function isSentenceEnd(text: string, i: number): boolean {
  const ch = text[i]!;
  if (!FINAL_PUNCT.test(ch)) return false;
  if (ch === '.') {
    // Decimal point: "3.14"
    if (
      i > 0 &&
      i + 1 < text.length &&
      /\d/.test(text[i - 1]!) &&
      /\d/.test(text[i + 1]!)
    ) {
      return false;
    }
    // Initials / abbreviations: "J. K. Rowling", "Mr. Smith" — a dot after a
    // letter that follows whitespace (or the string start) is an initial, and
    // a dot after a known abbreviation never ends a sentence.
    const prevIsLetter = i > 0 && /[A-Za-z]/.test(text[i - 1]!);
    if (prevIsLetter) {
      const beforeIsBoundary = i < 2 || /\s/.test(text[i - 2]!);
      if (beforeIsBoundary) return false;
      let wordStart = i - 1;
      while (wordStart > 0 && /[A-Za-z]/.test(text[wordStart - 1]!)) wordStart--;
      const word = text.slice(wordStart, i).toLowerCase();
      if (ABBREVIATIONS.has(word)) return false;
    }
  }
  return true;
}

/** Split text into sentence char ranges; the last segment may lack final
 *  punctuation. Always covers the whole string, in order. */
export function segmentSentences(text: string): SentenceRange[] {
  const out: SentenceRange[] = [];
  let start = 0;
  let i = 0;
  const n = text.length;
  while (i < n) {
    if (isSentenceEnd(text, i)) {
      let j = i;
      // Absorb punctuation runs ("…。", "!?") then trailing closers.
      while (j < n && FINAL_PUNCT.test(text[j]!)) j++;
      while (j < n && CLOSERS.test(text[j]!)) j++;
      out.push({ start, end: j });
      start = j;
      i = j;
    } else {
      i++;
    }
  }
  if (start < n) out.push({ start, end: n });
  return out;
}

/** One hard line of a text: its range plus the sentence ranges inside it. */
interface LineSentences {
  range: SentenceRange;
  sentences: SentenceRange[];
}

/** Split `text` into hard lines, then each line into sentences. */
function splitLinesWithSentences(text: string): LineSentences[] {
  return lineRanges(text).map((range) => {
    const slice = text.slice(range.start, range.end);
    return {
      range,
      sentences: segmentSentences(slice).map((s) => ({
        start: s.start + range.start,
        end: s.end + range.start,
      })),
    };
  });
}

/** Midpoint of `range` as a fraction of `of`'s length (0…1). */
function midFraction(range: SentenceRange, of: SentenceRange): number {
  const len = Math.max(1, of.end - of.start);
  return ((range.start + range.end) / 2 - of.start) / len;
}

/**
 * `range` with its trailing hard break removed. `map.tr` keeps the break (a
 * renderer that emits one span per segment reproduces the text exactly), but a
 * PAIR is what the hover/tap highlight paints: leaving the break on it makes
 * the highlight run past the line's last glyph to the column edge.
 */
function withoutTrailingBreak(text: string, range: SentenceRange): SentenceRange {
  let end = range.end;
  while (end > range.start && isBreak(text, end - 1)) end--;
  return { start: range.start, end };
}

/** Index of `target`'s nearest value in `candidates` (0 when empty). */
function nearest(target: number, candidates: number[]): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const d = Math.abs(candidates[i]! - target);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

/**
 * For each L2 line, the translation line it aligns to. Equal counts pair 1:1;
 * otherwise each L2 line maps to the translation line whose midpoint fraction
 * is nearest (same best-effort policy as sentences within a line).
 */
function alignedLineIndexes(l2: LineSentences[], tr: LineSentences[]): number[] {
  if (l2.length === tr.length) return l2.map((_, i) => i);
  const l2Whole: SentenceRange = { start: 0, end: l2[l2.length - 1]!.range.end };
  const trWhole: SentenceRange = { start: 0, end: tr[tr.length - 1]!.range.end };
  const trMids = tr.map((l) => midFraction(l.range, trWhole));
  return l2.map((l) => nearest(midFraction(l.range, l2Whole), trMids));
}

/**
 * Build the L2↔translation map (see the module docstring for the two-level
 * alignment). Null when either side has nothing to align (empty text or a
 * parse failure) so callers fall back to the plain translation.
 */
export function buildSentenceMap(l2Text: string, trText: string): SentenceMap | null {
  const l2Lines = splitLinesWithSentences(l2Text);
  const trLines = splitLinesWithSentences(trText);
  // Flat translation sentences, covering the whole translation in order.
  const tr: SentenceRange[] = trLines.flatMap((l) => l.sentences);
  const l2SentenceCount = l2Lines.reduce((n, l) => n + l.sentences.length, 0);
  if (l2SentenceCount === 0 || tr.length === 0) return null;

  const l2Whole: SentenceRange = { start: 0, end: l2Lines[l2Lines.length - 1]!.range.end };
  const trWhole: SentenceRange = { start: 0, end: trLines[trLines.length - 1]!.range.end };
  const lineTargets = alignedLineIndexes(l2Lines, trLines);
  // A target line can be empty (a blank translation line). Pairs must always
  // point at a real `tr` entry, so such a line falls back to the nearest
  // non-empty translation line.
  const nonEmptyTargets = trLines
    .map((l, i) => (l.sentences.length > 0 ? i : -1))
    .filter((i) => i >= 0);

  const pairs: { l2: SentenceRange; tr: SentenceRange }[] = [];
  for (let k = 0; k < l2Lines.length; k++) {
    const l2Line = l2Lines[k]!;
    if (l2Line.sentences.length === 0) continue;
    let target = lineTargets[k]!;
    if (trLines[target]!.sentences.length === 0) {
      const byFraction = nonEmptyTargets.map((i) => midFraction(trLines[i]!.range, trWhole));
      target = nonEmptyTargets[nearest(midFraction(l2Line.range, l2Whole), byFraction)]!;
    }
    const trLine = trLines[target]!;
    const trMids = trLine.sentences.map((s) => midFraction(s, trLine.range));
    for (const s of l2Line.sentences) {
      const idx = nearest(midFraction(s, l2Line.range), trMids);
      const sentence = trLine.sentences[idx]!;
      // The pair is the highlight target, so it stops at the line's last glyph
      // even though the segment itself carries the break (see withoutTrailingBreak).
      pairs.push({ l2: s, tr: withoutTrailingBreak(trText, sentence) });
    }
  }

  return { tr, pairs };
}

/** Index into `map.pairs` of the L2 sentence containing `pos`, or null. */
export function sentenceIndexAt(map: SentenceMap, pos: number): number | null {
  for (let i = 0; i < map.pairs.length; i++) {
    const s = map.pairs[i]!.l2;
    if (pos >= s.start && pos < s.end) return i;
  }
  return null;
}

/**
 * Reuse the exact reader-highlight sentence for this offset. When an offset
 * cannot be reconstructed, show the already translated block rather than an
 * unrelated sentence or a fresh translation without the surrounding context.
 * Null means the reader's block translation is already pending.
 */
export function readerContextTranslation(
  source: string,
  translation: string | null | undefined,
  offset: number | undefined,
): string | null | undefined {
  if (translation == null) return translation;
  const fallback = translation.trim();
  if (!fallback) return undefined;
  if (offset === undefined) return fallback;
  const map = buildSentenceMap(source, translation);
  const index = map ? sentenceIndexAt(map, offset) : null;
  const range = index === null ? undefined : map?.pairs[index]?.tr;
  return (range && translation.slice(range.start, range.end).trim()) || fallback;
}
