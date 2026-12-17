'use client';

/**
 * Highlight-form derivation for TokenizedText (web): saved multi-token
 * phrase candidates + kana/alternate surfaces of the highlight terms'
 * dictionary entries. Extracted from components/tokenized-text.tsx
 * (file-size refactor).
 */

import { useMemo } from 'react';
import type { SavedLexicalItemRecord } from '@langplayer/shared';
import { createSavedFormIndex, kanaFormsForEntries } from '@langplayer/utils';
import { baseCode } from '@/lib/language-data';
import { getCachedEntries } from '@/lib/dictionary-cache';

export const getSavedFormIndex = createSavedFormIndex<SavedLexicalItemRecord>(
  (word) => word.date ?? 0,
);

/**
 * Kana/alternate surfaces of the highlight terms' dictionary entries (e.g.
 * 然るべき → しかるべき): the bridge between a kanji headword and a kana
 * surface in the context sentence. Recomputes when the enqueued term
 * lookups resolve (cacheVersion).
 */
export function useHighlightKanaForms(
  highlightForm: string | undefined,
  highlightForms: string[] | undefined,
  l2Code: string,
  cacheVersion: number,
): string[] {
  return useMemo(() => {
    const base = baseCode(l2Code);
    const terms = [
      ...(highlightForm ? [highlightForm] : []),
      ...(highlightForms ?? []),
    ];
    const out: string[] = [];
    for (const term of terms) {
      for (const form of kanaFormsForEntries(getCachedEntries(base, term))) {
        if (!out.includes(form)) out.push(form);
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightForm, highlightForms, l2Code, cacheVersion]);
}
