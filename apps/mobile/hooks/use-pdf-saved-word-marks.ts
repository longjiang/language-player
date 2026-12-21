import { useEffect, useMemo, useState } from 'react';
import { getSavedFormIndex } from '@/hooks/use-highlight-forms';
import { useSavedWords } from '@/hooks/use-saved-words';
import {
  canMarkPdfWords, getMarkablePdfPageText, getPdfPageTextSpanBounds, type PdfEmbeddedWord,
} from '@/lib/pdf-reader';
import { pdfSavedWordSpans, type PdfSavedPhrase } from '@/lib/pdf-saved-word-spans';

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
    phrases: PdfSavedPhrase[];
  }>();
  useEffect(() => {
    if (!key || page === null || !spans.length) { setResult(undefined); return; }
    let stale = false;
    const singles: typeof spans = [];
    const phraseSpans: (typeof spans[number] & { phrase: string })[] = [];
    for (const span of spans) {
      const phrase = text.slice(span.start, span.end).replace(/\s+/gu, ' ');
      if (phrase.includes(' ')) phraseSpans.push({ ...span, phrase });
      else singles.push(span);
    }
    // A phrase may wrap across lines. Keep its boxes associated with this exact
    // occurrence rather than reconstructing associations from flat rectangles.
    const singleBoxes = singles.length ? getPdfPageTextSpanBounds(uri, page, singles).catch(() => []) : [];
    const phraseBoxes = phraseSpans.map(async ({ start, end, phrase }) => {
      const bounds = await getPdfPageTextSpanBounds(uri, page, [{ start, end }]).catch(() => []);
      return { phrase, text, offset: start, end, bounds };
    });
    void Promise.all([singleBoxes, Promise.all(phraseBoxes)]).then(([boxes, matches]) => {
      const phrases = matches.filter(match => match.bounds.length);
      if (!stale) setResult({ key, spans, phrases, boxes: [...boxes, ...phrases.flatMap(match => match.bounds)] });
    });
    return () => { stale = true; };
  }, [key, page, spans, text, uri]);
  return result?.key === key && result.spans === spans ? result : undefined;
}
