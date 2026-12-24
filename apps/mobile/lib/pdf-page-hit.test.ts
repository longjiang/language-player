import { describe, expect, it, vi } from 'vitest';
import { fittedPdfImage, normalizedPdfTap, pdfQuickGlossLayout, pdfSelectionMenuPosition, pdfWordContext, pdfWordHitIsValid, resolvePdfWordTap } from './pdf-page-hit';

describe('native PDF page hit coordinates', () => {
  const frame = { width: 800, height: 1000 };
  const fit = fittedPdfImage(frame, { width: 400, height: 800 })!;
  const pan = { x: 60, y: -40 };

  it('ignores a tap in the letterbox and hits the center at fit scale', () => {
    expect(fit).toEqual({ x: 150, y: 0, width: 500, height: 1000 });
    expect(normalizedPdfTap({ x: 149, y: 500 }, frame, fit, 1, { x: 0, y: 0 })).toBeNull();
    expect(normalizedPdfTap({ x: 400, y: 500 }, frame, fit, 1, { x: 0, y: 0 })).toEqual({ x: 0.5, y: 0.5 });
  });

  it('keeps the same image position when zoomed and panned', () => {
    expect(normalizedPdfTap({ x: 210, y: 650 }, frame, fit, 2, pan)).toEqual({ x: 0.25, y: 0.595 });
  });

  it('fits landscape pages and ignores a layout not measured yet', () => {
    expect(fittedPdfImage(frame, { width: 800, height: 400 })).toEqual({ x: 0, y: 300, width: 800, height: 400 });
    expect(fittedPdfImage(frame, { width: 0, height: 0 })).toBeNull();
  });
});

describe('native PDF context follows the selected occurrence', () => {
  it('normalizes Kangxi radicals without moving either source range', () => {
    const text = '这位骑⼠去了意⼤利。';
    for (const [raw, word] of [['骑⼠', '骑士'], ['意⼤利', '意大利']] as const) {
      const start = text.indexOf(raw);
      const context = pdfWordContext(text, raw, start, 'zh');
      expect(context).toEqual({
        text: '这位骑士去了意大利。', range: { start, end: start + raw.length },
      });
      expect(context?.text.slice(context.range.start, context.range.end)).toBe(word);
    }
  });

  it('picks the next sentence for La after Inglaterra, not the earlier la or the substring', () => {
    const text = 'Luchó contra la Inglaterra. La corona española ordenó la construcción.';
    expect(pdfWordContext(text, 'La', text.indexOf('La corona'), 'es')).toEqual({
      text: 'La corona española ordenó la construcción.', range: { start: 0, end: 2 },
    });
    expect(pdfWordContext(text, 'La', text.indexOf('Inglaterra') + 4, 'es')).toBeUndefined();
  });

  it('keeps the position of a one-letter word without matching letters in other words', () => {
    const text = 'A Carlos le gustaba España, a veces.';
    const second = text.indexOf('a veces');
    expect(pdfWordContext(text, 'A', 0, 'es')?.range).toEqual({ start: 0, end: 1 });
    expect(pdfWordContext(text, 'a', second, 'es')?.range).toEqual({ start: second, end: second + 1 });
  });

  it('recovers a unique whole word from an offset reported on the prior sentence', () => {
    const text = 'Inglaterra. La corona ordenó.';
    expect(pdfWordContext(text, 'La', text.indexOf('.'), 'es')).toEqual({
      text: 'La corona ordenó.', range: { start: 0, end: 2 },
    });
  });
});

describe('PDF selection menu position', () => {
  const frame = { width: 400, height: 600 };
  const fit = { x: 0, y: 0, width: 400, height: 600 };
  const menu = { width: 200, height: 48 };
  const pan = { x: 0, y: 0 };
  it('places actions next to the selection, clear of the endpoint handles', () => {
    expect(pdfSelectionMenuPosition(frame, fit, 1, pan,
      [{ x: 0.25, y: 0.1, width: 0.2, height: 0.025 }], menu, 20, 40)).toEqual({ x: 40, y: 95 });
  });
  it('flips above a range near the bottom and clamps to reader insets', () => {
    expect(pdfSelectionMenuPosition(frame, fit, 1, pan,
      [{ x: 0.85, y: 0.9, width: 0.1, height: 0.025 }], menu, 20, 40)).toEqual({ x: 192, y: 484 });
    expect(pdfSelectionMenuPosition(frame, fit, 2, { x: -180, y: -450 },
      [{ x: 0.1, y: 0.2, width: 0.07, height: 0.025 }], menu, 20, 40)).toEqual({ x: 8, y: 28 });
  });
});

describe('iPad PDF Quick Gloss layout', () => {
  const fit = { x: 20, y: 30, width: 400, height: 800 };
  const box = { x: 0.2, y: 0.4, width: 0.1, height: 0.025 };
  it('uses the word box for font size and baseline and stays centered above it', () => {
    const label = pdfQuickGlossLayout(box, fit, 8)!;
    expect(label.fontSize).toBeCloseTo(11.2);
    expect(label.baseline).toBeCloseTo(350);
    expect(label.left + label.width / 2).toBeCloseTo(120);
    const moved = pdfQuickGlossLayout(box, fit, 8, -18)!;
    const tall = pdfQuickGlossLayout({ ...box, height: box.height * 2 }, fit, 8, -18)!;
    expect(tall.fontSize).toBeCloseTo(label.fontSize * 2);
    expect(moved.baseline).toBeCloseTo(346.4);
    expect(tall.baseline - 350).toBeCloseTo((moved.baseline - 350) * 2);
  });
  it('skips the top edge and keeps the label within the side of the page', () => {
    expect(pdfQuickGlossLayout({ ...box, y: 0 }, fit, 8)).toBeUndefined();
    const left = pdfQuickGlossLayout({ ...box, x: 0 }, fit, 28)!;
    expect(left.left).toBeGreaterThanOrEqual(fit.x);
    expect(left.left + left.width).toBeLessThanOrEqual(fit.x + fit.width);
  });
});

describe('PDF dictionary taps reject image placeholders and invalid geometry', () => {
  const point = { x: 0.5, y: 0.5 };
  const valid = { word: '骑⼠', text: '骑⼠来了。', offset: 0, bounds: { x: 0.48, y: 0.48, width: 0.06, height: 0.03 } };
  it('retains verified Chinese, Japanese and Latin words', () => {
    for (const word of ['骑⼠', '図書館', 'biblioteca', 'école']) {
      expect(pdfWordHitIsValid({ ...valid, word }, point)).toBe(true);
    }
  });
  it('rejects image replacement characters, page-sized boxes and whitespace', () => {
    for (const word of ['\uFFFC', 'foo\uFFFC', '', '—', '\uFFFD', 'word\nword']) {
      expect(pdfWordHitIsValid({ ...valid, word }, point)).toBe(false);
    }
    expect(pdfWordHitIsValid({ ...valid, bounds: { x: 0, y: 0, width: 1, height: 1 } }, point)).toBe(false);
    expect(pdfWordHitIsValid({ ...valid, bounds: { x: 0.08, y: 0.07, width: 0.59, height: 0.37 } }, point)).toBe(false);
    expect(pdfWordHitIsValid(valid, { x: 0.1, y: 0.1 })).toBe(false);
  });
  it('routes native misses/errors and a hanging hit test to the blank-page action', async () => {
    expect(await resolvePdfWordTap(point, async () => valid)).toEqual(valid);
    expect(await resolvePdfWordTap(point, async () => ({ ...valid, word: '\uFFFC' }))).toBeNull();
    expect(await resolvePdfWordTap(point, async () => { throw new Error('PDFKit failed'); })).toBeNull();
    vi.useFakeTimers();
    try {
      const result = resolvePdfWordTap(point, () => new Promise(() => {}), 100);
      await vi.advanceTimersByTimeAsync(100);
      expect(await result).toBeNull();
    } finally { vi.useRealTimers(); }
  });
});
