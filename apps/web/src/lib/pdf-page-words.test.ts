import { describe, expect, it } from 'vitest';
import { buildPdfPageWordMap, fittedPdfPageRect, pdfWordAt, type PdfTextRun } from './pdf-page-words';

const run = (text: string, x: number, y: number, endOfLine = false): PdfTextRun => ({
  text, endOfLine, measure: value => value.length,
  bounds: { x, y, width: text.length * 0.01, height: 0.03 },
});

describe('PDF word hit testing', () => {
  it('returns the exact accented word and its sentence across lines', () => {
    const map = buildPdfPageWordMap([
      run('Primero. La élite,', 0.1, 0.2, true),
      run('atenta a sus privilegios, se reunió.', 0.1, 0.25),
    ], 'es');
    expect(pdfWordAt(map, 0.12, 0.26, 'es')).toMatchObject({
      text: 'atenta', sentence: 'La élite, atenta a sus privilegios, se reunió.',
    });
    expect(pdfWordAt(map, 0.8, 0.26, 'es')).toBeUndefined();
  });

  it('rejoins adjacent fragments without making a space tappable', () => {
    const map = buildPdfPageWordMap([run('compa', 0.1, 0.2), run('ñía civil', 0.15, 0.2)], 'es');
    expect(pdfWordAt(map, 0.16, 0.21, 'es')?.text).toBe('compañía');
    expect(pdfWordAt(map, 0.185, 0.21, 'es')).toBeUndefined();
  });

  it('does not make scans or unsupported orientations tappable', () => {
    expect(buildPdfPageWordMap([], 'es').words).toEqual([]);
    const unsupported = { ...run('vertical', 0.1, 0.2), bounds: null };
    expect(buildPdfPageWordMap([unsupported], 'es').words).toEqual([]);
  });

  it('fits the page inside a translated, scaled image box without counting letterbox margins', () => {
    expect(fittedPdfPageRect({ x: -100, y: -50, width: 1000, height: 800 }, 300, 400))
      .toEqual({ x: 100, y: -50, width: 600, height: 800 });
  });
});
