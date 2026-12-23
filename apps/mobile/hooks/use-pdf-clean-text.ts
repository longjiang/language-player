import { useCallback, useEffect, useRef, useState } from 'react';
import { classifyTextRecognitionError, type TextRecognitionFailure } from '@langplayer/shared';
import { isRecognitionOffline } from '@/lib/reader-recognition-state';
import { matchingPdfCleanText, parsePdfCleanText, UnrenderablePdfTextError, type PdfCleanTextPage } from '@/lib/pdf-clean-text-state';
import { log, logerr } from '@/lib/logger';

type SourcePage = { document: string; page: number };
type CleanTextError = SourcePage & { kind: TextRecognitionFailure; freshRetry?: boolean };

/** One last successful OCR result survives Page View browsing, while pending
 * and failed requests are separate. All exposed state belongs to the current
 * document and page. The caller owns the actual source-page selection. */
export function usePdfCleanText(
  document: string,
  page: number,
  recognize: (page: number, fresh: boolean) => Promise<string>,
) {
  const [result, setResult] = useState<(PdfCleanTextPage & { revision: number }) | null>(null);
  const [pending, setPending] = useState<SourcePage | null>(null);
  const [failure, setFailure] = useState<CleanTextError | null>(null);
  const generation = useRef(0);
  const pendingRef = useRef<SourcePage | null>(null);
  const samePage = (source: SourcePage | null) => source?.document === document && source.page === page;

  const cancelPending = useCallback(() => {
    generation.current += 1;
    pendingRef.current = null;
    setPending(null);
  }, []);

  useEffect(() => () => {
    generation.current += 1;
    pendingRef.current = null;
  }, [document]);

  const load = useCallback(async (target: number, fresh = false) => {
    if (!fresh && pendingRef.current?.document === document && pendingRef.current.page === target) return;
    const request = ++generation.current;
    const source = { document, page: target };
    pendingRef.current = source;
    setPending(source);
    setFailure(null);
    try {
      const markdown = await recognize(target, fresh);
      if (request !== generation.current) return;
      setResult({ ...parsePdfCleanText(document, target, markdown), revision: request });
    } catch (error) {
      if (request !== generation.current) return;
      const kind = classifyTextRecognitionError(error, isRecognitionOffline());
      const detail = (error as Error)?.message ?? String(error);
      if (kind === 'offline') log(`[pdf] page ${target} conversion offline: ${detail}`);
      else logerr(`[pdf] page ${target} conversion failed: ${detail}`);
      // A non-renderable cache hit would otherwise repeat the broken input on
      // every retry. Request fresh OCR only when the user explicitly retries.
      setFailure({ ...source, kind, freshRetry: fresh || error instanceof UnrenderablePdfTextError });
    } finally {
      if (request === generation.current) {
        pendingRef.current = null;
        setPending(null);
      }
    }
  }, [document, recognize]);

  const setOfflineFailure = useCallback((target: number) => {
    setFailure({ document, page: target, kind: 'offline' });
  }, [document]);

  return {
    text: matchingPdfCleanText(result, document, page),
    converting: samePage(pending),
    failure: samePage(failure) ? failure : null,
    load,
    cancelPending,
    setOfflineFailure,
  };
}
