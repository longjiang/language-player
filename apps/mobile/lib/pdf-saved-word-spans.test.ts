import { describe, expect, it } from 'vitest';
import { pdfSavedPhraseAt, pdfSavedWordSpans } from './pdf-saved-word-spans';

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
