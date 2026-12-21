/** Repair PDF font mappings without changing UTF-16 indexes or unrelated text. */
export function normalizePdfKangxiRadicals(text: string): string {
  return text.replace(/[\u2f00-\u2fd5]/gu, glyph => glyph.normalize('NFKC'));
}
