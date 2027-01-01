import type {ReaderMediaMetadata} from '@/lib/reader-media-coordinator';
import { bookSource, findSavedQuote } from '@/lib/saved-source-navigation';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  Image,
  Modal,
  Platform,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { BookOpen, Copy, Square, Volume2, X } from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';
import { usePdfSavedWordMarks } from '@/hooks/use-pdf-saved-word-marks';
import { useSpeech } from '@/hooks/use-speech';
import { useReaderPlayback, readerSpeechEmbeddedNextPage } from '@langplayer/utils';
import { PDF_BASE_LONG_EDGE, PDF_SHARP_LONG_EDGE } from '@/lib/pdf-zoom-raster';
import type { PdfTouchSelection } from './ZoomableImage';
import { Pressable } from '@/components/ui/pressable';
import { PaginatedReader } from '@/components/reader/PaginatedReader';
import { OriginalView, ViewSwitch } from '@/components/reader/OriginalView';
import { TextRecognitionError } from '@/components/reader/TextRecognitionError';
import { useEffectiveOffline } from '@/contexts/SyncStatusContext';
import { isRecognitionOffline } from '@/lib/reader-recognition-state';

import { useEpubPagination } from '@/hooks/use-epub-pagination';
import type { FixedLayoutArchive } from '@langplayer/utils';
import { useFixedLayoutRaster } from '@/hooks/use-fixed-layout-raster';
import { fixedRailVisiblePages, type FixedRasterPurpose } from '@/lib/fixed-raster-priority';
import type { PdfRenderOptions } from '../../modules/pdf-render/src';
import { usePdfCleanText } from '@/hooks/use-pdf-clean-text';
import { parsePdfCleanText } from '@/lib/pdf-clean-text-state';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { canLookupPdfWord, canSelectPdfRange, lookupPdfWord, ocrPdfPage, renderPdfPage, selectPdfRange, type PdfEmbeddedRange, type PdfEmbeddedWord, type PdfOutlineNode } from '@/lib/pdf-reader';
import { DictionaryPopup } from '@/components/dictionary/DictionaryPopup';
import { suppressReaderTap } from '@/lib/reader-tap-guard';
import { pdfSavedPhraseAt } from '@/lib/pdf-saved-word-spans';
import { pdfSpanContext, pdfWordContext, resolvePdfWordTap, type PdfViewPoint } from '@/lib/pdf-page-hit';
import {
  consumePdfReRecognize,
  getPdfReRecognizeCount,
} from '@/lib/ocr-rerecognize-store';
import { useIsFocused } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import { schedulePdfNeighbors, OCR_RERECOGNIZE_LIMIT } from '@langplayer/shared';
import { log } from '@/lib/logger';
import { normalizePdfKangxiRadicals } from '@langplayer/utils';
import { ICON_MUTED } from '@/lib/theme-colors';

/**
 * Mobile PDF reader (SPEC-089 § Mobile implementation, ADR-0061).
 *
 * Embedded in the EPUB reader exactly like web: a `format: 'pdf'` shelf entry
 * opens in Page View at the saved source page, defaulting to page 1. Show Text
 * converts the page on demand. The bottom thumbnail carousel and the TOC sheet
 * are available in either view.
 *
 * Deliberate differences from web's `pdf-reader-panel.tsx`:
 *   - a failed page conversion is an error state with Retry, never web's silent
 *     blank page (the image reader's behaviour is the model here);
 *   - thumbnails are lazily rendered files (`file://`), never base64 data URLs;
 *   - one native document handle stays open for the whole session, so
 *     re-reading a page does not re-parse the file.
 */
export interface PdfReaderPanelProps {
  /** `file://` URI of the stored PDF. */
  uri: string;
  fixedLayout?: FixedLayoutArchive;
  fileName: string;
  /** Actual book title for an illustrated EPUB; never a page/chapter label. */
  sourceTitle?:string;
  mediaMetadata?:ReaderMediaMetadata;
  /** Stable book key for the local Re-recognize budget ("<bookId>:<page>"). */
  sourceId: string;
  sourceSha256?: string;
  sourceLocal?: {localId:string;deviceScope:string};
  pageCount: number;
  outline: PdfOutlineNode[];
  /** Page to open (1-based) — the stored resume point (SPEC-089). */
  initialPage?: number;
  sourceQuote?: string;
  sourcePageHint?: number;
  onSourceRender?: (failed: boolean) => void;
  /** Called after a page opens, so the shelf remembers it. */
  onPageChange?: (page: number) => void;
  onOriginalChange: (original: boolean) => void;
  overlayShown: boolean;
  overlayOpacity: React.ComponentProps<typeof ViewSwitch>['overlayOpacity'];
  /** Immersive chrome state owned by the enclosing EPUB reader screen. */
  chromeVisible: boolean;
  /** Same horizontal inset as the enclosing reader's Close control. */
  chromeInset: number;
  chromeShift: React.ComponentProps<typeof ViewSwitch>['chromeShift'];
  onToggleChrome: () => void;
  /** Constant top/bottom strips reserved by the enclosing reader screen. */
  immersiveReserve: { top: number; bottom: number };
}

interface FlatOutlineItem {
  title: string;
  page: number;
  depth: number;
}

/** Thumbnail long edge — web renders at 0.5× scale (SPEC-089 § Architecture). */
const THUMB_MAX_DIM = 320;
/** Full-size preview long edge (web uses 1.5×; this matches the OCR page). */
/** How many thumbnails to render before the user scrolls the rail. */
const THUMB_EAGER_COUNT = 8;
/** Page-thumbnails carousel geometry (above the bottom bar). */
const CAROUSEL_HEIGHT = 112;
const CAROUSEL_THUMB_WIDTH = 72;
const CAROUSEL_THUMB_HEIGHT = 96;
const CAROUSEL_THUMB_GAP = 8;

export function PdfReaderPanel({
  uri,
  fixedLayout,
  fileName,
  sourceTitle, mediaMetadata,
  sourceId,
  sourceSha256,
  sourceLocal,
  pageCount,
  outline,
  initialPage = 1,
  sourceQuote, sourcePageHint, onSourceRender,
  onPageChange,
  onOriginalChange,
  overlayShown,
  overlayOpacity,
  chromeVisible,
  chromeInset,
  chromeShift,
  onToggleChrome,
  immersiveReserve,
}: PdfReaderPanelProps) {
  const t = useT();
  const { l1Lang, l2Lang } = useLanguage();
  const { display, getL2, updateL2, tokenizedText } = useSettingsContext();
  const { isMd } = useResponsive();
  const offline = useEffectiveOffline();
  const rail = useRef<FlatList<number>>(null);
  const raster = useFixedLayoutRaster(fixedLayout);
  const renderSource = useCallback((page: number, options: PdfRenderOptions, purpose: FixedRasterPurpose = 'recognition') => fixedLayout ? raster.render(page, options, purpose) : renderPdfPage(uri, page, options), [fixedLayout, raster.render, uri]);

  const showTranslation = getL2(l2Lang.code).display.translation;

  /** The page being read and its converted markdown. */
  const [currentPage, setCurrentPage] = useState(initialPage);
  const documentKey = JSON.stringify([uri, sourceId]);
  const recognizePage = useCallback((page: number, fresh: boolean) =>
    Promise.resolve(fixedLayout?.pages[page - 1]?.embeddedText || ocrPdfPage(uri, page, { digest: sourceId, fresh, ...(fixedLayout ? {renderSource} : {}) })), [uri, sourceId, fixedLayout, renderSource]);
  const {
    text: cleanText, converting, failure: ocrFailure, load: loadCleanText,
    cancelPending, setOfflineFailure,
  } = usePdfCleanText(documentKey, currentPage, recognizePage);
  const md = cleanText?.markdown ?? '';
  // These fields are emitted by the legacy CSS spread parser, not the
  // ordinary PDF or reflowable EPUB paths. Restrict the visibility fix here.
  const legacyIllustratedLayout=useMemo(()=>!!fixedLayout?.pages.some(p=>!!p.embeddedText||!!p.textLayers?.length),[fixedLayout]);
  /** Forced Re-recognize attempts used for the current page on this device. */
  const [reRecognizeUsed, setReRecognizeUsed] = useState<number | null>(null);
  const reRecognizeInFlight = useRef(false);
  /** page → rendered thumbnail file URI. */
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const thumbsRef = useRef<Record<number, string>>({});
  const renderingRef = useRef<Set<number>>(new Set());
  const [tocOpen, setTocOpen] = useState(false);
  const [original, setOriginal] = useState(true);
  const [sourceHighlight,setSourceHighlight]=useState<{blockIndex:number;start:number;end:number}|null>(null);
  const sourceStarted=useRef(false);
  const sourceLocated=useRef(false);
  useEffect(()=>{
    if(!sourceQuote||sourceStarted.current)return;
    sourceStarted.current=true;
    if(!sourcePageHint||!Number.isInteger(sourcePageHint)||sourcePageHint<1||sourcePageHint>pageCount){ Alert.alert(t('msg.saved_source_quote_not_found'));return; }
    // An actual PDF is located successfully by its saved physical page alone.
    // Show the original document instead of forcing OCR or quote matching.
    if(!fixedLayout){sourceLocated.current=true;setCurrentPage(sourcePageHint);setOriginal(true);return;}
    // Fixed-layout EPUB still locates its quote with this single page's text.
    setCurrentPage(sourcePageHint);setOriginal(false);void loadCleanText(sourcePageHint);
  },[sourceQuote,sourcePageHint,pageCount,fixedLayout,loadCleanText,t]);
  useEffect(()=>{
    if(!fixedLayout||!sourceQuote||sourceLocated.current||currentPage!==sourcePageHint)return;
    if(cleanText){ sourceLocated.current=true; const match=findSavedQuote(cleanText.blocks,sourceQuote);setSourceHighlight(match);if(!match)Alert.alert(t('msg.saved_source_quote_not_found')); }
    else if(ocrFailure){sourceLocated.current=true;Alert.alert(t('msg.saved_source_quote_not_found'));}
  },[fixedLayout,sourceQuote,sourcePageHint,currentPage,cleanText,ocrFailure,t]);
  useEffect(() => onOriginalChange(original), [onOriginalChange, original]);
  const previewPage = original ? currentPage : null;
  useEffect(() => { if (fixedLayout) raster.cancelObsoleteVisuals(previewPage); }, [fixedLayout, previewPage, raster.cancelObsoleteVisuals]);
  const pdfQuickGlossPlatform = Platform.OS === 'android' || (Platform.OS === 'ios' && Platform.isPad);
  const quickGlossL1 = pdfQuickGlossPlatform && tokenizedText.quickGloss ? l1Lang.code : undefined;
  const pdfOverlayOffsets = getL2(l2Lang.code).display.pdfOverlay;
  const savedWordMarks = usePdfSavedWordMarks(uri, fixedLayout ? null : previewPage, l2Lang.code, quickGlossL1, !offline, pdfOverlayOffsets?.mode);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [previewRaster, setPreviewRaster] = useState<{ document: string; page: number; file: string } | null>(null);
  const previewUri = previewRaster?.document === uri && previewRaster.page === previewPage ? previewRaster.file : null;
  const renderSharpPage = useCallback(async () => {
    const page = await renderSource(currentPage, { maxDimension: PDF_SHARP_LONG_EDGE, format: 'jpeg', quality: 92 }, 'zoom');
    return page.uri;
  }, [renderSource, currentPage]);
  const beforePreview = thumbs[currentPage - 1];
  const afterPreview = thumbs[currentPage + 1];
  const pagePreview = useMemo(() => ({
    before: beforePreview, after: afterPreview, canPrev: currentPage > 1, canNext: currentPage < pageCount,
  }), [beforePreview, afterPreview, currentPage, pageCount]);

  const sourceIndex = currentPage - 1;
  const selectSource = (index: number) => {
    if (index < 0 || index >= pageCount || index === sourceIndex) return;
    void openPage(index + 1);
  };
  const pagination = useEpubPagination({
    text: md,
    l1Code: l1Lang.code,
    l2Code: l2Lang.code,
    showTranslation,
    translationSplit: display.translationSplit,
    resetKey: JSON.stringify([sourceId, currentPage, cleanText?.revision ?? 0]),
    preParsedBlocks: cleanText?.blocks ?? null,
    singlePage: true,
  });

  const nextPageFirstSentences = useMemo(() => original || !cleanText || converting
    ? undefined
    : readerSpeechEmbeddedNextPage(fixedLayout?.pages, currentPage,
        text => parsePdfCleanText(documentKey, currentPage + 1, text).blocks),
    [original, cleanText, converting, fixedLayout, currentPage, documentKey]);

  // ── Thumbnails ──
  const renderThumb = useCallback(async (page: number) => {
    if (thumbsRef.current[page] || renderingRef.current.has(page)) return;
    renderingRef.current.add(page);
    try {
      const rendered = await renderSource(page, {
        maxDimension: THUMB_MAX_DIM,
        format: 'jpeg',
        quality: 70,
      }, 'thumbnail');
      thumbsRef.current = { ...thumbsRef.current, [page]: rendered.uri };
      setThumbs(thumbsRef.current);
    } catch (err) {
      // A thumbnail that cannot render keeps showing its page number; that is
      // not worth an error state, but it must be visible in the logs.
      if ((err as Error)?.message !== 'Illustrated page superseded') log(`[pdf] thumbnail failed page=${page}: ${(err as Error)?.message ?? err}`);
    } finally {
      renderingRef.current.delete(page);
    }
  }, [renderSource]);

  // Pre-render the first few so the rail is not empty on open.
  useEffect(() => {
    if (fixedLayout) return;
    for (let page = 1; page <= Math.min(pageCount, THUMB_EAGER_COUNT); page += 1) {
      void renderThumb(page);
    }
  }, [pageCount, renderThumb, fixedLayout]);

  // ── Page conversion ──
  const openPage = useCallback(async (page: number, opts?: { fresh?: boolean; text?: boolean }) => {
    if (__DEV__ && fixedLayout) log('[fixed-reader-diag] openPage', {page,currentPage,pageCount,original});
    if (page < 1 || page > pageCount) return;
    if (original && !opts?.text) {
      if (currentPage === page) return;
      cancelPending();
      setPreviewRaster(null);
      setPreviewFailed(false);
      setCurrentPage(page);
      onPageChange?.(page);
      return;
    }
    setCurrentPage(page);
    // Persist the resume point when chosen, not after recognition finishes.
    onPageChange?.(page);
    await loadCleanText(page, !!opts?.fresh);
  }, [pageCount, onPageChange, original, currentPage, cancelPending, loadCleanText, fixedLayout]);

  const { user } = useAuth();
  const focused = useIsFocused();
  const [wordHit, setWordHit] = useState<(PdfEmbeddedWord & { page: number; uri: string }) | null>(null);
  const wordLookup = useRef(0);
  type PageRange = PdfEmbeddedRange & { points: [PdfViewPoint, PdfViewPoint]; page: number; uri: string; ready: boolean };
  const [touchRange, setTouchRange] = useState<PageRange | null>(null);
  const [phraseLookup, setPhraseLookup] = useState<(PdfEmbeddedRange & { page: number; uri: string; end?: number }) | null>(null);
  const rangeRequest = useRef(0);
  const lastRangeMove = useRef(0);
  const { speak, stop, isSpeaking } = useSpeech(undefined,true);
  const playback = useReaderPlayback(speak, stop, l2Lang.code);
  const closePlayback = playback.close;
  useEffect(() => { if (original || !focused || ocrFailure) closePlayback(); }, [original, focused, ocrFailure, closePlayback]);
  useEffect(() => () => closePlayback(), [documentKey, closePlayback]);
  const selectedRange = focused && original && touchRange?.uri === uri && touchRange.page === currentPage ? touchRange : null;
  const selectedRangeRef = useRef(selectedRange);
  selectedRangeRef.current = selectedRange;
  const selectedPhrase = focused && original && phraseLookup?.uri === uri && phraseLookup.page === currentPage ? phraseLookup : null;
  const handleRangeSelection = useCallback<PdfTouchSelection>((first, last, phase) => {
    if (!focused || !original) return;
    if (phase === 'begin') {
      setTouchRange(null);
      setWordHit(null);
      setPhraseLookup(null);
      wordLookup.current += 1;
    }
    const now = Date.now();
    if (phase === 'move' && now - lastRangeMove.current < 80) return;
    lastRangeMove.current = now;
    const request = ++rangeRequest.current;
    const isFinal = phase === 'end';
    void selectPdfRange(uri, currentPage, first, last).then(range => {
      if (request !== rangeRequest.current) return;
      if (range) setTouchRange({ ...range, ready: isFinal, points: [first, last], page: currentPage, uri });
      else if (isFinal) setTouchRange(previous => previous ? { ...previous, ready: true } : null);
    }).catch(() => {
      if (isFinal && request === rangeRequest.current) setTouchRange(previous => previous ? { ...previous, ready: true } : null);
    });
  }, [currentPage, focused, original, uri]);
  useLayoutEffect(() => {
    setWordHit(null);
    setTouchRange(null);
    setPhraseLookup(null);
    return () => { wordLookup.current += 1; rangeRequest.current += 1; };
  }, [uri, currentPage, original, focused]);
  const selectedWord = focused && original && wordHit?.uri === uri && wordHit.page === currentPage ? wordHit : null;
  const handlePageTap = useCallback((point: PdfViewPoint | null) => {
    if (__DEV__ && fixedLayout) log('[fixed-reader-diag] page tap', {currentPage,focused,point:!!point});
    if (!focused) {
      log(`[pdf] tap ignored page=${currentPage} focused=false`);
      return;
    }
    rangeRequest.current += 1;
    if (selectedRangeRef.current) {
      setTouchRange(null);
      return;
    }
    const request = ++wordLookup.current;
    const savedPhrase = point && savedWordMarks && pdfSavedPhraseAt(savedWordMarks.phrases, point);
    if (savedPhrase) {
      setWordHit(null);
      setPhraseLookup({ ...savedPhrase, page: currentPage, uri });
      return;
    }
    if (fixedLayout || !point || !canLookupPdfWord()) {
      setWordHit(null);
      setPhraseLookup(null);
      onToggleChrome();
      return;
    }
    void resolvePdfWordTap(point, () => lookupPdfWord(uri, currentPage, point)).then(hit => {
      if (request !== wordLookup.current) return;
      log(`[pdf] word tap page=${currentPage} platform=${Platform.OS} tablet=${Platform.OS === 'ios' && Platform.isPad} hit=${!!hit}`);
      if (hit) setWordHit({ ...hit, page: currentPage, uri });
      else {
        setWordHit(null);
        setPhraseLookup(null);
        onToggleChrome();
      }
    });
  }, [currentPage, focused, onToggleChrome, savedWordMarks, uri, fixedLayout]);

  useEffect(() => {
    if (fixedLayout || offline || original || !focused || !user || !currentPage || converting || !md.trim()) return;
    return schedulePdfNeighbors(sourceId, currentPage, pageCount,
      () => AppState.currentState === 'active' && !isRecognitionOffline(),
      (page, background) => ocrPdfPage(uri, page, { digest: sourceId, background }));
  }, [offline, original, focused, user, currentPage, converting, md, sourceId, pageCount, uri, fixedLayout]);

  // Load the local per-book/per-page Re-recognize budget when the page changes.
  useEffect(() => {
    if (!currentPage) {
      setReRecognizeUsed(0);
      return;
    }
    let cancelled = false;
    setReRecognizeUsed(null);
    void getPdfReRecognizeCount(sourceId, currentPage).then((used) => {
      if (!cancelled) setReRecognizeUsed(used);
    });
    return () => { cancelled = true; };
  }, [sourceId, currentPage]);

  const reRecognizePage = useCallback(async () => {
    if (fixedLayout?.pages[currentPage - 1]?.embeddedText || !currentPage || converting || reRecognizeInFlight.current) return;
    const used = reRecognizeUsed ?? 0;
    if (used >= OCR_RERECOGNIZE_LIMIT) return;
    if (isRecognitionOffline()) {
      setOfflineFailure(currentPage);
      return;
    }
    reRecognizeInFlight.current = true;
    try {
      const res = await consumePdfReRecognize(sourceId, currentPage);
      setReRecognizeUsed(res.used);
      if (!res.allowed) {
        log(`[pdf] re-recognize blocked page=${currentPage} used=${res.used}`);
        return;
      }
      log(`[pdf] re-recognize page=${currentPage} used=${res.used}/${OCR_RERECOGNIZE_LIMIT}`);
      await openPage(currentPage, { fresh: true });
    } finally {
      reRecognizeInFlight.current = false;
    }
  }, [currentPage, converting, reRecognizeUsed, sourceId, openPage, setOfflineFailure, fixedLayout]);

  // Keep the previous OCR result while browsing scans. Only convert a
  // different source when returning to text.
  const toggleOriginal = () => {
    if (original && currentPage && !cleanText && !converting) {
      void openPage(currentPage, { text: true, fresh: ocrFailure?.freshRetry });
    }
    setOriginal(!original);
  };

  useEffect(() => {
    if (!onSourceRender) return;
    if (sourcePageHint && Number.isInteger(sourcePageHint) && sourcePageHint > 0 &&
        sourcePageHint <= pageCount && currentPage !== sourcePageHint) return;
    if (original ? !previewFailed : !ocrFailure && (!cleanText || !pagination.hasMeasured)) return;
    onSourceRender(original ? previewFailed : !!ocrFailure);
  }, [onSourceRender, sourcePageHint, pageCount, currentPage, original, previewUri, previewFailed, ocrFailure, cleanText, pagination.hasMeasured]);

  // Reuse the carousel thumbnail cache for the immediate drag previews.
  useEffect(() => {
    if (previewPage === null || (fixedLayout && !previewUri && !previewFailed)) return;
    for (const page of fixedLayout ? [previewPage - 1, previewPage + 1, previewPage] : [previewPage - 1, previewPage, previewPage + 1]) {
      if (page >= 1 && page <= pageCount) void renderThumb(page);
    }
  }, [previewPage, pageCount, renderThumb, fixedLayout, previewUri, previewFailed]);

  // ── Full-size original page ──
  useEffect(() => {
    setPreviewFailed(false);
    if (previewPage === null) {
      setPreviewRaster(null);
      return;
    }
    let cancelled = false;
    void renderSource(previewPage, { maxDimension: PDF_BASE_LONG_EDGE, format: 'jpeg', quality: 85 }, 'preview')
      .then((rendered) => {
        if (!cancelled) setPreviewRaster({ document: uri, page: previewPage, file: rendered.uri });
      })
      .catch((err) => {
        if (!cancelled) {setPreviewFailed(true);
          log(`[LP Mobile] [pdf] preview failed page=${previewPage}: ${(err as Error)?.message ?? err}`);}
      });
    return () => {
      cancelled = true;
    };
  }, [previewPage, uri, renderSource]);

  const flatOutline = useMemo(() => {
    const out: FlatOutlineItem[] = [];
    const walk = (items: PdfOutlineNode[], depth: number) => {
      for (const item of items) {
        out.push({ title: item.title, page: item.page, depth });
        if (item.children?.length) walk(item.children, depth + 1);
      }
    };
    walk(outline, 0);
    return out.length ? out : Array.from({ length: pageCount }, (_, i) => ({
      title: t('msg.pdf_page', { page: String(i + 1) }), page: i + 1, depth: 0,
    }));
  }, [outline, pageCount, t]);

  const { width: windowWidth } = useWindowDimensions();
  const thumbWidth = fixedLayout?.pages.some(p => (p.width ?? 0) > (p.height ?? 0)) ? 150 : CAROUSEL_THUMB_WIDTH;
  const stride = thumbWidth + CAROUSEL_THUMB_GAP;
  const thumbnailOffset = useCallback((width: number) => {
    const middle = 16 + (currentPage - 1) * stride + thumbWidth / 2;
    return Math.max(0, Math.min(middle - width / 2, 32 + pageCount * stride - width));
  }, [currentPage, pageCount, stride, thumbWidth]);
  // Seed the native scroll position, then correct against the measured width.
  const centerPage = useCallback((width: number) => {
    if (!currentPage || !width || !chromeVisible) return;
    rail.current?.scrollToOffset({ offset: thumbnailOffset(width), animated: false });
  }, [currentPage, chromeVisible, thumbnailOffset]);
  const railWidth = useRef(0);
  useEffect(() => { centerPage(railWidth.current); }, [centerPage]);

  const renderThumbItem = useCallback(({ item }: { item: number }) => {
    const isCurrent = item === currentPage;
    return (
      <Pressable
        onPress={() => {
          // Tapping the page already being read opens its full-size preview;
          // a different page is read (web parity).
          if (!isCurrent) void openPage(item);
          else if (!original) { setOriginal(true); onToggleChrome(); }
        }}
        onLayout={fixedLayout ? undefined : () => void renderThumb(item)}
        className={`overflow-hidden rounded-lg border-2 ${
          isCurrent ? 'border-primary' : 'border-border'
        }`}
        style={{ width: thumbWidth, height: CAROUSEL_THUMB_HEIGHT, marginRight: CAROUSEL_THUMB_GAP }}
        accessibilityRole="button"
        accessibilityLabel={t('msg.pdf_page', { page: String(item) })}
        accessibilityState={{ selected: isCurrent }}
      >
        {thumbs[item] ? (
          <Image source={{ uri: thumbs[item] }} style={{ width: '100%', height: '100%' }} resizeMode={fixedLayout ? "contain" : "cover"} />
        ) : (
          <View className="h-full w-full items-center justify-center bg-muted">
            <Text className="text-xs text-muted-foreground">{item}</Text>
          </View>
        )}
      </Pressable>
    );
  }, [original, currentPage, onToggleChrome, openPage, renderThumb, t, thumbs, fixedLayout, thumbWidth]);

  const pages = useMemo(
    () => Array.from({ length: Math.max(1, pageCount) }, (_, index) => index + 1),
    [pageCount],
  );

  // The illustrated worker must not render every FlatList cell merely
  // because virtualization mounted it offscreen. Calculate the actual
  // visible source-page positions from the measured rail and scroll offset.
  const railVisiblePages = useRef<number[]>([]);
  const updateFixedRail = useCallback((offset:number,width:number)=>{
    if (!fixedLayout || !chromeVisible || width<=0) return;
    const visible=fixedRailVisiblePages(offset,width,stride,pageCount);
    if (visible.join(',')===railVisiblePages.current.join(',')) return;
    railVisiblePages.current=visible;
    raster.retainThumbnails([currentPage-1,currentPage,currentPage+1,...visible]);
    for(const page of visible) void renderThumb(page);
  },[fixedLayout,chromeVisible,stride,pageCount,currentPage,raster.retainThumbnails,renderThumb]);
  useEffect(()=>{
    if (!fixedLayout) return;
    if (!chromeVisible) railVisiblePages.current=[];
    else if(railWidth.current>0) updateFixedRail(thumbnailOffset(railWidth.current),railWidth.current);
    raster.retainThumbnails([currentPage-1,currentPage,currentPage+1,...railVisiblePages.current]);
  },[fixedLayout, chromeVisible, currentPage, raster.retainThumbnails,updateFixedRail,thumbnailOffset]);

  // The thumbnail strip is part of the full toolbar in both PDF views.
  const pageCarousel = (
    <View className="border-t border-border bg-background" style={{ height: CAROUSEL_HEIGHT }}>
      <FlatList
        ref={rail}
        onLayout={e => {
          railWidth.current = e.nativeEvent.layout.width;
          centerPage(railWidth.current);
          updateFixedRail(thumbnailOffset(railWidth.current),railWidth.current);
        }}
        onScroll={fixedLayout ? (event=>updateFixedRail(event.nativeEvent.contentOffset.x,event.nativeEvent.layoutMeasurement.width)) : undefined}
        scrollEventThrottle={32}
        horizontal
        data={pages}
        keyExtractor={(page) => String(page)}
        renderItem={renderThumbItem}
        getItemLayout={(_, index) => ({
          index,
          length: stride,
          offset: stride * index,
        })}
        contentContainerStyle={{
          paddingHorizontal: 16,
          alignItems: 'center',
        }}
        showsHorizontalScrollIndicator={false}
        contentOffset={{ x: thumbnailOffset(railWidth.current || windowWidth), y: 0 }}
        initialScrollIndex={Math.floor(thumbnailOffset(railWidth.current || windowWidth) / stride)}
        initialNumToRender={Math.max(THUMB_EAGER_COUNT, Math.ceil(windowWidth / stride) + 1)}
        windowSize={5}
      />
    </View>
  );

  const body = (() => {
    if (original) {
      return (
        <OriginalView
          onRasterLoad={previewUri ? onSourceRender : undefined}
          src={previewUri ?? thumbs[currentPage] ?? null}
          renderSharpPage={previewUri ? renderSharpPage : undefined}
          pagePreview={pagePreview}
          alt={t('msg.pdf_page', { page: String(currentPage) })}
          failed={previewFailed}
          page={currentPage}
          total={pageCount}
          select={openPage}
          chrome={chromeVisible} overlayShown={overlayShown} overlayOpacity={overlayOpacity}
          toggleChrome={onToggleChrome}
          onPageTap={handlePageTap} wordHighlight={selectedWord?.bounds} savedWordMarks={savedWordMarks?.boxes} savedGlosses={savedWordMarks?.glosses} pdfOverlayOffsets={pdfOverlayOffsets}
          onRangeSelection={!fixedLayout && canSelectPdfRange() ? handleRangeSelection : undefined}
          rangeHighlights={selectedRange?.bounds ?? selectedPhrase?.bounds}
          rangeHandles={selectedRange?.points}
          selectionMenu={selectedRange?.ready ? (
            <View className="max-w-full flex-row rounded-lg border border-border bg-card p-1" accessibilityRole="toolbar">
              {([
                ['action.copy', Copy, () => { void Clipboard.setStringAsync(selectedRange.phrase); }],
                ['action.read_aloud', isSpeaking ? Square : Volume2, () => isSpeaking ? stop() : speak(selectedRange.phrase, l2Lang.code)],
                ['action.look_up', BookOpen, () => { setPhraseLookup(selectedRange); setTouchRange(null); }],
              ] as const).map(([key, Icon, action]) => (
                <Pressable key={key} testID={'pdf-selection-' + key} onPress={action}
                  accessibilityRole="button" accessibilityLabel={t(key)}
                  className="min-h-11 min-w-14 shrink items-center justify-center gap-1 rounded-md px-3 py-1 active:bg-muted">
                  <Icon size={16} color={ICON_MUTED} />
                  <Text className="text-center text-xs text-foreground">{t(key)}</Text>
                </Pressable>
              ))}
            </View>
          ) : undefined}
          carousel={chromeVisible ? pageCarousel : null}
          contents={() => setTocOpen(true)}
        />
      );
    }
    const hasText = !!cleanText;
    const failure = ocrFailure?.kind ?? null;
    const retry = () => void openPage(currentPage, { text: true, fresh: ocrFailure?.freshRetry });
    // Do not render the previous page's blocks during the hook's effect commit.
    // A recognised result is published atomically with its parsed block array.
    const ready = !!cleanText && pagination.blocks === cleanText.blocks && pagination.hasMeasured;
    const pendingContent = !ready ? (
        <PdfTextPendingPage page={currentPage} pageCount={pageCount}
          select={page => { void openPage(page, { text: true }); }}>
          {failure && !hasText && !converting ? (
            <TextRecognitionError source="pdf" kind={failure} onRetry={retry} onOriginal={toggleOriginal} />
          ) : !hasText && !converting ? (
            <TextRecognitionError source="pdf" kind="failed" onRetry={retry} onOriginal={toggleOriginal} />
          ) : (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator size="large" color={ICON_MUTED} />
              <Text className="mt-3 text-sm text-muted-foreground">{t('msg.recognizing_text')}</Text>
            </View>
          )}
        </PdfTextPendingPage>
      ) : undefined;
    return (
      <View className="min-h-0 flex-1">
        <PaginatedReader
          mediaMetadata={mediaMetadata}
          playback={playback}
          pendingContent={pendingContent}
          prepareSpeechPage={async index => !!(await recognizePage(index + 1, false)).trim()}
          nextPageFirstSentences={nextPageFirstSentences}
          blocks={pagination.blocks}
          visibleBlocks={pagination.visibleBlocks}
          visibleStartIdx={pagination.visibleStartIdx}
          page={sourceIndex}
          totalPages={pageCount}
          hasMeasured={pagination.hasMeasured}
          loadingTokens={pagination.loadingTokens}
          tokenCache={pagination.tokenCache}
          blockTranslations={pagination.blockTranslations}
          translationIncomplete={pagination.translationIncomplete}
          onRetryTranslations={pagination.retryTranslations}
          isTranslating={pagination.isTranslating}
          prevPage={() => selectSource(sourceIndex - 1)}
          nextPage={() => selectSource(sourceIndex + 1)}
          goToPage={selectSource}
          handleMeasureBlock={pagination.handleMeasureBlock}
          onVisibleBlocksChange={pagination.onVisibleBlocksChange}
          illustratedSourceRevision={legacyIllustratedLayout?JSON.stringify([sourceId,currentPage,cleanText?.revision??0]):undefined}
          contentWidth={pagination.contentWidth}
          measureStart={pagination.measureStart}
          measureEnd={pagination.measureEnd}
          measureNonce={pagination.measureNonce}
          onViewportLayout={pagination.handleViewportLayout}
          hasPrev={sourceIndex > 0}
          hasNext={sourceIndex < pageCount - 1}
          flipping={pagination.flipping}
          measuring={pagination.measuring}
          l2Code={l2Lang.code}
          l1Code={l1Lang.code}
          showTranslation={showTranslation}
          onToggleTranslation={() => {
            const next = !showTranslation;
            updateL2(l2Lang.code, {
              display: { ...getL2(l2Lang.code).display, translation: next },
            });
          }}
          showTextActions
          translationSideBySide={isMd}
          selectionDictionary
          firstLineIndent
          onOpenToc={() => setTocOpen(true)}
          bottomPanel={chromeVisible ? pageCarousel : null}
          onReRecognize={fixedLayout?.pages[currentPage - 1]?.embeddedText ? undefined : () => void reRecognizePage()}
          reRecognizeDisabled={
            converting || reRecognizeUsed === null || reRecognizeUsed >= OCR_RERECOGNIZE_LIMIT
          }
          immersive
          immersiveReserve={{
            ...immersiveReserve,
            bottom: immersiveReserve.bottom - 21 + CAROUSEL_HEIGHT,
          }}
          chromeVisible={chromeVisible}
          onToggleChrome={onToggleChrome}
          topOverlay={(
            <Text className="max-w-[85%] text-xs text-muted-foreground" numberOfLines={1}>
              {fileName}
            </Text>
          )}
          pageInfoOverlay={(page, total) => (
            <Text className="text-xs text-muted-foreground">{page} / {total}</Text>
          )}
          highlight={currentPage===sourcePageHint?sourceHighlight:null}
          // Saved words carry the PDF name + page (web passes the file name as the
          // title; the page is what makes a PDF context useful later).
          ctx={{ readerKind: fixedLayout ? 'epub' : 'pdf', textTitle: `${fileName} — ${t('msg.pdf_page', { page: String(currentPage) })}`, source: bookSource(fixedLayout?'epub':'pdf',sourceTitle||fileName,sourceSha256,fileName,{kind:'page',page:currentPage},sourceLocal) }}
          textScale={1}
          t={t}
        />
        {ready && failure && <TextRecognitionError source="pdf" kind={failure} onRetry={retry} compact />}
      </View>
    );
  })();

  const phraseContext = selectedPhrase && (selectedPhrase.end !== undefined
    ? pdfSpanContext(selectedPhrase.text, selectedPhrase.offset, selectedPhrase.end, l2Lang.code)
    : pdfWordContext(selectedPhrase.text, selectedPhrase.phrase.trim().split(/\s+/u)[0] ?? '', selectedPhrase.offset, l2Lang.code));
  const wordContext = selectedWord && pdfWordContext(selectedWord.text, selectedWord.word, selectedWord.offset, l2Lang.code);
  return (
    <View className="flex-1">
      <View className="min-h-0 flex-1">{body}</View>
      {raster.worker}
      {selectedPhrase && (
        <DictionaryPopup visible word={normalizePdfKangxiRadicals(selectedPhrase.phrase)} extractPhrases={selectedPhrase.end === undefined}
          context={phraseContext?.text} contextHighlightRange={selectedPhrase.end !== undefined ? phraseContext?.range : undefined}
          ctx={{ readerKind: fixedLayout ? 'epub' : 'pdf', textTitle: `${fileName} — ${t('msg.pdf_page', { page: String(currentPage) })}`, source: bookSource(fixedLayout?'epub':'pdf',sourceTitle||fileName,sourceSha256,fileName,{kind:'page',page:currentPage},sourceLocal) }}
          onClose={() => { suppressReaderTap(); setPhraseLookup(null); }} />
      )}
      {selectedWord && (
        <DictionaryPopup visible word={normalizePdfKangxiRadicals(selectedWord.word)}
          context={wordContext?.text} contextHighlightRange={wordContext?.range}
          ctx={{ readerKind: fixedLayout ? 'epub' : 'pdf', textTitle: `${fileName} — ${t('msg.pdf_page', { page: String(currentPage) })}`, source: bookSource(fixedLayout?'epub':'pdf',sourceTitle||fileName,sourceSha256,fileName,{kind:'page',page:currentPage},sourceLocal) }}
          onClose={() => { suppressReaderTap(); wordLookup.current += 1; setWordHit(null); }} />
      )}
      <ViewSwitch overlayShown={overlayShown} overlayOpacity={overlayOpacity} chromeShift={chromeShift} pdf original={original} toggle={toggleOriginal} chromeInset={chromeInset} />

      <Modal
        visible={tocOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setTocOpen(false)}
      >
        <View className="flex-1 items-center justify-center bg-black/40 px-6">
          <View className="max-h-[80%] w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-lg">
            <View className="flex-row items-center justify-between border-b border-border px-4 py-3">
              <Text className="flex-1 text-base font-semibold text-foreground">{t('action.contents')}</Text>
              <Pressable
                onPress={() => setTocOpen(false)}
                className="rounded p-1 active:bg-muted"
                accessibilityRole="button"
                accessibilityLabel={t('action.close')}
              >
                <X size={18} color={ICON_MUTED} />
              </Pressable>
            </View>
            <ScrollView className="max-h-[70vh]">
              {flatOutline.map((item, index) => (
                <Pressable
                  key={`${item.page}-${index}`}
                  onPress={() => {
                    setTocOpen(false);
                    void openPage(item.page);
                  }}
                  className="flex-row items-center gap-2 py-2 pr-4 active:bg-muted"
                  style={{ paddingLeft: 16 + item.depth * 14 }}
                  accessibilityRole="button"
                >
                  <Text className="min-w-0 flex-1 text-sm text-foreground" numberOfLines={1}>
                    {item.title}
                  </Text>
                  {outline.length > 0 && <Text className="text-xs text-muted-foreground">{item.page}</Text>}
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

/** Keep page-turn gestures local even when no text blocks are mounted. The
 * normal PaginatedReader handles gestures once its exact page is renderable. */
function PdfTextPendingPage({ page, pageCount, select, children }: {
  page: number; pageCount: number; select: (page: number) => void; children: React.ReactNode;
}) {
  const gesture = Gesture.Pan()
    .enabled(pageCount > 1)
    .activeOffsetX([-15, 15])
    .failOffsetY([-40, 40])
    .runOnJS(true)
    .onEnd(event => {
      const direction = event.translationX < -64 || event.velocityX < -800 ? 1
        : event.translationX > 64 || event.velocityX > 800 ? -1 : 0;
      const target = page + direction;
      if (direction && target >= 1 && target <= pageCount) select(target);
    });
  return <GestureDetector gesture={gesture}>
    <View collapsable={false} className="flex-1">{children}</View>
  </GestureDetector>;
}
