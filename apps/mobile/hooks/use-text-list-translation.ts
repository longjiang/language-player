import {useTranslationDemandActive} from '@/hooks/use-translation-demand-active';
import { useLayoutEffect } from 'react';
import { useTranslationAccess } from '@/hooks/use-translation-access';
import { useEffect, useState } from 'react';
import { translateTexts } from '@langplayer/utils';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log } from '@/lib/logger';

/**
 * Machine-translate a list of L2 strings into L1, in one request.
 *
 * Textbook prose is authored in L2 only — there is no `instructionsL1`, `transcriptL1` or
 * `partsL1` in the content model — so every L1 line under it is generated when it is read.
 * That is why a page costs nothing until a student opens it, and why nothing has to be
 * re-authored for 18 interface languages (SPEC-095 § Instructions).
 *
 * **One request for the whole list**, not one per string: `translateTexts` posts an array,
 * batches it through the Flask translator and caches per (l1, l2, text), so a second read is
 * instant and works offline once cached.
 *
 * Returns null while loading, on failure, and when translation is switched off, so the caller
 * renders the L2 text alone in those cases. An empty string in the result means "this line has
 * no translation" (the backend echoed it), rendered as nothing rather than as the L2 line twice.
 */
export function useTextListTranslation(
  lines: string[],
  l1Code: string,
  l2Code: string,
  enabled: boolean,
): string[] | null {
  const translationFocused=useTranslationDemandActive();
  const { ownerId, fetcher } = useTranslationAccess('reader');
  const [translated, setTranslated] = useState<string[] | null>(null);
  // The array identity changes on every render; its text is what the request depends on.
  const signature = lines.join('\n');

  useLayoutEffect(() => { setTranslated(null); }, [ownerId]);
  useEffect(() => {
    if (!translationFocused || !ownerId || !enabled || lines.length === 0 || l1Code === l2Code) {
      setTranslated(null);
      return;
    }

    setTranslated(null);
    let cancelled = false;
    const controller = new AbortController();

    translateTexts({
      texts: lines,
      l1: l1Code,
      l2: l2Code,
      apiBaseUrl: PYTHON_API_URL, ownerId, fetcher,
      signal: controller.signal,
    })
      .then((result) => {
        if (cancelled) return;
        if (!result) {
          setTranslated(null);
          return;
        }
        setTranslated(result.map((value, i) => (value && value !== lines[i] ? value : '')));
      })
      .catch((err) => {
        if (!cancelled) log('[LP Mobile] Textbook: text translation failed', err);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, l1Code, l2Code, enabled, ownerId, fetcher, translationFocused]);

  return ownerId ? translated : null;
}
