'use client';
import { useTranslationOwner } from '@/hooks/use-translation-owner';

import { useEffect, useState } from 'react';
import { useLanguage } from '@/providers/language-provider';
import { translateText } from '@/lib/translate';
import { log } from '@/lib/logger';

/**
 * Translate one grammar label (a category name) into the learner's L1.
 *
 * Category names are Chinese data with no English column, so the only source is
 * the LLM endpoint. Translations are cached per (l1, text) for the life of the
 * page and requested only for labels actually rendered, so opening the category
 * tree costs a handful of calls rather than one per point.
 *
 * Returns '' while pending and on failure — the caller then renders the label
 * alone, which is the honest fallback rather than a stale or wrong translation.
 */
const cache = new Map<string, string>();

export function useGrammarTranslation(text: string): string {
  const { l1, l2 } = useLanguage();
  const ownerId=useTranslationOwner();
  const key = JSON.stringify([ownerId,l1.code,text]);
  const [resultKey,setResultKey]=useState(key);
  const [value, setValue] = useState(() => ownerId?cache.get(key)??'':'');

  useEffect(() => {
    setResultKey(key);
    if (!ownerId || !text) {setValue('');return;}
    setValue('');
    const cached = cache.get(key);
    if (cached !== undefined) {
      setValue(cached);
      return;
    }

    let cancelled = false;
    translateText(text, l1.code, l2.code,ownerId)
      .then((out) => {
        if (!cancelled && out) {cache.set(key,out);setValue(out);}
      })
      .catch(() => {
        log('[LP Web] grammar label translation failed for %s', text);
      });

    return () => {
      cancelled = true;
    };
  }, [key, text, l1.code, l2.code,ownerId]);

  return ownerId&&resultKey===key?value:'';
}
