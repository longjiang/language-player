import type { LemmatizedToken } from '@langplayer/shared';

// OCR and cached tokenizer output can attach a footnote and even the
// following full stop to a word. Preserve every character and offset.
const suffix = /([⁰¹²³⁴⁵⁶⁷⁸⁹]+\p{P}*)$/u;
const superscriptRun = /[⁰¹²³⁴⁵⁶⁷⁸⁹]+/gu;

export type FootnoteTextRun = {
  text: string;
  footnote: boolean;
};

/**
 * Split plain text (for example a saved translation) at contiguous
 * superscript footnote runs, preserving every character. Renderers use this
 * to give the marker digits one explicit font instead of letting the platform
 * choose a different fallback font for each Unicode superscript block.
 */
export function splitFootnoteText(text: string): FootnoteTextRun[] {
  const runs: FootnoteTextRun[] = [];
  let cursor = 0;
  for (const match of text.matchAll(superscriptRun)) {
    const index = match.index ?? 0;
    if (index > cursor) runs.push({ text: text.slice(cursor, index), footnote: false });
    runs.push({ text: match[0], footnote: true });
    cursor = index + match[0].length;
  }
  if (cursor < text.length) runs.push({ text: text.slice(cursor), footnote: false });
  return runs;
}

/**
 * The lookup form of a displayed token: drop an attached superscript
 * footnote reference (and any punctuation it swallowed), so lemmatizers and
 * dictionary lookups see the word the marker was attached to. Returns the
 * input unchanged when there is no reference or no word remains.
 */
export function stripFootnoteSuffix(text: string): string {
  const match = suffix.exec(text);
  if (!match) return text;
  const word = text.slice(0, match.index);
  return word && /\p{L}\p{M}*$/u.test(word) ? word : text;
}

export function splitFootnotes(tokens: LemmatizedToken[]): LemmatizedToken[] {
  if (!tokens.some(t => t.lemmas.length && suffix.test(t.text))) return tokens;
  return tokens.flatMap(token => {
    const match = token.lemmas.length && suffix.exec(token.text);
    if (!match) return [token];
    const text = token.text.slice(0, match.index);
    if (!text) return [{ text: token.text, lemmas: [] }];
    if (!/\p{L}\p{M}*$/u.test(text)) return [token];
    const lemmas = token.lemmas.map(item => ({
      ...item, lemma: item.lemma.replace(suffix, '') || text,
    }));
    return [{ ...token, text, lemmas }, { text: match[0], lemmas: [] }];
  });
}
