import { describe, expect, it } from 'vitest';
import { pdfSavedGlossTargets, pdfSavedMatches, pdfSavedPhraseForWord, buildPdfPageWordMap, fittedPdfPageRect, pdfSavedWordBounds, pdfSelectionEnd, pdfWordAt, pdfWordRange, type PdfTextRun } from './pdf-page-words';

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

  it('folds visually identical PDF Kangxi radicals before segmenting Chinese hits', () => {
    const map = buildPdfPageWordMap([
      run('笑的骑', 0.10, 0.20),
      run('⼠。意⼤利。', 0.13, 0.20),
    ], 'zh');
    expect(map.text).toBe('笑的骑士。意大利。');
    for (const x of [0.125, 0.135]) {
      expect(pdfWordAt(map, x, 0.21, 'zh')).toMatchObject({ text: '骑士', offset: 2, sentence: '笑的骑士。' });
    }
    expect(pdfWordAt(map, 0.165, 0.21, 'zh')).toMatchObject({ text: '意大利', offset: 5 });
  });

  it('rejoins adjacent fragments without making a space tappable', () => {
    const map = buildPdfPageWordMap([run('compa', 0.1, 0.2), run('ñía civil', 0.15, 0.2)], 'es');
    expect(pdfWordAt(map, 0.16, 0.21, 'es')?.text).toBe('compañía');
    expect(pdfWordAt(map, 0.185, 0.21, 'es')).toBeUndefined();
  });

  it('keeps Chinese words distinct within a run and across adjacent PDF fragments', () => {
    const map = buildPdfPageWordMap([
      run('我喜欢北', 0.1, 0.2), run('京烤鸭。', 0.14, 0.2),
    ], 'zh');
    expect(pdfWordAt(map, 0.145, 0.21, 'zh')).toMatchObject({
      text: '北京', sentence: '我喜欢北京烤鸭。', focus: { start: 3, end: 5 },
    });
    expect(pdfWordAt(map, 0.155, 0.21, 'zh')?.text).toBe('烤鸭');
    expect(pdfWordAt(map, 0.175, 0.21, 'zh')).toBeUndefined();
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

it('resolves both ends of a saved PDF phrase to its exact repeated occurrence', () => {
  const text = 'Por lo tanto, por lo tanto.';
  const words = [...text.matchAll(/\w+/g)].map(m => ({
    text: m[0], offset: m.index, bounds: { x: 0, y: 0, width: 1, height: 1 },
  }));
  const map = { text, words };
  const { phrases } = pdfSavedMatches(map, new Set(['por lo', 'por lo tanto']));
  for (const word of [words[3]!, words[5]!]) {
    const range = pdfSavedPhraseForWord(map, phrases, word, 'es');
    expect(range?.text).toBe('por lo tanto');
    expect(range?.offset).toBe(14);
    expect(range?.focus).toEqual({ start: 14, end: 26 });
  }
});

it('places one quick gloss per saved phrase, instead of duplicating its component words', () => {
  const text = 'por lo tanto, fondo';
  const words = [...text.matchAll(/\w+/g)].map((m, i) => ({
    text: m[0], offset: m.index, bounds: { x: i * 0.15, y: 0.3, width: 0.1, height: 0.03 },
  }));
  const map = { text, words };
  expect(pdfSavedGlossTargets(map, pdfSavedMatches(map, new Set(['por lo tanto', 'tanto', 'fondo'])))
    .map(label => label.text)).toEqual(['por lo tanto', 'fondo']);
});
