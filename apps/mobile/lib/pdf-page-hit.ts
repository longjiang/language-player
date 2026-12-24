import { PDF_OVERLAY_DEFAULTS, pdfGlossBaseline } from '@langplayer/shared';
import { normalizePdfKangxiRadicals, segmentSentences } from '@langplayer/utils';

export interface PdfTextRange { start: number; end: number }

/** The native offset may point inside the word, but not into some other word.
 * Only repair a mismatched offset if there is exactly one whole-word match. */
export function pdfWordContext(text: string, word: string, offset: number, locale: string) {
  if (!text || !word || !Number.isInteger(offset) || offset < 0) return undefined;
  text = normalizePdfKangxiRadicals(text);
  word = normalizePdfKangxiRadicals(word);
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const boundary = (value: string) => /[\p{L}\p{M}\p{N}]/u.test(value);
  const matches = Array.from(text.matchAll(new RegExp(escaped, 'giu'))).flatMap(match => {
    const start = match.index;
    const end = start + match[0].length;
    return boundary(text.slice(0, start).match(/.$/su)?.[0] ?? '') ||
      boundary(text.slice(end).match(/^./su)?.[0] ?? '') ? [] : [{ start, end }];
  });
  // A directly verified span also works with unspaced PDF text (CJK).
  const exact = text.slice(offset, offset + word.length).toLowerCase() === word.toLowerCase();
  const unspaced = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]+$/u.test(word);
  const hit = matches.find(range => range.start <= offset && offset < range.end) ??
    (exact && unspaced ? { start: offset, end: offset + word.length } :
      matches.length === 1 ? matches[0] : undefined);
  if (!hit) return undefined;
  return pdfSpanContext(text, hit.start, hit.end, locale);
}

/** Use the verified UTF-16 occurrence directly, retaining a wrap or a repeat. */
export function pdfSpanContext(text: string, from: number, to: number, locale: string) {
  if (from < 0 || to <= from || to > text.length) return undefined;
  text = normalizePdfKangxiRadicals(text);
  const hit = { start: from, end: to };
  const sentence = segmentSentences(text, locale).find(segment => segment.start <= hit.start && segment.end >= hit.end);
  if (!sentence) return undefined;
  const start = sentence.start + sentence.text.length - sentence.text.trimStart().length;
  return { text: sentence.text.trim(), range: { start: hit.start - start, end: hit.end - start } };
}

export type PdfQuickGlossLabel = { text: string; bounds: PdfViewRect };

export function pdfQuickGlossLayout(box: PdfViewRect, fit: PdfViewRect, textLength: number, glossOffset = PDF_OVERLAY_DEFAULTS.gloss) {
  const fontSize = box.height * fit.height * 0.56;
  const baseline = pdfGlossBaseline(box.y, box.height, glossOffset) * fit.height;
  if (baseline <= fontSize) return undefined;
  const inset = Math.min(fit.width / 2, fontSize * (textLength * 0.28 + 0.5));
  const center = Math.max(inset, Math.min(fit.width - inset, (box.x + box.width / 2) * fit.width));
  const width = Math.min(fit.width, 2 * Math.min(center, fit.width - center));
  return { fontSize, baseline: fit.y + baseline, left: fit.x + center - width / 2, width };
}

interface Size { width: number; height: number }
export interface PdfViewPoint { x: number; y: number }
export interface PdfViewRect extends Size, PdfViewPoint {}

/** PDFKit may include image attachments (U+FFFC) in its text selections.
 * A dictionary tap must identify an actual short word and a word-sized box,
 * not an attachment or a page-sized OCR/selection artifact. */
export function pdfWordHitIsValid(hit: { word: string; text: string; bounds: PdfViewRect } | null | undefined, point: PdfViewPoint): boolean {
  if (!hit || typeof hit.word !== 'string' || typeof hit.text !== 'string' || !hit.bounds) return false;
  const word = hit.word.trim();
  if (!word || word.length > 128 || /[\uFFFC\uFFFD\r\n]/u.test(word) || !/[\p{L}\p{N}]/u.test(normalizePdfKangxiRadicals(word))) return false;
  const { x, y, width, height } = hit.bounds;
  if (![x, y, width, height, point.x, point.y].every(Number.isFinite)) return false;
  if (width <= 0 || height <= 0 || width * height >= 0.15) return false;
  const epsilon = 0.002;
  return x >= -epsilon && y >= -epsilon && x + width <= 1 + epsilon && y + height <= 1 + epsilon
    && point.x >= x - epsilon && point.x <= x + width + epsilon
    && point.y >= y - epsilon && point.y <= y + height + epsilon;
}

/** A stuck native hit test must not strand the learner in immersive mode.
 * Ignore late answers and let the normal blank-page tap reveal the chrome. */
export async function resolvePdfWordTap<T extends { word: string; text: string; bounds: PdfViewRect }>(
  point: PdfViewPoint, lookup: () => Promise<T | null>, timeoutMs = 1200,
): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const hit = await Promise.race([
      Promise.resolve().then(lookup),
      new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); }),
    ]);
    return pdfWordHitIsValid(hit, point) ? hit : null;
  } catch { return null; }
  finally { if (timer !== undefined) clearTimeout(timer); }
}


/** Same centered aspect-fit as the native Image's contain mode. */
export function fittedPdfImage(frame: Size, image: Size): PdfViewRect | null {
  if (!(frame.width > 0 && frame.height > 0 && image.width > 0 && image.height > 0)) return null;
  const fit = Math.min(frame.width / image.width, frame.height / image.height);
  const width = image.width * fit;
  const height = image.height * fit;
  return { x: (frame.width - width) / 2, y: (frame.height - height) / 2, width, height };
}

/** Invert the reader's center-origin zoom followed by translation. */
export function normalizedPdfTap(point: PdfViewPoint, frame: Size, fit: PdfViewRect,
    scale: number, pan: PdfViewPoint): PdfViewPoint | null {
  if (!(scale > 0)) return null;
  const x = ((point.x - frame.width / 2 - pan.x) / scale + frame.width / 2 - fit.x) / fit.width;
  const y = ((point.y - frame.height / 2 - pan.y) / scale + frame.height / 2 - fit.y) / fit.height;
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
}

/** Place the PDF action menu at the selected text, not at a viewport edge. */
export function pdfSelectionMenuPosition(
    frame: Size, fit: PdfViewRect, scale: number, pan: PdfViewPoint,
    bounds: readonly PdfViewRect[], menu: Size, topInset: number, bottomInset: number,
): PdfViewPoint | null {
  if (!bounds.length || frame.width <= 0 || frame.height <= 0) return null;
  const inset = 8;
  const toX = (x: number) => frame.width / 2 + (fit.x + x * fit.width - frame.width / 2) * scale + pan.x;
  const toY = (y: number) => frame.height / 2 + (fit.y + y * fit.height - frame.height / 2) * scale + pan.y;
  const first = bounds.reduce((best, current) => current.y < best.y ? current : best);
  const last = bounds.reduce((best, current) => current.y + current.height > best.y + best.height ? current : best);
  const topLimit = topInset + inset;
  const bottomLimit = Math.max(topLimit, frame.height - bottomInset - menu.height - inset);
  const below = toY(last.y + last.height) + 20;
  const above = toY(first.y) - menu.height - inset;
  const useBelow = below <= bottomLimit;
  const anchor = useBelow ? last : first;
  return {
    x: Math.max(inset, Math.min(frame.width - menu.width - inset, toX(anchor.x + anchor.width / 2) - menu.width / 2)),
    y: Math.max(topLimit, Math.min(bottomLimit, useBelow ? below : above)),
  };
}
