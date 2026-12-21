import { describe, expect, it } from 'vitest';
import { pdfSavedWordSpans } from './pdf-saved-word-spans';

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
