import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Image,
  Modal,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RefreshCw, X } from 'lucide-react-native';
import { Pressable } from '@/components/ui/pressable';
import { PaginatedReader } from '@/components/reader/PaginatedReader';
import { Sidebar, useSidebar } from '@/components/ui/sidebar';
import { ZoomableImage } from '@/components/reader/ZoomableImage';
import { useEpubPagination } from '@/hooks/use-epub-pagination';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { ocrPdfPage, renderPdfPage, type PdfOutlineNode } from '@/lib/pdf-reader';
import {
  consumePdfReRecognize,
  getPdfReRecognizeCount,
} from '@/lib/ocr-rerecognize-store';
import { OCR_RERECOGNIZE_LIMIT } from '@langplayer/shared';
import { log } from '@/lib/logger';
import { ICON_MUTED } from '@/lib/theme-colors';

/**
 * Mobile PDF reader (SPEC-089 § Mobile implementation, ADR-0061).
 *
 * Embedded in the EPUB reader exactly like web: a `format: 'pdf'` shelf entry
 * opens straight onto page 1, read as tokenized text converted on demand by
 * DeepSeek Vision, with a collapsible right-side thumbnail sidebar and a TOC
 * sheet built from the PDF's own outline (PDFKit on iOS).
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
  fileName: string;
  /** Stable book key for the local Re-recognize budget ("<bookId>:<page>"). */
  sourceId: string;
  pageCount: number;
  outline: PdfOutlineNode[];
  /** Page to open (1-based) — the stored resume point (SPEC-089). */
  initialPage?: number;
  /** Called after a page opens, so the shelf remembers it. */
  onPageChange?: (page: number) => void;
  /** Immersive chrome state owned by the enclosing EPUB reader screen. */
  chromeVisible: boolean;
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
const PREVIEW_MAX_DIM = 1600;
/** How many thumbnails to render before the user scrolls the rail. */
const THUMB_EAGER_COUNT = 8;

export function PdfReaderPanel({
  uri,
  fileName,
  sourceId,
  pageCount,
  outline,
  initialPage = 1,
  onPageChange,
  chromeVisible,
  onToggleChrome,
  immersiveReserve,
}: PdfReaderPanelProps) {
  const t = useT();
  const { l1Lang, l2Lang } = useLanguage();
  const { display, getL2, updateL2 } = useSettingsContext();
  const { isMd } = useResponsive();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const sidebar = useSidebar();
  /** The sidebar is reader chrome: hidden while the chrome is off, restored
   *  with the toolbar. */
  const effectiveSidebarOpen = chromeVisible && sidebar.sidebarOpen;
  const effectiveMobileOpen = chromeVisible && sidebar.mobileOpen;
  const pendingPreview = useRef<number | null>(null);
  const rail = useRef<FlatList<number>>(null);
  const [railWidth, setRailWidth] = useState(0);

  const showTranslation = getL2(l2Lang.code).display.translation;

  /** The page being read and its converted markdown. */
  const [currentPage, setCurrentPage] = useState<number | null>(null);
  const [converting, setConverting] = useState(false);
  const [md, setMd] = useState('');
  const [ocrError, setOcrError] = useState<{ page: number; detail: string } | null>(null);
  /** Forced Re-recognize attempts used for the current page on this device. */
  const [reRecognizeUsed, setReRecognizeUsed] = useState<number | null>(null);
  const reRecognizeInFlight = useRef(false);
  /** page → rendered thumbnail file URI. */
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const thumbsRef = useRef<Record<number, string>>({});
  const renderingRef = useRef<Set<number>>(new Set());
  const [tocOpen, setTocOpen] = useState(false);
  const [previewPage, setPreviewPage] = useState<number | null>(null);
  const [previewUri, setPreviewUri] = useState<string | null>(null);

  const sourceIndex = (currentPage ?? 1) - 1;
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
    resetKey: currentPage !== null ? `pdf-${currentPage}` : null,
    singlePage: true,
  });

  // ── Thumbnails ──
  const renderThumb = useCallback(async (page: number) => {
    if (thumbsRef.current[page] || renderingRef.current.has(page)) return;
    renderingRef.current.add(page);
    try {
      const rendered = await renderPdfPage(uri, page, {
        maxDimension: THUMB_MAX_DIM,
        format: 'jpeg',
        quality: 70,
      });
      thumbsRef.current = { ...thumbsRef.current, [page]: rendered.uri };
      setThumbs(thumbsRef.current);
    } catch (err) {
      // A thumbnail that cannot render keeps showing its page number; that is
      // not worth an error state, but it must be visible in the logs.
      log(`[pdf] thumbnail failed page=${page}: ${(err as Error)?.message ?? err}`);
    } finally {
      renderingRef.current.delete(page);
    }
  }, [uri]);

  // Pre-render the first few so the rail is not empty on open.
  useEffect(() => {
    for (let page = 1; page <= Math.min(pageCount, THUMB_EAGER_COUNT); page += 1) {
      void renderThumb(page);
    }
  }, [pageCount, renderThumb]);

  // ── Page conversion ──
  const conversion = useRef(0);
  const openPage = useCallback(async (page: number, opts?: { fresh?: boolean }) => {
    const request = ++conversion.current;
    setCurrentPage(page);
    setConverting(true);
    setMd('');
    setOcrError(null);
    // Persist the resume point when the page is chosen, not when OCR finishes:
    // a slow or failed conversion must still remember where the reader is.
    onPageChange?.(page);
    try {
      const markdown = await ocrPdfPage(uri, page, { fresh: opts?.fresh });
      if (request === conversion.current) setMd(markdown);
    } catch (err) {
      const detail = (err as Error)?.message ?? String(err);
      log(`[pdf] page ${page} conversion failed: ${detail}`);
      if (request === conversion.current) setOcrError({ page, detail });
    } finally {
      if (request === conversion.current) setConverting(false);
    }
  }, [uri, onPageChange]);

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
    if (!currentPage || converting || reRecognizeInFlight.current) return;
    const used = reRecognizeUsed ?? 0;
    if (used >= OCR_RERECOGNIZE_LIMIT) return;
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
  }, [currentPage, converting, reRecognizeUsed, sourceId, openPage]);

  // Auto-open the resume page once (web parity: the reader opens onto content,
  // not a grid; the page itself is the stored position).
  const didAutoOpenRef = useRef(false);
  useEffect(() => {
    if (didAutoOpenRef.current) return;
    didAutoOpenRef.current = true;
    void openPage(initialPage);
  }, [openPage, initialPage]);

  // ── Full-size preview (tap the CURRENT page in the rail) ──
  useEffect(() => {
    if (previewPage === null) {
      setPreviewUri(null);
      return;
    }
    let cancelled = false;
    void renderPdfPage(uri, previewPage, { maxDimension: PREVIEW_MAX_DIM, format: 'jpeg', quality: 85 })
      .then((rendered) => {
        if (!cancelled) setPreviewUri(rendered.uri);
      })
      .catch((err) => {
        log(`[pdf] preview failed page=${previewPage}: ${(err as Error)?.message ?? err}`);
      });
    return () => {
      cancelled = true;
    };
  }, [previewPage, uri]);

  const flatOutline = useMemo(() => {
    const out: FlatOutlineItem[] = [];
    const walk = (items: PdfOutlineNode[], depth: number) => {
      for (const item of items) {
        out.push({ title: item.title, page: item.page, depth });
        if (item.children?.length) walk(item.children, depth + 1);
      }
    };
    walk(outline, 0);
    return out;
  }, [outline]);

  const rowHeight = Math.max(1, railWidth - 32) * 4 / 3;
  const revealPage = useCallback(() => {
    if (railWidth && currentPage && currentPage <= pageCount) {
      rail.current?.scrollToIndex({ index: currentPage - 1, viewPosition: 0.5, animated: false });
    }
  }, [railWidth, currentPage, pageCount]);
  useEffect(() => {
    if (!(sidebar.isWide ? effectiveSidebarOpen : effectiveMobileOpen)) return;
    // The native modal resets the scroll offset during presentation.
    const timer = setTimeout(revealPage, sidebar.isWide ? 0 : 300);
    return () => clearTimeout(timer);
  }, [revealPage, sidebar.isWide, effectiveMobileOpen, effectiveSidebarOpen]);

  const renderThumbItem = useCallback(({ item }: { item: number }) => {
    const isCurrent = item === currentPage;
    return (
      <Pressable
        onPress={() => {
          // Tapping the page already being read opens its full-size preview;
          // a different page is read (web parity).
          if (!sidebar.isWide) sidebar.setMobileOpen(false);
          if (!isCurrent) void openPage(item);
          else if (!sidebar.isWide && Platform.OS === 'ios') pendingPreview.current = item;
          else setPreviewPage(item);
        }}
        onLayout={() => void renderThumb(item)}
        className={`w-full overflow-hidden rounded-lg border-2 ${
          isCurrent ? 'border-primary' : 'border-border'
        }`}
        style={{ aspectRatio: 3 / 4 }}
        accessibilityRole="button"
        accessibilityLabel={t('msg.pdf_page', { page: String(item) })}
      >
        {thumbs[item] ? (
          <Image source={{ uri: thumbs[item] }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
        ) : (
          <View className="h-full w-full items-center justify-center bg-muted">
            <Text className="text-xs text-muted-foreground">{item}</Text>
          </View>
        )}
      </Pressable>
    );
  }, [currentPage, openPage, renderThumb, t, thumbs, sidebar]);

  const pages = useMemo(
    () => Array.from({ length: Math.max(1, pageCount) }, (_, index) => index + 1),
    [pageCount],
  );

  const body = (() => {
    if (converting) {
      return (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={ICON_MUTED} />
          <Text className="mt-3 text-sm text-muted-foreground">{t('msg.recognizing_text')}</Text>
        </View>
      );
    }
    if (ocrError) {
      return (
        <View className="flex-1 items-center justify-center gap-3 px-8">
          <Text className="text-center text-sm text-destructive">{t('msg.image_reader_ocr_error')}</Text>
          <Text className="text-center text-xs text-muted-foreground">{ocrError.detail}</Text>
          <Pressable
            onPress={() => void openPage(ocrError.page)}
            className="flex-row items-center gap-1.5 rounded-md border border-border px-3.5 py-2 active:bg-muted"
            accessibilityRole="button"
            accessibilityLabel={t('action.retry')}
          >
            <RefreshCw size={14} color={ICON_MUTED} />
            <Text className="text-xs font-medium text-foreground">{t('action.retry')}</Text>
          </Pressable>
        </View>
      );
    }
    return (
      <PaginatedReader
        blocks={pagination.blocks}
        visibleBlocks={pagination.visibleBlocks}
        page={sourceIndex}
        totalPages={pageCount}
        hasMeasured={pagination.hasMeasured}
        loadingTokens={pagination.loadingTokens}
        tokenCache={pagination.tokenCache}
        blockTranslations={pagination.blockTranslations}
        isTranslating={pagination.isTranslating}
        prevPage={() => selectSource(sourceIndex - 1)}
        nextPage={() => selectSource(sourceIndex + 1)}
        goToPage={selectSource}
        handleMeasureBlock={pagination.handleMeasureBlock}
        onVisibleBlocksChange={pagination.onVisibleBlocksChange}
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
        onOpenToc={flatOutline.length > 0 ? () => setTocOpen(true) : undefined}
        onOpenThumbnails={sidebar.toggle}
        onReRecognize={() => void reRecognizePage()}
        reRecognizeDisabled={
          converting || reRecognizeUsed === null || reRecognizeUsed >= OCR_RERECOGNIZE_LIMIT
        }
        immersive
        immersiveReserve={immersiveReserve}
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
        // Saved words carry the PDF name + page (web passes the file name as the
        // title; the page is what makes a PDF context useful later).
        ctx={{ readerKind: 'pdf', textTitle: `${fileName} — ${t('msg.pdf_page', { page: String(currentPage ?? 1) })}` }}
        textScale={1}
        t={t}
      />
    );
  })();

  return (
    <View className="flex-1">
      <View className="min-h-0 flex-1 flex-row">
        <View className="min-w-0 flex-1">{body}</View>

        {/* Thumbnails sidebar: persistent panel on wide screens (iPad), slide-in
            sheet on phones — the shared Sidebar decides, like every other
            reader surface (SPEC-049 §1.6). */}
        <Sidebar
          scrollable={false}
          onSheetDismiss={() => {
            if (pendingPreview.current !== null) setPreviewPage(pendingPreview.current);
            pendingPreview.current = null;
          }}
          open={effectiveMobileOpen}
          onOpenChange={sidebar.setMobileOpen}
          sidebarOpen={effectiveSidebarOpen}
          title={t('action.thumbnails')}
          desktopClassName={screenWidth >= 1024 ? 'w-60 ml-3' : 'w-52 ml-2'}
        >
          <View className="flex-1" onLayout={event => setRailWidth(event.nativeEvent.layout.width)}>
            {railWidth > 0 && <FlatList
              key={railWidth}
              initialScrollIndex={Math.max(0, sourceIndex)}
              ref={rail}
              onContentSizeChange={revealPage}
              getItemLayout={(_, index) => ({
                index, length: rowHeight, offset: 16 + index * (rowHeight + 12),
              })}
              data={pages}
              keyExtractor={(page) => String(page)}
              renderItem={renderThumbItem}
              contentContainerStyle={{ padding: 16, gap: 12 }}
              // The rail is exactly where the native renderer beats a JS PDF
              // engine: thumbnails render on demand as pages scroll into view.
              initialNumToRender={THUMB_EAGER_COUNT}
              windowSize={5}
            />}
          </View>
        </Sidebar>
      </View>

      {/* TOC — the PDF's own outline (PDFKit). Hidden entirely when the file has
          no bookmarks, which is web's behaviour too. */}
      <Modal
        visible={tocOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setTocOpen(false)}
      >
        <View className="flex-1 items-center justify-center bg-black/40 px-6">
          <View className="max-h-[80%] w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-lg">
            <View className="flex-row items-center justify-between border-b border-border px-4 py-3">
              <Text className="flex-1 text-base font-semibold text-foreground">{t('title.chapters')}</Text>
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
                  <Text className="text-xs text-muted-foreground">{item.page}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Full-size preview of the current page — pinch to zoom, tap to toggle. */}
      <Modal
        visible={previewPage !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewPage(null)}
      >
        <View className="flex-1 bg-black/80" style={{ paddingTop: insets.top + 40 }}>
          <View className="flex-row items-center justify-end px-4">
            <Pressable
              onPress={() => setPreviewPage(null)}
              className="rounded-full bg-background/90 p-2"
              accessibilityRole="button"
              accessibilityLabel={t('action.close')}
            >
              <X size={18} color={ICON_MUTED} />
            </Pressable>
          </View>
          <View className="flex-1 items-center justify-center p-4">
            {previewUri ? (
              <ZoomableImage
                uri={previewUri}
                accessibilityLabel={t('msg.pdf_page', { page: String(previewPage ?? 1) })}
                style={{ width: '100%', height: '100%' }}
              />
            ) : (
              <ActivityIndicator size="large" color={ICON_MUTED} />
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}
