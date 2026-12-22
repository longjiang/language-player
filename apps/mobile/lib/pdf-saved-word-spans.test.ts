import { describe, expect, it } from 'vitest';
import { pdfSavedPhraseAt, pdfSavedFormsWithCanonicalHeads, pdfSavedWordSpans, pdfVisibleHeadwordCandidates } from './pdf-saved-word-spans';

const selections = (text: string, words: string[]) =>
  pdfSavedWordSpans(text, new Set(words)).map(({ start, end }) => text.slice(start, end));

describe('PDF saved-word spans', () => {
  it('matches whole forms with original case and accent-sensitive UTF-16 offsets', () => {
    expect(selections('😀 La Inglaterra LA la LÁ sí si', ['la', 'sí'])).toEqual(['La', 'LA', 'la', 'sí']);
  });

  it('supports verified wrapped phrases without crossing punctuation', () => {
    expect(selections('bien\ncon Francia. Bien, con España. bien con.', ['bien', 'bien con']))
      .toEqual(['bien\ncon', 'Bien', 'bien con']);
  });

  it('finds repeated saved words inside a Chinese run with exact UTF-16 offsets', () => {
    const source = '📖其中有些格子有数据，有些则是空白。';
    const saved = new Set(['其中', '有些', '数据', '空白']);
    const spans = pdfSavedWordSpans(source, saved, 'han');
    expect(spans.map(span => source.slice(span.start, span.end)))
      .toEqual(['其中', '有些', '数据', '有些', '空白']);
    expect(spans[0]?.start).toBe(2);
    expect(pdfSavedWordSpans(source, saved)).toEqual([]);
  });

  it('prefers the longer saved form without joining across punctuation', () => {
    const source = '𠀀数据结构。空，白，清空白页。Inglaterra';
    const spans = pdfSavedWordSpans(source, new Set(['𠀀', '数据', '数据结构', '空白', 'la']), 'han');
    expect(spans.map(span => source.slice(span.start, span.end)))
      .toEqual(['𠀀', '数据结构', '空白']);
  });

  it('locates a saved Japanese form inside unspaced Japanese text', () => {
    const source = 'これは読み方です。';
    const spans = pdfSavedWordSpans(source, new Set(['読み方']), 'japanese');
    expect(spans.map(span => source.slice(span.start, span.end))).toEqual(['読み方']);
  });

  it('does not fabricate matches for empty page text or fall back to lemmas', () => {
    expect(selections('', ['aprobar'])).toEqual([]);
    expect(selections('Aprobó la ley.', ['aprobar'])).toEqual([]);
  });
});

it('opens the saved phrase from either line, not the whitespace between lines', () => {
  const phrase = { phrase: 'por lo tanto', text: 'por lo\ntanto', offset: 0, end: 12, bounds: [
    { x: 0.52, y: 0.10, width: 0.27, height: 0.05 },
    { x: 0.10, y: 0.20, width: 0.20, height: 0.05 },
  ] };
  expect(pdfSavedPhraseAt([phrase], { x: 0.6, y: 0.12 })).toBe(phrase);
  expect(pdfSavedPhraseAt([phrase], { x: 0.2, y: 0.22 })).toBe(phrase);
  expect(pdfSavedPhraseAt([phrase], { x: 0.3, y: 0.18 })).toBeUndefined();
});

it('marks the pinned canonical head when the saved occurrence is inflected', () => {
  const saved = { id: 'w123', form: 'alcanzó' };
  const unrelated = { id: 'w456', form: 'cargos' };
  const { savedFormSet, savedRecordByForm } = pdfSavedFormsWithCanonicalHeads(
    new Map([[saved.form, saved], [unrelated.form, unrelated]]),
    [saved, unrelated], record => record.id === saved.id ? 'alcanzar' : undefined,
  );
  const page = 'oportunidad para alcanzar, de manera pacífica';
  expect(pdfSavedWordSpans(page, savedFormSet).map(span => page.slice(span.start, span.end))).toEqual(['alcanzar']);
  expect(savedRecordByForm.get('alcanzar')).toBe(saved);
  expect(savedFormSet.has('cargo')).toBe(false);
});

it('prefetches unique visible canonical candidates without needing to tap the word', () => {
  const source = 'oportunidad para alcanzar, de manera pacífica. Alcanzar. 27';
  expect(pdfVisibleHeadwordCandidates(source, new Set(['para', 'de', 'alcanzó']))).toEqual([
    'oportunidad', 'alcanzar', 'manera', 'pacífica',
  ]);
});
