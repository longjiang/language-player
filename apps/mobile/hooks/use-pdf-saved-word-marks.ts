import { useEffect, useMemo, useState, useRef, useSyncExternalStore } from 'react';
import { firstGloss, isSameEntryId, type PdfGlossMode } from '@langplayer/shared';
import { baseCode, getCacheVersion, subscribeToCache, getCachedEntryById, getCachedEntries, setCachedEntries, enqueueLookupWords, getL1CachedEntry, pdfAllowsSavedReading, pdfSavedReading, pdfUsesSavedReading, resolvePdfGlossMode } from '@langplayer/utils';
import { lookupOfflineManyByL2 } from '@/lib/dictionary-db';
import { PYTHON_API_URL } from '@/lib/api-url';
import { fetchL1Gloss, getL1Gloss } from '@/lib/l1-gloss';
import type { PdfQuickGlossLabel } from '@/lib/pdf-page-hit';
import { getSavedFormIndex } from '@/hooks/use-highlight-forms';
import { useSavedWords } from '@/hooks/use-saved-words';
import {
  canMarkPdfWords, getMarkablePdfPageText, getPdfPageTextSpanBounds, type PdfEmbeddedWord,
} from '@/lib/pdf-reader';
import { pdfSavedFormsWithCanonicalHeads, pdfSavedWordSpans, pdfVisibleHeadwordCandidates, type PdfSavedPhrase } from '@/lib/pdf-saved-word-spans';

const noCacheSubscription = () => () => {};

/** Layout stays local; hold at most the active page's text and geometry. */
export function usePdfSavedWordMarks(uri: string, page: number | null, language: string, glossLanguage?: string, online = false, mode?: PdfGlossMode) {
  const { savedWords } = useSavedWords();
  const base = baseCode(language);
  const records = savedWords[language];
  const indexed = getSavedFormIndex(records);
  const cacheVersion = useSyncExternalStore(page === null ? noCacheSubscription : subscribeToCache, getCacheVersion);
  const previousForms = useRef<typeof indexed | null>(null);
  const { savedFormSet, savedRecordByForm } = useMemo(() => {
    // A synced record can contain only the surface used when it was saved
    // (e.g. alcanzó). Text View can still recognize alcanzar by entry ID.
    // Include that same verified entry's head in Page View, not unrelated
    // fuzzy/lemma matches. The visible-page hydration below resolves cold IDs.
    const { savedFormSet, savedRecordByForm } = pdfSavedFormsWithCanonicalHeads(
      indexed.savedRecordByForm, records ?? [], record => {
        const entry = record.canonicalEntry
          && isSameEntryId(record.id, record.canonicalEntry.id, base)
          ? record.canonicalEntry
          : getCachedEntryById(base, record.id) ?? getCachedEntryById(language, record.id);
        return entry && isSameEntryId(record.id, entry.id, base) ? entry.head : undefined;
      },
    );
    // Keep geometry effects stable when unrelated dictionary entries arrive.
    const previous = previousForms.current;
    if (previous && previous.savedRecordByForm.size === savedRecordByForm.size
      && [...savedRecordByForm].every(([form, record]) => previous.savedRecordByForm.get(form) === record)) {
      return previous;
    }
    const next = { ...indexed, savedFormSet, savedRecordByForm };
    previousForms.current = next;
    return next;
    // Cache writes can recover an entry's canonical head.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indexed, records, language, base, cacheVersion]);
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
  useEffect(() => {
    // A synced Spanish save can contain only "alcanzó", with no canonical
    // entry payload. Page View must recognize its head "alcanzar" before the
    // first popup tap, as Text View already does via visible batch lookups.
    // Restrict to the visible page and to exact dictionary hydration; only
    // entries with the saved ID above can contribute to the underline map.
    if (!text || base !== 'es' || !records?.some(record =>
      !(record.canonicalEntry && isSameEntryId(record.id, record.canonicalEntry.id, base))
      && !getCachedEntryById(base, record.id)
      && !getCachedEntryById(language, record.id)
    )) return;
    const words = pdfVisibleHeadwordCandidates(text, indexed.savedFormSet)
      .filter(word => !getCachedEntries(base, word));
    if (!words.length) return;
    let stale = false;
    void (async () => {
      // Chunk the SQLite OR clause and never prefetch neighboring pages.
      for (let i = 0; i < words.length && !stale; i += 100) {
        const batch = words.slice(i, i + 100);
        try {
          const hits = await lookupOfflineManyByL2(base, batch);
          if (stale) return;
          for (const [word, entries] of hits) {
            if (entries.length && !getCachedEntries(base, word)) setCachedEntries(base, word, entries);
          }
        } catch { /* dictionary not downloaded: use existing online queue */ }
        if (online && !stale) {
          await enqueueLookupWords(batch.map(word => ({ text: word, l2Code: base })), PYTHON_API_URL)
            .catch(() => false);
        }
      }
    })();
    return () => { stale = true; };
  }, [text, base, language, records, indexed, online]);

  const readingMode = resolvePdfGlossMode(base, mode) === 'phonetic';
  const unspacedScript = base === 'ja' ? 'japanese' : pdfUsesSavedReading(base) ? 'han' : undefined;
  const spans = useMemo(() => pdfSavedWordSpans(text, savedFormSet, unspacedScript),
    [text, savedFormSet, unspacedScript]);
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
  const active = result?.key === key && result.spans === spans ? result : undefined;
  const [glossResult, setGlossResult] = useState<{
    marks: NonNullable<typeof active>; language: string; readingMode: boolean; labels: PdfQuickGlossLabel[];
  }>();
  useEffect(() => {
    if (!active || page === null || !glossLanguage) { setGlossResult(undefined); return; }
    let stale = false;
    const byForm = new Map(Array.from(savedRecordByForm, ([form, record]) =>
      [form.trim().replace(/\s+/gu, ' '), record] as const));
    const pending = new Map<string, Promise<string[] | null>>();
    void Promise.all(active.spans.map(async span => {
      const surface = text.slice(span.start, span.end).replace(/\s+/gu, ' ');
      const record = byForm.get(surface.toLowerCase());
      if (!record || (readingMode && !pdfAllowsSavedReading(surface, base))) return null;
      const phrase = active.phrases.find(match => match.offset === span.start && match.end === span.end);
      if (surface.includes(' ') && !phrase) return null;
      const geometry = phrase ? phrase.bounds : await getPdfPageTextSpanBounds(uri, page, [span]).catch(() => []);
      const bounds = geometry[0];
      if (!bounds || stale) return null;
      const entry = getL1CachedEntry(base, glossLanguage, record.id)
        ?? (glossLanguage === 'en' ? record.canonicalEntry ?? getCachedEntryById(base, record.id) : undefined);
      const reading = readingMode
        ? pdfSavedReading(record.canonicalEntry, surface, base)
          ?? pdfSavedReading(getCachedEntryById(base, record.id), surface, base)
          ?? pdfSavedReading(entry, surface, base)
        : null;
      let definitions = readingMode ? (reading ? [reading] : undefined) : entry?.definitions;
      if (!definitions?.length) {
        const cached = getL1Gloss(surface, language, glossLanguage, record.id, true, readingMode);
        if (cached !== null) {
          definitions = cached;
        } else if (online && (pending.has(record.id) || pending.size < 10)) {
          const request = pending.get(record.id) ?? fetchL1Gloss(surface, language, glossLanguage, record.id, true, readingMode);
          pending.set(record.id, request);
          definitions = await request ?? undefined;
        }
      }
      const value = readingMode ? definitions?.[0] : definitions && firstGloss(definitions);
      return value ? { bounds, text: value.length > 34 ? value.slice(0, 33) + '…' : value } : null;
    })).then(results => {
      if (!stale) setGlossResult({ marks: active, language: glossLanguage, readingMode, labels: results.filter(label => label !== null) });
    });
    return () => { stale = true; };
  }, [active, base, glossLanguage, language, online, page, readingMode, savedRecordByForm, text, uri]);
  if (!active) return undefined;
  const glosses = glossResult?.marks === active && glossResult.language === glossLanguage && glossResult.readingMode === readingMode ? glossResult.labels : undefined;
  return { ...active, glosses };
}
