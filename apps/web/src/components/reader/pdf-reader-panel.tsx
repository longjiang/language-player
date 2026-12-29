'use client';
import { useTranslationOwner } from '@/hooks/use-translation-owner';
import { webPdfRegionContext, webPhysicalPageContext } from '@/lib/saved-source-navigation';

import { firstGloss, type DictionaryEntry } from '@langplayer/shared';
import { pdfAllowsSavedReading, pdfSavedReading, resolvePdfGlossMode, pickSavedEntry } from '@langplayer/utils';
import { getCachedEntryById, getL1CachedEntry } from '@/lib/dictionary-cache';
import { PYTHON_API_URL } from '@/lib/api-url';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { TextRecognitionFailure, type RecognitionFailure } from '@/components/reader/text-recognition-failure';
import { useNetworkOnline } from '@/hooks/use-network-online';
import { useT } from '@/hooks/use-t';
import { useTextScale } from '@/hooks/use-text-scale';
import { useSettingsContext } from '@/providers/settings-provider';
import { useSavedWordsContext } from '@/providers/saved-words-provider';
import { getSavedFormIndex } from '@/hooks/use-highlight-forms';
import { PaginatedReader, type BlockRenderCtx, type ReaderPageItem } from '@/components/reader/paginated-reader';
import { findVerifiedBlockQuote } from '@/lib/saved-source-navigation';
import { parseMarkdown, type ReaderBlock, type TextBlock } from '@/lib/parse-markdown';
import { getAuthTokens } from '@/lib/auth-tokens';
import { DictionaryPopup } from '@/components/dictionary-popup';
import { SelectionTooltip } from '@/components/selection-tooltip';
import { createPortal } from 'react-dom';
import { useSpeech } from '@/hooks/use-speech';
import { useReaderPlayback, readerSpeechEmbeddedNextPage } from '@langplayer/utils';
import { copyText } from '@/lib/clipboard';
import { pdfSavedGlossTargets, pdfSavedMatches, pdfSavedPhraseForWord, pdfSelectionEnd, pdfWordAt, pdfWordRange, type PdfGlossLabel, type PdfPageWord, type PdfPageWordMap, type PdfWordBounds } from '@/lib/pdf-page-words';
import { pdfPageTranslations, pdfTranslatedSentence, pdfTextViewSentence } from '@/lib/pdf-page-translation';
import type { BeginImageSelection, ResolveImageTap } from '@/components/reader/zoomable-image';
import type { FixedLayoutEpub } from '@/lib/fixed-layout-epub';
import { createPdfZoomRenderer, lookupPage, renderPdfPage, readPdfEmbeddedText, readPdfPageWords, pdfPageToMarkdown, type PdfOutlineItem } from '@/lib/pdf-book';
import {
  consumePdfReRecognize,
  getPdfReRecognizeCount,
} from '@/lib/ocr-rerecognize-store';
import { blockClass, blockTag, translationClass } from '@/components/reader/shared-reader-styles';
import { ReaderTextBlock, ReaderMarkdownBlock } from '@/components/reader/reader-block';
import { translationFontSizeRem } from '@/lib/reader-text-size';
import { READER_DEFAULT_LEADING, readerLeadingPx } from '@/lib/reader-layout';
import {
  isRubyTokenizedMode,
  measureBlockBaseFontPx,
  measureRubyLineHeightRatio,
} from '@/lib/tokenized-line-height';
import { OriginalView, ViewSwitch } from '@/components/reader/original-view';

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { classifyTextRecognitionError, schedulePdfNeighbors, cachedPdfPage, pdfOcrRequest, pdfOcrCacheKey, OCR_RERECOGNIZE_LIMIT, type LemmatizedToken, type SavedWordContext } from '@langplayer/shared';
import {
  ACTION_TRIGGER_SIZE_PX,
  actionTriggerBoxPx,
  actionTriggerFontPx,
  md5,
  type PopupContextRange,
} from '@langplayer/utils';
import { Loader2 } from 'lucide-react';
import { log, logerr } from '@/lib/logger';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * Web PDF reader (format: 'pdf' bookshelf entries):
 *  - import → first page rendered as the shelf cover (done in useEpub.addBook);
 *  - open → show the original at the saved source page, defaulting to page 1;
 *  - Show Text opens that page in the paginated reader with on-demand OCR;
 *  - The bottom thumbnail carousel follows full toolbar visibility.
 */
/** Height of the page-thumbnails carousel above the bottom bar. */
const CAROUSEL_HEIGHT = 112;

/** Preserve known archive text exactly as foreground Clean Text paragraphs. */
function embeddedEpubCleanTextBlocks(text: string): ReaderBlock[] {
  return text.split(/\n\n+/).filter(Boolean).map(value => ({ kind: 'text', type: 'paragraph', text: value, formats: [] }));
}

export function PdfReaderPanel({
  data,
  fixedLayout,
  pageCount,
  outline,
  fileName,
  sourceId,
  initialPage = 1,
  savedSourceQuote,
  onSourceRender,
  onPageChange,
  onOriginalChange,
  overlayShown,
  revealOverlay,
  l1,
  l2,
  ctx,
  onLemmatize,
  onPageTranslate,
  chromeVisible,
  chromeInset,
  onToggleChrome,
  immersiveReserve,
}: {
  data: ArrayBuffer;
  fixedLayout?: FixedLayoutEpub;
  pageCount: number;
  outline: PdfOutlineItem[];
  fileName: string;
  /** Stable book key for the local Re-recognize budget ("<bookId>:<page>"). */
  sourceId: string;
  /** Page to open (1-based) — the stored resume point (SPEC-089). */
  initialPage?: number;
  savedSourceQuote?: string;
  /** Called after a page opens, so the shelf can remember it. */
  onSourceRender?: (failed?: boolean) => void;
  onPageChange?: (page: number) => void;
  onOriginalChange: (original: boolean) => void;
  overlayShown: boolean;
  revealOverlay: () => void;
  l1: { code: string; name: string };
  l2: { code: string; name: string; direction?: string };
  ctx: Partial<SavedWordContext>;
  onLemmatize: (texts: string[]) => Promise<LemmatizedToken[][]>;
  onPageTranslate: (texts: string[],signal?:AbortSignal) => Promise<Record<string, string>>;
  /** Immersive chrome state owned by the enclosing EPUB page. */
  chromeVisible: boolean;
  /** Same horizontal inset as the enclosing reader's Close control. */
  chromeInset: number;
  onToggleChrome?: () => void;
  /** Constant top/bottom strips reserved by the enclosing reader page. */
  immersiveReserve: { top: number; bottom: number };
}) {
  const t = useT();
  const renderSourcePage = useCallback((page: number, scale: number) => fixedLayout ? fixedLayout.renderPage(page, scale) : renderPdfPage(data, page, scale), [data, fixedLayout]);
  const online = useNetworkOnline();
  const { savedWords } = useSavedWordsContext();
  const { display, tokenizedText, updateDisplay, getL2 } = useSettingsContext();
  // Translation lines are PER-L2 (`l2[code].display.translation`).
  const l2Settings = getL2(l2.code);
  const translationOwner=useTranslationOwner();
  const showTranslation = !!translationOwner&&l2Settings.display.translation;
  const textZoom = useTextScale();
  const measureLeading = tokenizedText.leading ?? READER_DEFAULT_LEADING;
  const readerLeading = readerLeadingPx(tokenizedText.zoom, measureLeading);
  const rubyTokenizedMode = isRubyTokenizedMode(l2.code, l2Settings.tokenSpan.phonetics.show);

  // Translation splitter — same live-split/persist pattern as the other
  // readers (epub-reader-panel, reader-panel). The PDF reader now shares the
  // aligned block renderer, so it gets the draggable splitter as well.
  const persistedSplit = display.translationSplit;
  const [liveSplit, setLiveSplit] = useState(persistedSplit);
  const appliedSplit = liveSplit;
  const onTranslationSplitChange = useCallback((r: number) => setLiveSplit(r), []);
  const onTranslationSplitCommit = useCallback((r: number) => {
    setLiveSplit(r);
    updateDisplay({ translationSplit: r });
  }, [updateDisplay]);
  useEffect(() => {
    setLiveSplit((prev) => (Math.abs(prev - persistedSplit) < 0.001 ? prev : persistedSplit));
  }, [persistedSplit]);

  const measureNonce = `${textZoom}:${measureLeading}:${showTranslation ? 1 : 0}:${persistedSplit}:${tokenizedText.translationSize}:${rubyTokenizedMode ? 1 : 0}`;

  /** page number (1-based) → rendered thumbnail data URL. */
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [rendering, setRendering] = useState<Set<number>>(new Set());
  const renderingRef = useRef<Set<number>>(new Set());
  /** The horizontal page-thumbnails carousel. */
  const carouselRef = useRef<HTMLDivElement>(null);
  /** Reading session: the page being read + its AI-converted markdown. */
  const [currentPage, setCurrentPage] = useState(initialPage);
  /** Forced Re-recognize attempts used for the current page on this device. */
  const [reRecognizeUsed, setReRecognizeUsed] = useState<number | null>(null);
  const reRecognizeInFlight = useRef(false);
  const [converting, setConverting] = useState(false);
  const [ocrFailure, setOcrFailure] = useState<RecognitionFailure | null>(null);
  const [converted, setConverted] = useState<{ page: number; md: string; blocks: ReaderBlock[] } | null>(null);
  const [tocOpen, setTocOpen] = useState(false);
  const [sourceSearch,setSourceSearch]=useState(false);
  const [sourceMissing,setSourceMissing]=useState(false);
  const [sourceMatch,setSourceMatch]=useState<{page:number;blockIndex:number;start:number;end:number}|null>(null);
  const sourceSearchCancelled=useRef(false);

  /** Page whose full-size original view is open (the current page). */
  const [original, setOriginal] = useState(true);
  useEffect(() => onOriginalChange(original), [onOriginalChange, original]);
  const previewPage = original ? currentPage : null;
  const zoomRenderer = useRef<ReturnType<typeof createPdfZoomRenderer> | null>(null);
  useEffect(() => {
    if (!original || fixedLayout) return;
    const renderer = createPdfZoomRenderer(data);
    zoomRenderer.current = renderer;
    return () => {
      zoomRenderer.current = null;
      renderer.dispose();
    };
  }, [data, original, fixedLayout]);
  const renderZoomRaster = useCallback((quality: number, signal: AbortSignal) => {
    if (previewPage === null || !zoomRenderer.current) return Promise.resolve(null);
    return zoomRenderer.current.render(previewPage, quality, signal);
    // Identity must change if the backing document changes, not just the page number.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, previewPage]);

  const [previewFailed, setPreviewFailed] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loadedSource, setLoadedSource] = useState<string | null>(null);
  const [renderedPage, setRenderedPage] = useState<number | null>(null);
  const [wordLayer, setWordLayer] = useState<{ data: ArrayBuffer; page: number; map: PdfPageWordMap } | null>(null);
  type PageLookup = { page: number; word: PdfPageWord & { sentence: string; focus?: PopupContextRange }; anchor: PdfWordBounds; rangeBounds?: PdfWordBounds[]; savedPhrase?: boolean };
  const [wordSelection, setWordSelection] = useState<PageLookup | null>(null);
  const [rangeSelection, setRangeSelection] = useState<(PageLookup & { ready: boolean }) | null>(null);
  const activeRange = original && rangeSelection?.page === currentPage ? rangeSelection : null;
  const { speak, stop, isSpeaking } = useSpeech();
  const playback = useReaderPlayback(speak, stop, l2.code);
  const closePlayback = playback.close;
  const sourceNextPageFirstSentences = useMemo(() => original || converting || converted?.page !== currentPage
    ? undefined
    : readerSpeechEmbeddedNextPage(fixedLayout?.pages, currentPage, embeddedEpubCleanTextBlocks),
    [original, converting, converted, currentPage, fixedLayout]);
  useEffect(() => { if (original || ocrFailure) closePlayback(); }, [original, ocrFailure, closePlayback]);
  useEffect(() => () => closePlayback(), [sourceId, closePlayback]);
  const clearRange = useCallback(() => setRangeSelection(null), []);
  useEffect(() => {
    if (!activeRange?.ready) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); clearRange(); }
    };
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, [activeRange?.ready, clearRange]);
  const selectedWord = original && wordSelection?.page === currentPage ? wordSelection : null;
  const locale = l2.code;
  useEffect(() => {
    setWordSelection(null);
    setRangeSelection(null);
    if (previewPage === null || fixedLayout) { setWordLayer(null); return; }
    let stale = false;
    void readPdfPageWords(data, previewPage, locale).then((map) => {
      if (!stale) setWordLayer({ data, page: previewPage, map });
    }).catch(() => {
      if (!stale) setWordLayer(null);
    });
    return () => { stale = true; };
  }, [data, locale, previewPage, fixedLayout]);
  const activeWordMap = renderedPage === currentPage && wordLayer?.data === data && wordLayer.page === currentPage ? wordLayer.map : null;
  const savedForms = getSavedFormIndex(savedWords[l2.code]).savedFormSet;
  const savedMatches = useMemo(() => activeWordMap ? pdfSavedMatches(activeWordMap, savedForms) : null, [activeWordMap, savedForms]);
  const glossTargets = useMemo(() => tokenizedText.quickGloss && activeWordMap && savedMatches
    ? pdfSavedGlossTargets(activeWordMap, savedMatches) : [], [activeWordMap, savedMatches, tokenizedText.quickGloss]);
  const readingMode = resolvePdfGlossMode(l2.code, l2Settings.display.pdfOverlay?.mode) === 'phonetic';
  const savedRecordByForm = getSavedFormIndex(savedWords[l2.code]).savedRecordByForm;
  const [glossResult, setGlossResult] = useState<{ targets: typeof glossTargets; readingMode: boolean; labels: PdfGlossLabel[] }>();
  useEffect(() => {
    if (!glossTargets.length) return;
    const controller = new AbortController();
    const byForm = new Map(Array.from(savedRecordByForm, ([form, record]) =>
      [form.trim().replace(/\s+/gu, ' '), record] as const));
    const pending = new Map<string, Promise<string | null>>();
    const resolve = (id: string, text: string) => {
      if (readingMode && !pdfAllowsSavedReading(text, l2.code)) return Promise.resolve(null);
      const canonical = getCachedEntryById(l2.code, id);
      const localized = getL1CachedEntry(l2.code, l1.code, id);
      const cached = localized ?? (l1.code === 'en' ? canonical : undefined);
      const label = readingMode
        ? pdfSavedReading(canonical, text, l2.code) ?? pdfSavedReading(localized, text, l2.code)
        : cached && firstGloss(cached.definitions);
      if (label) return Promise.resolve(label);
      if (!online) return Promise.resolve(null);
      const existing = pending.get(id);
      if (existing) return existing;
      const request = fetch(`${PYTHON_API_URL}/dictionary/lookup`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, l2: l2.code, l1: l1.code }), signal: controller.signal,
      }).then(async response => {
        if (!response.ok) return null;
        const { results } = await response.json() as { results?: DictionaryEntry[] };
        const entry = pickSavedEntry(results ?? [], id, l2.code);
        return readingMode ? pdfSavedReading(entry, text, l2.code) : entry ? firstGloss(entry.definitions) : null;
      }).catch(() => null);
      pending.set(id, request);
      return request;
    };
    void Promise.all(glossTargets.map(async target => {
      const record = byForm.get(target.text.toLowerCase());
      if (!record) return null;
      const value = await resolve(record.id, target.text);
      return value ? { ...target, text: value.length > 34 ? value.slice(0, 33) + '…' : value } : null;
    })).then(results => {
      if (!controller.signal.aborted) setGlossResult({ targets: glossTargets, readingMode, labels: results.filter(label => label !== null) });
    });
    return () => { controller.abort(); };
  }, [glossTargets, l1.code, l2.code, online, readingMode, savedRecordByForm]);
  const savedGlosses = glossResult?.targets === glossTargets && glossResult.readingMode === readingMode ? glossResult.labels : undefined;
  const resolveImageTap: ResolveImageTap = ({ x, y }, rect) => {
    const map = activeWordMap;
    if (!map) return;
    const word = pdfWordAt(map, (x - rect.x) / rect.width, (y - rect.y) / rect.height, locale);
    if (!word) return;
    const b = word.bounds;
    return () => {
      const phrase = savedMatches && pdfSavedPhraseForWord(map, savedMatches.phrases, word, locale);
      setWordSelection({
        page: currentPage, word: phrase ? { ...phrase, bounds: b } : word,
        rangeBounds: phrase?.bounds, savedPhrase: !!phrase, anchor: {
          x: rect.x + b.x * rect.width, y: rect.y + b.y * rect.height,
          width: b.width * rect.width, height: b.height * rect.height,
        },
      });
    };
  };
  const beginImageSelection: BeginImageSelection = ({ x, y }, rect) => {
    const map = activeWordMap;
    if (!map) return;
    const first = pdfWordAt(map, (x - rect.x) / rect.width, (y - rect.y) / rect.height, locale);
    if (!first) return;
    let endpoint: PdfPageWord = first;
    const update = (point: { x: number; y: number }, ready: boolean) => {
      const next = pdfSelectionEnd(map, (point.x - rect.x) / rect.width, (point.y - rect.y) / rect.height) ?? endpoint;
      if (!ready && next.offset === endpoint.offset) return;
      endpoint = next;
      const range = pdfWordRange(map, first, endpoint, locale);
      if (!range) { clearRange(); return; }
      const b = endpoint.bounds;
      setRangeSelection({
        ready, page: currentPage, rangeBounds: range.bounds,
        word: { ...range, bounds: range.bounds[0]! },
        anchor: { x: rect.x + b.x * rect.width, y: rect.y + b.y * rect.height, width: b.width * rect.width, height: b.height * rect.height },
      });
    };
    return { move: point => update(point, false), finish: point => update(point, true), cancel: clearRange };
  };
  const beforePreview = thumbs[currentPage - 1];
  const afterPreview = thumbs[currentPage + 1];
  const pagePreview = useMemo(() => ({
    before: beforePreview, after: afterPreview, canPrev: currentPage > 1, canNext: currentPage < pageCount,
  }), [beforePreview, afterPreview, currentPage, pageCount]);

  const renderThumb = useCallback(async (page: number) => {
    if (thumbs[page] || renderingRef.current.has(page)) return;
    renderingRef.current.add(page);
    setRendering((prev) => new Set(prev).add(page));
    try {
      const url = await renderSourcePage(page, fixedLayout ? 0.25 : 0.5);
      setThumbs((prev) => (prev[page] ? prev : { ...prev, [page]: url }));
    } catch (err) {
      log('[LP Web] pdf thumbnail render failed', { page, error: (err as Error)?.message ?? err });
    } finally {
      renderingRef.current.delete(page);
      setRendering((prev) => {
        const next = new Set(prev);
        next.delete(page);
        return next;
      });
    }
  }, [renderSourcePage, fixedLayout, thumbs]);

  // Pre-render the first few thumbnails so the sidebar isn't empty on open.
  useEffect(() => {
    if (fixedLayout) return;
    for (let i = 1; i <= Math.min(pageCount, 8); i++) void renderThumb(i);
  }, [renderThumb, pageCount, fixedLayout]);

  // Lazily render thumbnails as they scroll into the carousel. The pre-render
  // above only covers the first few pages, so without this any page beyond
  // that never gets its thumbnail rendered (page numbers would show forever).
  useEffect(() => {
    const grid = carouselRef.current;
    if (!grid || typeof IntersectionObserver === 'undefined' || (fixedLayout && original && renderedPage!==previewPage && !previewFailed)) return;
    const scrollRoot = grid.parentElement;
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const page = Number((entry.target as HTMLElement).dataset.page);
        if (page) void renderThumb(page);
      }
    }, { root: scrollRoot, rootMargin: '200px 0px' });
    Array.from(grid.children).forEach((child) => io.observe(child));
    return () => io.disconnect();
  }, [renderThumb, pageCount, chromeVisible, original, converted?.page, fixedLayout, renderedPage, previewPage, previewFailed]);

  // Position the rail before paint, without moving the surrounding reader.
  useLayoutEffect(() => {
    const rail = carouselRef.current;
    const tile = rail?.querySelector(`[data-page="${currentPage}"]`);
    if (!chromeVisible || !rail || !tile) return;
    const frame = rail.getBoundingClientRect();
    const item = tile.getBoundingClientRect();
    rail.scrollLeft += item.left + item.width / 2 - frame.left - frame.width / 2;
  }, [currentPage, chromeVisible, original, converted?.page]);

  /** Tap a thumbnail: convert the page to markdown via Vision, read it. */
  const conversion = useRef(0);
  const loadPage = useCallback(async (page: number, fresh = false, background?: () => boolean) => {
      const embedded = fixedLayout?.pages[page - 1]?.embeddedText;
      // Literal embedded text, not executable markup or an OCR request.
      if (embedded) return embedded;
      if (background && !background()) return '';
      const offline = navigator.onLine === false;
      let reference: string | null = null;
      if (!offline && !fixedLayout) try { reference = await readPdfEmbeddedText(data, page); } catch { /* Optional evidence. */ }
      if (background && !background()) return '';
      const request = pdfOcrRequest(reference);
      return cachedPdfPage(sourceId, page, fresh, {
        async read(key) {
          const hit = await (await caches.open('lp-pdf-ocr')).match('/' + key);
          return hit ? hit.text() : null;
        },
        async write(key, value) {
          await (await caches.open('lp-pdf-ocr')).put('/' + key, new Response(value));
        },
      }, async identity => {
        if (navigator.onLine === false) throw new DOMException('Browser is offline', 'OfflineModeError');
        const img = await renderSourcePage(page, 1.5);
        return pdfPageToMarkdown(img, { fresh, identity, background, prompt: request.prompt });
      }, { lookup: identity => navigator.onLine === false ? Promise.resolve(null) : lookupPage(identity, request.prompt), background,
        cacheRevision: offline && !fixedLayout ? 'v2-embedded' : request.cacheRevision,
        allowLegacyOfflineCache: offline && !fixedLayout });
  }, [renderSourcePage, sourceId, fixedLayout, data]);

  useEffect(() => {
    if (savedSourceQuote || fixedLayout || original || !currentPage || !converted?.md.trim() || converting || !online) return;
    return schedulePdfNeighbors(sourceId, currentPage, pageCount,
      () => document.visibilityState === 'visible' && !!getAuthTokens().accessToken,
      (page, active) => loadPage(page, false, active));
  }, [original, sourceId, currentPage, converted, converting, pageCount, loadPage, online, fixedLayout,savedSourceQuote]);

  const textPage = useRef<number | null>(null);
  // Navigate using existing embedded text and recognized-page caches only. Never
  // initiate paid OCR solely to reconstruct a saved source location.
  useEffect(()=>{
    if(!savedSourceQuote)return;
    let stopped=false;sourceSearchCancelled.current=false;
    setSourceSearch(true);setSourceMissing(false);setSourceMatch(null);
    const active=()=>!stopped&&!sourceSearchCancelled.current;
    void (async()=>{
      const pages=[initialPage,...Array.from({length:pageCount},(_,i)=>i+1).filter(n=>n!==initialPage)];
      for(const page of pages){
        if(!active())return;
        let md = fixedLayout?.pages[page - 1]?.embeddedText ?? '';
        let blocks = md ? embeddedEpubCleanTextBlocks(md) : parseMarkdown('');
        let match = findVerifiedBlockQuote(blocks, savedSourceQuote);
        const tryMarkdown = (candidate: string) => {
          if (!candidate || match) return;
          const candidateBlocks = parseMarkdown(candidate);
          const candidateMatch = findVerifiedBlockQuote(candidateBlocks, savedSourceQuote);
          if (candidateMatch) { md = candidate; blocks = candidateBlocks; match = candidateMatch; }
        };
        if (!md && /^[a-f0-9]{64}$/.test(sourceId)) {
          const keys = fixedLayout ? [pdfOcrCacheKey(sourceId, page)] : [pdfOcrCacheKey(sourceId, page, 'v2-embedded'), pdfOcrCacheKey(sourceId, page)];
          for (const key of keys) {
            try { const hit = await (await caches.open('lp-pdf-ocr')).match('/' + key); const cached = hit && await hit.json(); if (cached?.expires > Date.now() && typeof cached.md === 'string') tryMarkdown(cached.md); } catch {}
            if (match) break;
          }
          if (!match && page === initialPage && navigator.onLine !== false) try {
            let reference: string | null = null;
            if (!fixedLayout) try { reference = await readPdfEmbeddedText(data, page); } catch {}
            const request = pdfOcrRequest(reference);
            const identity = { pdf_sha256: sourceId, pdf_page: page };
            tryMarkdown(await lookupPage(identity, request.prompt) ?? '');
            if (!match && request.cacheRevision !== 'v1') tryMarkdown(await lookupPage(identity) ?? '');
          } catch {}
        }
        if(!match&&!fixedLayout){
          try {const map=await readPdfPageWords(data,page,locale);if(map?.text){md=map.text;blocks=embeddedEpubCleanTextBlocks(md);match=findVerifiedBlockQuote(blocks,savedSourceQuote);}}catch{}
        }
        if(match&&active()){
          textPage.current=page;setCurrentPage(page);setConverted({page,md,blocks});setSourceMatch({page,...match});setOriginal(false);onPageChange?.(page);setSourceSearch(false);return;
        }
      }
      if(active()){setSourceMissing(true);setSourceSearch(false);}
    })().catch(()=>{if(active()){setSourceMissing(true);setSourceSearch(false);}});
    return()=>{stopped=true;};
  // A source request is bound to this resource instance, not live UI callbacks.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[data,fixedLayout,sourceId,initialPage,pageCount,savedSourceQuote]);
  useEffect(() => {
    if (!original || (savedSourceQuote && !sourceMissing)) return;
    if (previewFailed || (loadedSource && loadedSource === previewUrl && renderedPage === currentPage)) onSourceRender?.(previewFailed);
  }, [original, savedSourceQuote, sourceMissing, previewFailed, renderedPage, currentPage, onSourceRender, loadedSource, previewUrl]);

  // Remember the Text View's actual results, not a fresh translation of OCR.
  const translatedBlocks = useMemo(() => new Map<string, string>(), [data, l1.code, l2.code,translationOwner]); // eslint-disable-line react-hooks/exhaustive-deps
  const translateTextView = useCallback(async (texts: string[],signal?:AbortSignal) => {
    const results = await onPageTranslate(texts,signal);
    if(signal?.aborted)return {};
    for (const text of texts) {
      const translation = results[md5(text)]?.trim();
      if (!translation || translation === text.trim()) continue;
      translatedBlocks.set(text, translation);
      if (translatedBlocks.size > 250) translatedBlocks.delete(translatedBlocks.keys().next().value!);
    }
    return results;
  }, [onPageTranslate, translatedBlocks]);

  const embeddedText = selectedWord && wordLayer?.data === data && wordLayer.page === currentPage
    ? wordLayer.map.text : undefined;
  const loadPageContext = useCallback(async () => {
    if (!translationOwner || !embeddedText || !selectedWord || !online) return undefined;
    const translated = await pdfPageTranslations.load(embeddedText, l1.code, l2.code, onPageTranslate,translationOwner);
    return translated ? pdfTranslatedSentence(embeddedText, translated, selectedWord.word.offset, selectedWord.word.sentence) : undefined;
  }, [embeddedText, selectedWord, online, l1.code, l2.code, onPageTranslate,translationOwner]);
  const cachedPageTranslation = embeddedText&&translationOwner ? pdfPageTranslations.get(embeddedText, l1.code, l2.code,translationOwner) : undefined;
  const pageContextTranslation = useMemo(() => {
    if (!embeddedText || !selectedWord) return undefined;
    const textView = converted?.page === currentPage
      ? pdfTextViewSentence(selectedWord.word.sentence,
          converted.blocks.flatMap(block => block.kind === 'text' ? [block.text] : []),
          block => translatedBlocks.get(block))
      : undefined;
    return textView ?? (cachedPageTranslation
      ? pdfTranslatedSentence(embeddedText, cachedPageTranslation, selectedWord.word.offset, selectedWord.word.sentence)
      : undefined);
  }, [embeddedText, selectedWord, currentPage, converted, translatedBlocks, cachedPageTranslation]);


  const openPage = useCallback(async (page: number, opts?: { fresh?: boolean; text?: boolean }) => {
    sourceSearchCancelled.current=true;setSourceSearch(false);setSourceMatch(null);
    if (original && !opts?.text) {
      if (currentPage === page) return;
      setPreviewUrl(null);
      setPreviewFailed(false);
      setCurrentPage(page);
      onPageChange?.(page);
      return;
    }
    textPage.current = page;
    const request = ++conversion.current;
    setCurrentPage(page);
    setConverting(true);
    setOcrFailure(null);
    // A failed forced recognition must not discard already readable text.
    if (!opts?.fresh) setConverted(null);
    // Persist the resume point as soon as the page is chosen (not when OCR
    // finishes): a slow or failed conversion must still remember the page.
    onPageChange?.(page);
    const embedded = fixedLayout?.pages[page - 1]?.embeddedText;
    log(embedded ? '[LP Web] EPUB page → embedded text' : '[LP Web] pdf page → vision OCR', { page });
    try {
      const md = await loadPage(page, opts?.fresh);
      if (!md.trim()) throw new Error('Empty OCR response');
      const blocks: ReaderBlock[] = embedded
        ? embeddedEpubCleanTextBlocks(embedded)
        : parseMarkdown(md);
      if (request === conversion.current) setConverted({ page, md, blocks });
    } catch (err) {
      logerr('[LP Web] pdf page conversion failed', { page, error: (err as Error)?.message ?? err });
      if (request === conversion.current) setOcrFailure(classifyTextRecognitionError(err, navigator.onLine === false));
    } finally {
      if (request === conversion.current) setConverting(false);
    }
  }, [loadPage, onPageChange, original, currentPage, fixedLayout]);

  // Load the local per-book/per-page Re-recognize budget when the page changes.
  useEffect(() => {
    if (!currentPage) {
      setReRecognizeUsed(0);
      return;
    }
    setReRecognizeUsed(getPdfReRecognizeCount(sourceId, currentPage));
  }, [sourceId, currentPage]);

  const reRecognizePage = useCallback(async () => {
    if (!currentPage || fixedLayout?.pages[currentPage - 1]?.embeddedText || converting || !online || reRecognizeInFlight.current) return;
    const used = reRecognizeUsed ?? 0;
    if (used >= OCR_RERECOGNIZE_LIMIT) return;
    reRecognizeInFlight.current = true;
    try {
      const res = consumePdfReRecognize(sourceId, currentPage);
      setReRecognizeUsed(res.used);
      if (!res.allowed) {
        log('[LP Web] pdf re-recognize blocked', { page: currentPage, used: res.used });
        return;
      }
      log('[LP Web] pdf re-recognize', {
        page: currentPage,
        used: res.used,
        limit: OCR_RERECOGNIZE_LIMIT,
      });
      await openPage(currentPage, { fresh: true });
    } finally {
      reRecognizeInFlight.current = false;
    }
  }, [currentPage, converting, reRecognizeUsed, sourceId, openPage, online, fixedLayout]);

  // Keep the previous OCR result while browsing scans. Only convert a
  // different source when returning to text.
  const toggleOriginal = () => {
    if (original && currentPage && currentPage !== textPage.current) {
      void openPage(currentPage, { text: true });
    }
    setOriginal(!original);
  };

  // Reuse the carousel thumbnail cache for the immediate drag previews.
  useEffect(() => {
    if (previewPage === null || (fixedLayout && renderedPage!==previewPage && !previewFailed)) return;
    for (const page of fixedLayout ? [previewPage - 1, previewPage + 1, previewPage] : [previewPage - 1, previewPage, previewPage + 1]) {
      if (page >= 1 && page <= pageCount) void renderThumb(page);
    }
  }, [previewPage, pageCount, renderThumb, fixedLayout, renderedPage, previewFailed]);

  // Render the full-size page image for the original view on demand.
  useEffect(() => {
    setPreviewFailed(false);
    setRenderedPage(null);
    if (previewPage === null) {
      setPreviewUrl(null);
      return;
    }
    let cancelled = false;
    void renderSourcePage(previewPage, 1.5).then((url) => {
      if (!cancelled) { setPreviewUrl(url); setRenderedPage(previewPage); }
    }).catch(() => {
      if (!cancelled) setPreviewFailed(true);
    });
    return () => { cancelled = true; };
  }, [previewPage, renderSourcePage]);

  /** Flatten the nested outline for the TOC dialog (page-jump list). */
  const flatOutline = useMemo(() => {
    const out: { title: string; page: number; depth: number }[] = [];
    const walk = (items: PdfOutlineItem[], depth: number) => {
      for (const item of items) {
        out.push({ title: item.title, page: item.page, depth });
        if (item.children) walk(item.children, depth + 1);
      }
    };
    walk(outline, 0);
    return out.length ? out : Array.from({ length: pageCount }, (_, i) => ({
      title: t('msg.pdf_page', { page: String(i + 1) }), page: i + 1, depth: 0,
    }));
  }, [outline, pageCount, t]);

  /** Block rendering for converted PDF page markdown — the SAME aligned,
   *  sentence-highlighted renderer as the EPUB reader (baseline-aligned
   *  translation, draggable splitter), via the shared ReaderTextBlock /
   *  ReaderMarkdownBlock. Only markdown link/image handling is generic here. */
  const pageContext = useMemo(()=>webPhysicalPageContext(ctx,fixedLayout?'epub':'pdf',currentPage),[ctx,currentPage,fixedLayout]);
  const renderBlock = useCallback((item: ReaderPageItem, rctx: BlockRenderCtx) => {
    if (item.kind === 'markdown') {
      return <ReaderMarkdownBlock key={item.key} raw={item.block.raw} />;
    }
    const tb = item.block as TextBlock;
    const href = tb.formats.find(f => f.type === 'link')?.url;
    return (
      <ReaderTextBlock
        key={item.key}
        block={tb}
        rctx={rctx}
        ctx={pageContext}
        extraFormats={sourceMatch?.page===currentPage&&sourceMatch.blockIndex===(item.loc as {blockIndex:number}).blockIndex?[{start:sourceMatch.start,end:sourceMatch.end,type:'highlight'}]:[]}
        href={href}
        measureNonce={measureNonce}
        translationSplit={appliedSplit}
        onTranslationSplitChange={onTranslationSplitChange}
        onTranslationSplitCommit={onTranslationSplitCommit}
        sideBySideGapPx={readerLeading}
        l2Code={l2.code}
        l1Code={l1.code}
      />
    );
  }, [pageContext, sourceMatch,currentPage,measureNonce, appliedSplit, onTranslationSplitChange, onTranslationSplitCommit, readerLeading, l2.code, l1.code]);

  /** Mirror block for measurement — the aligned dual-column layout matching
   *  ReaderTextBlock's visible rendering (3:2 split, reader-leading gap,
   *  translation column, heading zoom). */
  const renderMeasureBlock = useCallback((item: ReaderPageItem, index: number) => {
    if (item.kind === 'markdown') {
      return (
        <div key={`m-${index}`} className="mb-4">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{item.block.raw}</ReactMarkdown>
          {showTranslation && <div className="h-6" />}
        </div>
      );
    }
    const tb = item.block as TextBlock;
    const Tag = blockTag(tb);
    const lines = Math.max(1, Math.ceil(tb.text.length / 50));
    const trFontSize = translationFontSizeRem(tb, textZoom, tokenizedText.translationSize);
    // Mirror the visible block's ruby line pitch (SPEC-142 Task 11): the
    // hidden mirror is plain text, so it must be told the pitch explicitly.
    const measureRubyRatio = measureRubyLineHeightRatio(
      measureBlockBaseFontPx(tb),
      textZoom,
      measureLeading,
      rubyTokenizedMode,
    );
    return (
      <div key={`m-${index}`} className="mb-4 flex items-start gap-3">
        <div
          className="flex-1 min-w-0 flex flex-col gap-y-2 md:flex-row md:gap-[var(--reader-side-gap)] md:items-center"
          style={{ '--reader-side-gap': `${readerLeading}px` } as CSSProperties}
        >
          <div className="flex-[3] min-w-0">
            <Tag
              className={blockClass(tb)}
              style={{
                zoom: textZoom,
                ...(measureRubyRatio != null ? { lineHeight: measureRubyRatio } : undefined),
              }}
            >
              {tb.text}
            </Tag>
          </div>
          {showTranslation && (
            <div className={`flex-[2] min-w-0 pt-1 md:pt-0 ${translationClass(tb)}`} style={{ fontSize: `${trFontSize}rem` }}>
              <div className="flex flex-col gap-y-1.5">
                {Array.from({ length: lines }).map((_, li) => (
                  <div key={li} style={{ height: `${trFontSize}rem` }} />
                ))}
              </div>
            </div>
          )}
        </div>
        <div
          className="shrink-0"
          style={{ width: ACTION_TRIGGER_SIZE_PX, height: actionTriggerBoxPx(actionTriggerFontPx(textZoom), tokenizedText.leading) }}
        />
      </div>
    );
  }, [showTranslation, textZoom, readerLeading, tokenizedText.translationSize, tokenizedText.leading, measureLeading, rubyTokenizedMode]);

  /** A single page thumbnail tile in the bottom carousel (current page
   *  highlighted). */
  const renderCarouselPage = useCallback((page: number) => (
    <button
      key={page}
      type="button"
      onClick={() => {
        if (page !== currentPage) void openPage(page);
        else if (!original) {
          setOriginal(true);
          onToggleChrome?.();
        }
      }}
      className={`group relative h-24 ${fixedLayout && (fixedLayout.pages[page - 1]?.width ?? 0) > (fixedLayout.pages[page - 1]?.height ?? 0) ? 'w-[150px]' : 'w-[72px]'} shrink-0 cursor-pointer overflow-hidden rounded-lg border-2 transition-colors ${
        page === currentPage ? 'border-primary' : 'border-border hover:border-muted-foreground/50'
      }`}
      aria-label={t('msg.pdf_page', { page: String(page) })}
      aria-current={page === currentPage ? 'page' : undefined}
      data-page={page}
    >
      {thumbs[page] ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={thumbs[page]}
          alt=""
          className={`h-full w-full ${fixedLayout ? 'object-contain' : 'object-cover'} transition-transform duration-200 group-hover:scale-[1.03]`}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <span className="text-xs text-muted-foreground">{page}</span>
        </div>
      )}
      {page === currentPage && <div className="absolute inset-0 ring-2 ring-inset ring-primary" />}
      {rendering.has(page) && (
        <div className="absolute inset-0 flex items-center justify-center bg-background/40">
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        </div>
      )}
    </button>
  ), [original, currentPage, onToggleChrome, openPage, rendering, thumbs, t, fixedLayout]);

  // The thumbnail strip is part of the full toolbar in both PDF views.
  const pageCarousel = (
    <div
      ref={carouselRef}
      className="flex items-center gap-2 overflow-x-auto border-t border-border bg-background px-4 py-2"
      style={{ height: CAROUSEL_HEIGHT }}
    >
      {Array.from({ length: pageCount }, (_, i) => i + 1).map(renderCarouselPage)}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {sourceSearch&&!onSourceRender&&<div role="status" className="flex items-center justify-center gap-2 text-sm p-2"><Loader2 className="size-4 animate-spin"/>{t('msg.loading')}<button type="button" className="underline" onClick={()=>{sourceSearchCancelled.current=true;setSourceSearch(false);}}>{t('action.cancel')}</button></div>}
      {sourceMissing&&<p role="status" className="p-2 text-sm text-muted-foreground">{t('msg.saved_source_quote_not_found')}</p>}
      {activeRange?.ready && createPortal(
        <div onClick={event => event.stopPropagation()}>
          <SelectionTooltip text={activeRange.word.text} rect={activeRange.anchor}
            onCopy={() => { void copyText(activeRange.word.text); }}
            onSpeak={() => isSpeaking ? stop() : speak(activeRange.word.text, locale)}
            onLookUp={() => { setWordSelection(activeRange); clearRange(); }}
            isSpeaking={isSpeaking} />
        </div>, document.body,
      )}
      {selectedWord && (
        <DictionaryPopup
          token={{ text: selectedWord.word.text, lemmas: [] }}
          extractPhrases={!!selectedWord.rangeBounds && !selectedWord.savedPhrase}
          contextHighlightRange={selectedWord.word.focus}
          l1Code={l1.code} l2Code={l2.code}
          context={{ ...webPdfRegionContext(pageContext,selectedWord.rangeBounds??[selectedWord.word.bounds]), form: selectedWord.word.text, text: selectedWord.word.sentence }}
          position={selectedWord.anchor}
          readerTranslation={pageContextTranslation}
          loadReaderTranslation={loadPageContext}
          onClose={() => setWordSelection(null)}
        />
      )}
      {(original || !ocrFailure || !!converted) && <ViewSwitch overlayShown={overlayShown} revealOverlay={revealOverlay} chromeVisible={chromeVisible} pdf original={original} toggle={toggleOriginal} chromeInset={chromeInset} />}
      {!original && !converting && ocrFailure && converted && (
        <TextRecognitionFailure compact reader="pdf" reason={online ? ocrFailure : 'offline'}
          onRetry={() => void openPage(currentPage, { fresh: true })} onShowOriginal={toggleOriginal} />
      )}
      {original ? (
        <OriginalView
          onRasterLoad={onSourceRender && previewUrl ? failed => {
            if (failed) setPreviewFailed(true);
            else setLoadedSource(previewUrl);
          } : undefined}
          src={previewUrl ?? thumbs[currentPage] ?? null}
          pagePreview={pagePreview}
          alt={t('msg.pdf_page', { page: String(currentPage) })}
          failed={previewFailed}
          page={currentPage}
          total={pageCount}
          select={openPage}
          keyboardPaging={!tocOpen && !selectedWord}
          resolveImageTap={resolveImageTap}
          renderZoomRaster={renderZoomRaster}
          selectedWord={selectedWord ? selectedWord.word.bounds : undefined}
          selectedRange={activeRange?.rangeBounds ?? selectedWord?.rangeBounds}
          savedWordBounds={savedMatches?.bounds} savedGlosses={savedGlosses} pdfOverlayOffsets={l2Settings.display.pdfOverlay}
          beginImageSelection={activeWordMap?.words.length ? beginImageSelection : undefined}
          clearImageSelection={clearRange}
          chrome={chromeVisible} overlayShown={overlayShown}
          carousel={chromeVisible ? pageCarousel : null}
          contents={() => setTocOpen(true)}
        />
      ) : (
        <PaginatedReader
          onSourceRender={sourceMatch ? onSourceRender : undefined}
              playback={playback}
              prepareSpeechPage={async page => !!(await loadPage(page, false)).trim()}
              sourceNextPageFirstSentences={sourceNextPageFirstSentences}
              source={{ page: currentPage, totalPages: pageCount, select: openPage }}
              blocks={converted?.blocks ?? []}
              location={sourceMatch?.page===currentPage?{blockIndex:sourceMatch.blockIndex,offset:sourceMatch.start}:undefined}
              jumpNonce={sourceMatch?1:undefined}
              text={converted?.md}
              pendingContent={!converted ? (ocrFailure && !converting
                ? <TextRecognitionFailure reader="pdf" reason={online ? ocrFailure : 'offline'}
                    onRetry={() => void openPage(currentPage)} onShowOriginal={toggleOriginal} />
                : <div role="status" className="flex min-h-full flex-1 items-center justify-center gap-2">
                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                    <span className="text-sm text-muted-foreground">{t('msg.recognizing_text')}</span>
                  </div>) : undefined}
              l1={l1}
              l2={l2}
              ctx={pageContext}
              onLemmatize={onLemmatize}
              onPageTranslate={translateTextView}
              measureNonce={measureNonce}
              onOpenToc={() => setTocOpen(true)}
              bottomPanel={chromeVisible ? pageCarousel : null}
              onReRecognize={fixedLayout?.pages[currentPage - 1]?.embeddedText ? undefined : () => void reRecognizePage()}
              reRecognizeDisabled={
                converting || !online || reRecognizeUsed === null || reRecognizeUsed >= OCR_RERECOGNIZE_LIMIT
              }
              immersive
              immersiveReserve={{
                ...immersiveReserve,
                bottom: 41 + CAROUSEL_HEIGHT,
              }}
              chromeVisible={chromeVisible}
              topOverlay={(
                <span className="max-w-[85%] truncate text-xs text-muted-foreground">
                  {fileName}
                </span>
              )}
              pageInfoOverlay={(page, total) => (
                <span className="text-xs text-muted-foreground">{page} / {total}</span>
              )}
              contentClassName="[&_h1]:text-2xl [&_h1]:font-bold [&_h1]:mt-0 [&_h1]:mb-0
                [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:mt-0 [&_h2]:mb-0
                [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:mt-0 [&_h3]:mb-0
                [&_p]:mb-0 [&_p]:leading-relaxed
                [&_ul]:list-disc [&_ul]:ml-6 [&_ul]:mb-0
                [&_ol]:list-decimal [&_ol]:ml-6 [&_ol]:mb-0
                [&_li]:mb-0 [&_li]:leading-relaxed
                [&_blockquote]:border-l-4 [&_blockquote]:border-muted [&_blockquote]:pl-4 [&_blockquote]:italic [&_blockquote]:text-muted-foreground [&_blockquote]:mb-0
                [&_img]:max-w-full [&_img]:max-h-[var(--reader-page-height)] [&_img]:w-auto [&_img]:h-auto [&_img]:object-contain [&_img]:rounded-lg [&_img]:my-4
                [&_a]:text-primary [&_a]:underline [&_a]:hover:no-underline
                [&_code]:bg-muted [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded [&_code]:text-sm [&_code]:font-mono
                [&_pre]:bg-muted [&_pre]:p-4 [&_pre]:rounded-lg [&_pre]:overflow-x-auto [&_pre]:mb-0"
              renderBlock={renderBlock}
              renderMeasureBlock={renderMeasureBlock}
        />
      )}

      {/* TOC dialog — the PDF outline */}
      <Dialog open={tocOpen} onOpenChange={setTocOpen}>
        <DialogContent className="flex max-h-[80vh] flex-col sm:max-w-md z-[70]" overlayClassName="z-[70]">
          <DialogHeader>
            <DialogTitle>{t('action.contents')}</DialogTitle>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ul className="space-y-0.5">
              {flatOutline.map((item, i) => (
                <li key={i} style={{ paddingLeft: 8 + item.depth * 14 }}>
                  <button
                    onClick={() => {
                      setTocOpen(false);
                      void openPage(item.page);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm text-foreground transition-colors hover:bg-muted"
                  >
                    <span className="min-w-0 flex-1 truncate">{item.title}</span>
                    {outline.length > 0 && <span className="text-xs text-muted-foreground">{item.page}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
