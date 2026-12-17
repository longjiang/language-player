/**
 * Highlight-form derivation for TokenizedText (mobile): saved multi-token
 * phrase candidates + kana/alternate surfaces of the highlight terms'
 * dictionary entries. Extracted from components/TokenizedText.tsx
 * (file-size refactor).
 */

import { useMemo } from 'react';
import type { SavedWordMeta } from '@/contexts/SavedWordsContext';
import { createSavedFormIndex, kanaFormsForEntries, baseCode } from '@langplayer/utils';
import { getCachedEntries } from '@/lib/dictionary-cache';

export const getSavedFormIndex = createSavedFormIndex<SavedWordMeta>(
  (word) => word.date ?? (word.savedAt ? Date.parse(word.savedAt) : 0),
  (word) => word.head,
);

/**
 * Kana/alternate surfaces of the highlight terms' dictionary entries (e.g.
 * 然るべき → alternate しかるべき): the bridge between a kanji headword and
 * a kana surface in the context sentence. Populated once the term lookups
 * resolve into the shared cache (cacheVersion bump).
 */
export function useHighlightKanaForms(
  highlightTerms: string[] | undefined,
  l2Code: string,
  cacheVersion: number,
): string[] {
  return useMemo(() => {
    const base = baseCode(l2Code);
    const out: string[] = [];
    for (const term of highlightTerms ?? []) {
      for (const form of kanaFormsForEntries(getCachedEntries(base, term))) {
        if (!out.includes(form)) out.push(form);
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightTerms, l2Code, cacheVersion]);
}

/** highlightTerms + the kana/alternate forms of their entries. */
export function useEffectiveHighlightTerms(
  highlightTerms: string[] | undefined,
  highlightKanaForms: string[],
): string[] | undefined {
  return useMemo(() => {
    if (highlightKanaForms.length === 0) return highlightTerms;
    return [...new Set([...(highlightTerms ?? []), ...highlightKanaForms])];
  }, [highlightTerms, highlightKanaForms]);
}
