/**
 * Token-vs-saved-word matching for context highlighting (SPEC-066).
 *
 * A tokenizer may split an inflected surface form (e.g. 押し切られ →
 * 押し切ら + れ), so exact `token.text` comparison misses the saved word.
 * Matching against the token's lemmas (which resolve to the head form, e.g.
 * 押し切る) makes highlighting robust for inflected forms.
 */

export interface HighlightToken {
  text: string;
  lemmas: Array<{ lemma: string }>;
}

/** True when the token's surface or any lemma equals one of the terms. */
export function tokenMatchesAnyTerm(
  token: HighlightToken,
  terms: string[] | undefined,
): boolean {
  if (!terms || terms.length === 0) return false;
  return terms.some(
    (t) => t === token.text || token.lemmas.some((l) => l.lemma === t),
  );
}

/** True when the token's surface or any lemma is in the (lowercased) set. */
export function tokenMatchesAnyForm(
  token: HighlightToken,
  forms: ReadonlySet<string> | undefined,
): boolean {
  if (!forms || forms.size === 0) return false;
  const surface = token.text.toLowerCase();
  if (forms.has(surface) || forms.has(token.text)) return true;
  return token.lemmas.some((l) => {
    const lemma = l.lemma.toLowerCase();
    return forms.has(lemma) || forms.has(l.lemma);
  });
}

/** The subset of a DictionaryEntry that can supply kana/alternate surfaces. */
export interface KanaEntryForm {
  alternate?: string | null;
  phonetic_detail?: { kana?: string } | null;
}

/**
 * Kana/alternate surface forms of dictionary entries — the bridge between a
 * kanji headword and a kana surface in a context sentence (e.g. the entry
 * 然るべき carries alternate/phonetic_detail.kana しかるべき, which is what
 * actually appears in the sentence). Used by highlight matching: the forms
 * are appended to the matchable terms so しかる + べき can merge and match.
 */
export function kanaFormsForEntries(entries: KanaEntryForm[] | undefined): string[] {
  if (!entries) return [];
  const out: string[] = [];
  for (const e of entries) {
    if (typeof e.alternate === 'string' && e.alternate) out.push(e.alternate);
    if (typeof e.phonetic_detail?.kana === 'string' && e.phonetic_detail.kana) {
      out.push(e.phonetic_detail.kana);
    }
  }
  return [...new Set(out)];
}

/** Word boundaries cannot be inferred from spaces in these scripts. Preserve
 * the existing compound-token behavior for their review targets. */
export function usesUnsegmentedReviewScript(l2Code: string): boolean {
  return ['zh', 'lzh', 'yue', 'ja', 'th', 'lo', 'km', 'my'].includes(l2Code.split('-')[0] ?? '');
}

export function tokenMatchesReviewTarget(token: HighlightToken, terms: string[] | undefined, l2Code: string): boolean {
  const normalized = new Set((terms ?? []).filter(Boolean).map(term => term.normalize('NFC').toLowerCase()));
  if (tokenMatchesAnyForm({ text: token.text.normalize('NFC'), lemmas: token.lemmas.map(l => ({ lemma: l.lemma.normalize('NFC') })) }, normalized)) return true;
  return usesUnsegmentedReviewScript(l2Code) && [...normalized].some(term => token.text.normalize('NFC').toLowerCase().includes(term));
}

export interface ReviewTargetRange { start: number; end: number }
const wordChar = /[\p{L}\p{M}\p{N}_]/u;

/** Actual source occurrences of a surface (never a substring of an unrelated
 * word in space-delimited scripts). Offsets refer to original UTF-16 text. */
export function reviewTargetRanges(text: string, form: string, l2Code: string): ReviewTargetRange[] {
  form = form.trim();
  if (!form || form === '?') return [];
  const escaped = form.replace(/[.*+?^$\{\}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(escaped, 'giu');
  const ranges: ReviewTargetRange[] = [];
  for (const match of text.matchAll(pattern)) {
    const start = match.index!;
    const end = start + match[0].length;
    if (!usesUnsegmentedReviewScript(l2Code)) {
      const before = Array.from(text.slice(0, start)).pop() ?? '';
      const after = Array.from(text.slice(end))[0] ?? '';
      const first = Array.from(form)[0] ?? '';
      const last = Array.from(form).pop() ?? '';
      if ((wordChar.test(first) && wordChar.test(before)) || (wordChar.test(last) && wordChar.test(after))) continue;
    }
    ranges.push({ start, end });
  }
  return ranges;
}

/** Premarked input bypasses the server's general search-substring matcher.
 * Its markdown-aware translation prompt/cache receives only intended marks. */
export function markReviewTranslationText(text: string, form: string, l2Code: string): string | undefined {
  const plain = text.replace(/\*\*/g, '');
  const ranges = reviewTargetRanges(plain, form, l2Code);
  if (!ranges.length) return undefined;
  let cursor = 0;
  let marked = '';
  for (const range of ranges) {
    marked += plain.slice(cursor, range.start) + '**' + plain.slice(range.start, range.end) + '**';
    cursor = range.end;
  }
  return marked + plain.slice(cursor);
}
