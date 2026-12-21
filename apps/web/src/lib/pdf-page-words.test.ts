import { describe, expect, it } from 'vitest';
import { buildPdfPageWordMap, fittedPdfPageRect, pdfSavedWordBounds, pdfSelectionEnd, pdfWordAt, pdfWordRange, type PdfTextRun } from './pdf-page-words';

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

  it('keeps the position of the second matching word for the Context preview', () => {
    const map = buildPdfPageWordMap([run('Una la otra la.', 0.1, 0.2)], 'es');
    expect(pdfWordAt(map, 0.233, 0.215, 'es')).toMatchObject({
      text: 'la', sentence: 'Una la otra la.', focus: { start: 12, end: 14 },
    });
  });

  it('fits the page inside a translated, scaled image box without counting letterbox margins', () => {
    expect(fittedPdfPageRect({ x: -100, y: -50, width: 1000, height: 800 }, 300, 400))
      .toEqual({ x: 100, y: -50, width: 600, height: 800 });
  });
});

describe('PDF Page View selection', () => {
  const map = buildPdfPageWordMap([
    run('Habló bien,', 0.1, 0.2, true),
    run('con Francia.', 0.1, 0.24),
  ], 'es');

  it('selects whole words in reading order across a line break, in either direction', () => {
    const first = map.words[1]!;
    const last = map.words[3]!;
    const range = pdfWordRange(map, first, last, 'es');
    expect(range).toMatchObject({
      text: 'bien, con Francia', offset: 6, sentence: 'Habló bien, con Francia.',
      bounds: [map.words[1]!.bounds, map.words[2]!.bounds, map.words[3]!.bounds],
    });
    expect(pdfWordRange(map, last, first, 'es')).toEqual(range);
    expect(pdfWordRange(map, first, first, 'es')).toBeUndefined();
  });

  it('snaps near a word, but does not jump from blank space or image-only pages', () => {
    expect(pdfSelectionEnd(map, 0.132, 0.252)?.text).toBe('con');
    expect(pdfSelectionEnd(map, 0.85, 0.252)).toBeUndefined();
    expect(pdfSelectionEnd({ text: '', words: [] }, 0.1, 0.2)).toBeUndefined();
  });
});

describe('saved PDF marks', () => {
  it('marks whole forms and a phrase spanning lines, without substring false matches', () => {
    const map = buildPdfPageWordMap([
      run('Inglaterra bien', 0.1, 0.2, true),
      run('con ESPAÑA la', 0.1, 0.24),
    ], 'es');
    const marked = pdfSavedWordBounds(map, new Set(['la', 'bien con', 'España', 'terra']));
    expect(marked).toEqual(map.words.slice(1).map(word => word.bounds));
  });

  it('does not mark a phrase containing different words or remove accents', () => {
    const map = buildPdfPageWordMap([run('bien sin más', 0.1, 0.2)], 'es');
    expect(pdfSavedWordBounds(map, new Set(['bien con', 'mas']))).toEqual([]);
    expect(pdfSavedWordBounds({ text: '', words: [] }, new Set(['bien']))).toEqual([]);
  });
});
