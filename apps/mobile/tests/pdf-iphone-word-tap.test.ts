import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { initialPdfSourcePage } from '../lib/pdf-saved-source';
import { fittedPdfImage, normalizedPdfTap, resolvePdfWordTap, pdfWordContext } from '../lib/pdf-page-hit';
import { canLookupPdfWord, canSelectPdfRange, lookupPdfWord } from '../modules/pdf-render/src';

const native = vi.hoisted(() => ({
  supportsTextRange: false,
  wordAtPoint: vi.fn(),
}));
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => native }));

describe('single-word PDF lookup after Review-source navigation on iPhone', () => {
  it('does not gate the native verified word hit on the tablet-only selection UI', () => {
    const source = readFileSync(new URL('../modules/pdf-render/ios/PdfRenderModule.swift', import.meta.url), 'utf8');
    const wordEntry = source.slice(source.indexOf('AsyncFunction("wordAtPoint")'), source.indexOf('Constant("supportsTextRange")'));
    expect(wordEntry).toContain('guard (0...1).contains(x), (0...1).contains(y) else { return nil }');
    expect(wordEntry).not.toContain('userInterfaceIdiom');
    expect(wordEntry).toContain('Self.embeddedWord(on: pdfPage');
    expect(source).toContain('Constant("supportsTextRange") { UIDevice.current.userInterfaceIdiom == .pad }');
  });

  it('keeps the exact word hit after phone zoom and pan, and keeps letterbox and scan taps blank', async () => {
    const frame = { width: 390, height: 844 };
    const fit = fittedPdfImage(frame, { width: 800, height: 1000 })!;
    const atRest = { x: 0.4, y: 0.2 };
    const toScreen = ({ x, y }: { x: number; y: number }, scale: number, pan: { x: number; y: number }) => ({
      x: frame.width / 2 + (fit.x + x * fit.width - frame.width / 2) * scale + pan.x,
      y: frame.height / 2 + (fit.y + y * fit.height - frame.height / 2) * scale + pan.y,
    });
    for (const [scale, pan] of [[1, { x: 0, y: 0 }], [2, { x: 50, y: 40 }]] as const) {
      const tap = normalizedPdfTap(toScreen(atRest, scale, pan), frame, fit, scale, pan)!;
      expect(tap.x).toBeCloseTo(atRest.x);
      expect(tap.y).toBeCloseTo(atRest.y);
      native.wordAtPoint.mockResolvedValueOnce(null);
      expect(await resolvePdfWordTap(tap, () => lookupPdfWord('file:///synthetic-scan.pdf', 31, tap))).toBeNull();
    }
    expect(normalizedPdfTap({ x: 10, y: 10 }, frame, fit, 1, { x: 0, y: 0 })).toBeNull();
  });

  it('uses the saved physical page instead of resume for the one-based lookup and returns the surrounding context', async () => {
    const page = initialPdfSourcePage(104, 12, 31);
    const point = { x: 0.4, y: 0.2 };
    const hit = { word: 'claro', text: 'El ejemplo es claro.', offset: 14, bounds: { x: 0.37, y: 0.18, width: 0.08, height: 0.04 } };
    native.wordAtPoint.mockResolvedValueOnce(hit);
    expect(canLookupPdfWord()).toBe(true);
    expect(canSelectPdfRange()).toBe(false);
    expect(await resolvePdfWordTap(point, () => lookupPdfWord('file:///synthetic.pdf', page, point))).toEqual(hit);
    expect(native.wordAtPoint).toHaveBeenCalledWith('file:///synthetic.pdf', 30, point.x, point.y);
    expect(pdfWordContext(hit.text, hit.word, hit.offset, 'es')?.text).toBe(hit.text);
  });
});
