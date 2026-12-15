import { expect, it } from 'vitest';
import { splitFootnoteText, splitFootnotes, stripFootnoteSuffix } from './split-footnotes';
import { mergePhraseTokens } from './merge-phrase-tokens';

const word = (text: string, lemma = text) => ({ text, lemmas: [{ lemma }] });

it('leaves the OCR footnote and punctuation visible outside the lookup', () => {
  expect(splitFootnotes([word('traviesos¹⁸.')])).toEqual([
    word('traviesos'), { text: '¹⁸.', lemmas: [] },
  ]);
  expect(splitFootnotes([word('oían¹²', 'oír'), word('¹')])).toEqual([
    word('oían', 'oír'), { text: '¹²', lemmas: [] }, { text: '¹', lemmas: [] },
  ]);
  const plain = [word('B1'), word('año2026')];
  expect(splitFootnotes(plain)).toBe(plain);
});

it('keeps the analysis after a saved phrase at the displayed index', () => {
  const gap = { text: ' ', lemmas: [] };
  const tokens = [word('se'), gap, word('parecía', 'parecer'), gap, word('a'), gap, word('él')];
  const display = mergePhraseTokens('se parecía a él', tokens, ['se parecía a']);
  expect(display[2]).toEqual(word('él'));
});

it('gives the lookup the word without the attached reference', () => {
  expect(stripFootnoteSuffix('raptaban¹²')).toBe('raptaban');
  expect(stripFootnoteSuffix('traviesos¹⁸.')).toBe('traviesos');
  expect(stripFootnoteSuffix('B1')).toBe('B1');
  expect(stripFootnoteSuffix('¹²')).toBe('¹²');
});

it('splits superscript footnote runs out of plain text', () => {
  expect(splitFootnoteText('人²⁷。')).toEqual([
    { text: '人', footnote: false },
    { text: '²⁷', footnote: true },
    { text: '。', footnote: false },
  ]);
  expect(splitFootnoteText('raptaban¹² y violaban¹³')).toEqual([
    { text: 'raptaban', footnote: false },
    { text: '¹²', footnote: true },
    { text: ' y violaban', footnote: false },
    { text: '¹³', footnote: true },
  ]);
  expect(splitFootnoteText('plain')).toEqual([{ text: 'plain', footnote: false }]);
  expect(splitFootnoteText('¹²')).toEqual([{ text: '¹²', footnote: true }]);
  expect(splitFootnoteText('')).toEqual([]);
});
