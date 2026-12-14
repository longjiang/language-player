import type { LemmatizedToken } from '@langplayer/shared';

// OCR and cached tokenizer output can attach a footnote and even the
// following full stop to a word. Preserve every character and offset.
const suffix = /([⁰¹²³⁴⁵⁶⁷⁸⁹]+\p{P}*)$/u;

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
