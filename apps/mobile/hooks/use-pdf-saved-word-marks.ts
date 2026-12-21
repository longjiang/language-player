import { useEffect, useMemo, useState } from 'react';
import { getSavedFormIndex } from '@/hooks/use-highlight-forms';
import { useSavedWords } from '@/hooks/use-saved-words';
import {
  canMarkPdfWords, getMarkablePdfPageText, getPdfPageTextSpanBounds, type PdfEmbeddedWord,
} from '@/lib/pdf-reader';
import { pdfSavedWordSpans } from '@/lib/pdf-saved-word-spans';

/** Layout stays local; hold at most the active page's text and geometry. */
export function usePdfSavedWordMarks(uri: string, page: number | null, language: string) {
  const { savedWords } = useSavedWords();
  const { savedFormSet } = getSavedFormIndex(savedWords[language]);
  const key = canMarkPdfWords() && page !== null && savedFormSet.size > 0
    ? JSON.stringify([uri, page, language]) : null;
  const [embedded, setEmbedded] = useState<{ key: string; text: string }>();
  useEffect(() => {
    if (!key || page === null) { setEmbedded(undefined); return; }
    let stale = false;
    void getMarkablePdfPageText(uri, page).then((text) => {
      if (!stale) setEmbedded({ key, text: text ?? '' });
    }).catch(() => { if (!stale) setEmbedded({ key, text: '' }); });
    return () => { stale = true; };
  }, [key, page, uri]);
  const text = key && embedded?.key === key ? embedded.text : '';
  const spans = useMemo(() => pdfSavedWordSpans(text, savedFormSet), [text, savedFormSet]);
  const [result, setResult] = useState<{
    key: string;
    spans: typeof spans;
    boxes: PdfEmbeddedWord['bounds'][];
  }>();
  useEffect(() => {
    if (!key || page === null || !spans.length) { setResult(undefined); return; }
    let stale = false;
    void getPdfPageTextSpanBounds(uri, page, spans).then((boxes) => {
      if (!stale) setResult({ key, spans, boxes });
    }).catch(() => { if (!stale) setResult(undefined); });
    return () => { stale = true; };
  }, [key, page, spans, uri]);
  return result?.key === key && result.spans === spans ? result.boxes : undefined;
}
