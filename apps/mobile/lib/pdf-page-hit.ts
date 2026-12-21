import { segmentSentences } from '@langplayer/utils';

export interface PdfTextRange { start: number; end: number }

/** The native offset may point inside the word, but not into some other word.
 * Only repair a mismatched offset if there is exactly one whole-word match. */
export function pdfWordContext(text: string, word: string, offset: number, locale: string) {
  if (!text || !word || !Number.isInteger(offset) || offset < 0) return undefined;
  const segments = segmentSentences(text, locale);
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
  const sentence = segments.find(segment => segment.start <= hit.start && segment.end >= hit.end);
  if (!sentence) return undefined;
  const start = sentence.start + sentence.text.length - sentence.text.trimStart().length;
  return { text: sentence.text.trim(), range: { start: hit.start - start, end: hit.end - start } };
}

interface Size { width: number; height: number }
export interface PdfViewPoint { x: number; y: number }
export interface PdfViewRect extends Size, PdfViewPoint {}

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
