'use client';
import { ContextHelp } from '@/components/docs/context-help';
import { useTranslationOwner } from '@/hooks/use-translation-owner';

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { OCR_RERECOGNIZE_LIMIT, type LemmatizedToken, type SavedWordContext } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { useSpeech } from '@/hooks/use-speech';
import { useReaderPlayback, readerSpeechViewport, readerSpeechScrollTarget, readerSpeechSentences, readerSpeechHighlightRange, type ReaderPlayback } from '@langplayer/utils';
import { ReaderPlaybackBlockContext } from './reader-playback-context';
import { useGlyphLang } from '@/hooks/use-glyph-lang';
import { useSettingsContext } from '@/providers/settings-provider';
import { TokenizedText } from '@/components/tokenized-text';
import { TextActionMenu } from '@/components/text-action-menu';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { VoicePicker } from '@/components/voice-picker';
import { useNetworkOnline } from '@/hooks/use-network-online';
import { ReaderSpeechPlaybackBar } from '@/components/reader/reader-speech-playback-bar';
import { giggyReaderPilot } from '@/lib/giggy-reader';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  usePaginatedReader,
  type BlockRenderCtx,
  type ReaderLoc,
  type ReaderPageItem,
} from '@/hooks/use-paginated-reader';
import { translateCanonicalReaderGroup } from '@/lib/translate';
import type { CanonicalParagraphGroup } from '@langplayer/utils';
import type { ReaderBlock } from '@/lib/parse-markdown';
import type { EpubBook } from '@/lib/epub-book';
import type { BookLocation } from '@/lib/epub-book-types';
import { READER_DEFAULT_LEADING, readerHorizontalPadding as defaultReaderHorizontalPadding } from '@/lib/reader-layout';
import { isReaderTapSuppressed } from '@/lib/reader-tap-guard';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ArrowDown, Copy, Ellipsis, ChevronLeft, ChevronRight, ExternalLink, FilePenLine, History, Languages, List, Loader2, Play, RefreshCw, Search, Sparkles } from 'lucide-react';

export type { BlockRenderCtx, ReaderLoc, ReaderPageItem } from '@/hooks/use-paginated-reader';

/**
 * Strip markdown down to readable text for the not-yet-parsed fallback.
 * Protects image tags so the stripping regexes below can't mangle them:
 * `_(.+?)_` eats underscores inside image URLs and `\[..\]\(..\)` turns
 * `![alt](url)` into `!alt`. Placeholders are restored afterwards.
 */
function stripMarkdown(md: string): string {
  const images: string[] = [];
  const protectedMd = md.replace(/!\[[^\]]*\]\([^)]*\)/g, m => {
    images.push(m);
    return `\u0000LPIMG${images.length - 1}\u0000`;
  });
  const out = protectedMd
    .replace(/#{1,6}\s/g, '')
    .replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1')
    .replace(/\*(.+?)\*/g, '$1').replace(/_(.+?)_/g, '$1')
    .replace(/```[\s\S]*?```/g, '').replace(/`(.+?)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/>\s/g, '')
    .replace(/[-*+]\s/g, '').replace(/\d+\.\s/g, '')
    .replace(/\n{3,}/g, '\n\n').trim();
  const restored = out.replace(/\u0000LPIMG(\d+)\u0000/g, (_, idx: string) => images[Number(idx)] ?? '');
  return restored;
}

/**
 * One shared paginated reader panel for all web readers (notes, web reader,
 * EPUB). Owns the pagination via `usePaginatedReader`: the scroll viewport,
 * the hidden measuring mirror (one element per block — the hook reads its
 * children as block metrics), the page-nav bar with translation toggle, and
 * keyboard paging. Each reader injects its own block rendering through
 * `renderBlock` / `renderMeasureBlock`.
 *
 * This is the shared panel SPEC-077 plans; when the CSS-columns pager lands,
 * only the hook's internals change.
 */
export interface PaginatedReaderProps {
  playback?: ReaderPlayback;
  prepareSpeechPage?: (page: number) => Promise<boolean>;
  /** Exact locally available embedded-text hint for a source-indexed EPUB. */
  sourceNextPageFirstSentences?: readonly string[];
  source?: { page: number; totalPages: number; select: (page: number) => void };
  /** Markdown stream (notes / web reader). Mutually exclusive with `book`. */
  blocks?: ReaderBlock[] | null;
  /** Whole-book stream (EPUB). Mutually exclusive with `blocks`. */
  book?: EpubBook | null;
  /** Desired reading location (EPUB restore / TOC / search / links). */
  location?: ReaderLoc | null;
  /** Increment to re-apply `location` after a jump. */
  jumpNonce?: number;
  /** Called whenever the visible page's start changes. */
  onLocationChange?: (loc: ReaderLoc) => void;
  /** Initial reading location to restore on mount (saved position / jump). */
  initialLocation?: ReaderLoc | null;
  onLemmatize: (texts: string[]) => Promise<LemmatizedToken[][]>;
  onPageTranslate: (texts: string[],signal?:AbortSignal) => Promise<Record<string, string>>;
  /** Layout identity — re-measure when it changes (zoom, translation, ruby…). */
  measureNonce?: string | number;
  /** Chrome (nav bar, padding) subtracted from the viewport height. */
  chromeHeight?: number;
  l1: { code: string };
  l2: { code: string; direction?: string };
  /** Word-save context for TokenizedText (only used by the fallback render). */
  ctx: Partial<SavedWordContext>;
  /** Markdown source — only used to render the pre-parse fallback. */
  text?: string;
  /** Rendered above the page content (e.g. the "tap any word" hint). */
  header?: ReactNode;
  /** Applied to the visible content column (block typography overrides). */
  contentClassName?: string;
  /** Applied to the hidden measuring mirror; defaults to `contentClassName`. */
  measureClassName?: string;
  /** Reader horizontal geometry — leading margins (both sides) plus the
   *  content-container width clamp; applied to visible and measured content.
   *  Defaults to the shared reader layout (leading margins +
   *  CONTENT_CONTAINER_WIDTH clamp). */
  readerHorizontalPadding?: {
    paddingLeft: number;
    paddingRight: number;
    maxWidth?: number;
    marginLeft?: 'auto';
    marginRight?: 'auto';
  };

  // ── Immersive reader mode (EPUB) ──
  /**
   * Immersive mode: the page chrome (bottom pagination bar) floats over the
   * content instead of taking layout space, and page metadata overlays render
   * on top. Toggling `chromeVisible` never reflows the book — the caller
   * reserves constant top/bottom strips via `immersiveReserve`.
   */
  immersive?: boolean;
  /** Constant strips reserved for the chrome (and the muted page metadata)
   *  — applied as padding so pagination is identical with chrome shown/hidden. */
  immersiveReserve?: { top: number; bottom: number };
  /** Immersive: whether the bottom bar chrome is visible (slides away when false). */
  chromeVisible?: boolean;
  /** Immersive: called on a blank-space tap to toggle the chrome. */
  onToggleChrome?: () => void;
  /** Immersive: renders the TOC button in the bottom bar. */
  onOpenToc?: () => void;
  /** Show the TOC button in its disabled state when there is nothing to list. */
  tocDisabled?: boolean;
  /** Immersive: renders the Search button in the bottom bar. */
  onOpenSearch?: () => void;
  /** Web reader: renders the visited-sites History button in the bottom bar. */
  onOpenHistory?: () => void;
  /** Web reader URL: enables the bottom-bar ... menu (History, Copy URL, Open in Browser). */
  readerUrl?: string;
  /** Immersive: renders the "Ask AI" button in the bottom bar (reader summary
   *  chat with preloaded follow-up presets). */
  onOpenAskAi?: () => void;
  /** Immersive: renders the "Corrective feedback" button after Ask AI
   *  (notes reader only — SPEC-122). */
  onOpenFeedback?: () => void;
  /** Reports the current page's text (joined block text) — used by the reader's
   *  "Ask AI" summary to scope "summarize this page". */
  onPageTextChange?: (text: string) => void;
  /** Optional panel rendered above the bottom bar (the PDF page carousel). */
  bottomPanel?: ReactNode;
  /** Source OCR pending/error surface, rendered in the normal text viewport. */
  pendingContent?: ReactNode;
  /** Renders the Refresh button in the bottom bar (PDF/image readers —
   *  forces a fresh Vision call, bypassing the server cache). */
  onReRecognize?: () => void;
  /** The locally tracked per-image Re-recognize budget is exhausted. */
  reRecognizeDisabled?: boolean;
  /** Immersive: overlay rendered in the top reserved strip (muted chapter title). */
  topOverlay?: ReactNode;
  /** Immersive: overlay rendered in the bottom reserved strip (muted page count). */
  pageInfoOverlay?: (page: number, total: number, isEstimate: boolean) => ReactNode;
  /** Reports the current 1-based page (and total) whenever it changes — used
   *  by the epub page to label the "Back to page {n}" jump-undo button. */
  onSourceRender?: (failed?: boolean) => void;
  onPageChange?: (page: number, totalPages: number) => void;

  /**
   * When true, arrow/PageUp/PageDown/space keys do NOT page this reader.
   * Defaults to false. Used by surfaces that mount several readers at once
   * (e.g. the tokenizer test page's per-language grid) where a single global
   * keydown would page every reader simultaneously.
   */
  disableKeyboardPaging?: boolean;

  /** Render one visible block (reader-specific types/styles). */
  renderBlock: (item: ReaderPageItem, ctx: BlockRenderCtx) => ReactNode;
  /** Render one mirror block — must be ONE root element per block, and must
   *  match the visible rendering's layout-affecting markup (spacing,
   *  translation skeleton, ruby line-height estimates, zoom). */
  renderMeasureBlock: (item: ReaderPageItem, index: number) => ReactNode;
}

export function PaginatedReader({
  playback: externalPlayback,
  prepareSpeechPage,
  sourceNextPageFirstSentences,
  blocks,
  book,
  location,
  jumpNonce,
  onLocationChange,
  initialLocation,
  onLemmatize,
  onPageTranslate,
  measureNonce,
  chromeHeight,
  l1,
  l2,
  ctx,
  text,
  header,
  contentClassName = '',
  measureClassName,
  readerHorizontalPadding,
  immersive = false,
  immersiveReserve,
  chromeVisible = true,
  onToggleChrome,
  onOpenToc,
  tocDisabled = false,
  onOpenSearch,
  onOpenHistory,
  readerUrl,
  onOpenAskAi,
  onOpenFeedback,
  onPageTextChange,
  source,
  bottomPanel,
  pendingContent,
  onReRecognize,
  reRecognizeDisabled = false,
  topOverlay,
  pageInfoOverlay,
  onSourceRender,
  onPageChange,
  disableKeyboardPaging = false,
  renderBlock,
  renderMeasureBlock,
}: PaginatedReaderProps) {
  const t = useT();
  const { display, tokenizedText, updateDisplay, getL2, updateL2 } = useSettingsContext();
  const glyphLang = useGlyphLang(l2.code);
  // Translation lines are PER-L2 (`l2[code].display.translation`), so the
  // in-reader toggle below writes this language's value, not a shared one.
  const translationOwner=useTranslationOwner();
  const showTranslation = !!translationOwner&&getL2(l2.code).display.translation;
  // Every paginated reader uses the shared horizontal geometry — the text
  // column is padded by the L2 leading on both sides and clamped to the
  // content container width (CONTENT_CONTAINER_WIDTH) with auto margins, so
  // visible content and the measuring mirror wrap identically. Readers may
  // override via the prop.
  const defaultHorizontalPadding = defaultReaderHorizontalPadding(
    tokenizedText.zoom,
    tokenizedText.leading ?? READER_DEFAULT_LEADING,
  );
  const hPad = readerHorizontalPadding ?? defaultHorizontalPadding;

  // Only readers with an entire known semantic source (not fixed physical
  // PDF/image pages) can build canonical context; backend pilot flag defaults off.
  const resource=ctx.source?.resource;
  const digest=resource?.kind==='epub'&&'sha256' in resource&&/^[a-f0-9]{64}$/i.test(resource.sha256)?resource.sha256:undefined;
  const canonicalEnabled=process.env.NEXT_PUBLIC_LP_PARAGRAPH_CACHE_ENABLED==='1'&&!source&&
    (!!book||ctx.source?.resource.kind==='note'||ctx.source?.resource.kind==='web');
  const onCanonicalTranslate=useCallback((group:CanonicalParagraphGroup,signal:AbortSignal)=>{
    const withResource=digest?{...group,paragraph_context:{...group.paragraph_context,resource:{id:'epub:'+digest,revision:digest}}}:group;
    return translateCanonicalReaderGroup(withResource,l1.code,l2.code,translationOwner,signal);
  },[l1.code,l2.code,translationOwner,digest]);
  const internal = usePaginatedReader({
    singlePage: !!source,
    blocks,
    book,
    location,
    jumpNonce,
    initialLocation,
    onLocationChange,
    onLemmatize,
    onPageTranslate,
    onCanonicalTranslate: canonicalEnabled?onCanonicalTranslate:undefined,
    showTranslation,
    translationOwner,
    measureNonce,
    chromeHeight,
  });

  const pager = source ? {
    ...internal,
    page: source.page,
    totalPages: source.totalPages,
    hasPrev: source.page > 1,
    hasNext: source.page < source.totalPages,
    goToPage: (n: number) => {
      if (n !== source.page && n >= 1 && n <= source.totalPages) source.select(n);
    },
    prevPage: () => { if (source.page > 1) source.select(source.page - 1); },
    nextPage: () => { if (source.page < source.totalPages) source.select(source.page + 1); },
  } : internal;

  const readerChromeRef = useRef<HTMLDivElement>(null);
  const speechBarRef = useRef<HTMLDivElement>(null);
  const [speechTail, setSpeechTail] = useState(0);
  const lastSpeechFollowRef = useRef<string | null>(null);
  const [readerChromeHeight, setReaderChromeHeight] = useState(0);
  useEffect(() => {
    const element = readerChromeRef.current;
    if (!element) return;
    const measure = () => setReaderChromeHeight(element.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const speechBarBottom = bottomPanel && (!immersive || chromeVisible)
    ? Math.max(72, readerChromeHeight + 16) : 72;

  const speech = useSpeech();
  const localPlayback = useReaderPlayback(speech.speak, speech.stop, l2.code);
  const playback = externalPlayback ?? localPlayback;
  const [speechSettingsOpen, setSpeechSettingsOpen] = useState(false);
  const speechOnline = useNetworkOnline();
  const speechEnhanced = speechOnline && giggyReaderPilot(l2.code);
  const changeSpeechSettingsOpen = (open: boolean) => {
    if (open) playback.pause();
    else speech.stop();
    setSpeechSettingsOpen(open);
  };
  const { updatePage: updateSpeechPage, detach: detachSpeechPage } = playback;
  const speechPageBlocks = useMemo(() => pager.pageBlocks.flatMap((item, index) => item.kind === 'text' && item.text.trim()
    ? readerSpeechSentences(String(index), item.text) : []), [pager.pageBlocks]);
  const textPending = pendingContent != null;
  const navigationReady = !!source || !pager.measuring;
  const speechPageReady = !textPending && !pager.measuring && pager.pageBlocks.length > 0 && (!source || !blocks || pager.pageBlocks.every(item => blocks.includes(item.block)));
  // Source-indexed PDF/image remains excluded unless its owner explicitly
  // supplies the exact embedded archive text of the adjacent EPUB spread.
  const nextPageFirstSentences = source ? sourceNextPageFirstSentences : pager.nextPageFirstSentences;
  useEffect(() => {
    updateSpeechPage({
      page: pager.page, ready: speechPageReady,
      blocks: textPending ? [] : speechPageBlocks,
      nextPageFirstSentences,
      previous: pager.hasPrev ? pager.prevPage : undefined,
      next: pager.hasNext ? pager.nextPage : undefined,
      prepare: prepareSpeechPage,
    });
  }, [updateSpeechPage, pager.page, speechPageBlocks, speechPageReady, textPending, nextPageFirstSentences, pager.hasPrev, pager.hasNext, pager.prevPage, pager.nextPage, prepareSpeechPage]);
  useEffect(() => () => detachSpeechPage(), [detachSpeechPage]);
  useEffect(() => {
    if (!playback.state) { lastSpeechFollowRef.current = null; return; }
    if (playback.waiting || !playback.state?.playing || playback.state.page !== pager.page) return;
    const key = `${pager.page}:${playback.state.id}`;
    if (lastSpeechFollowRef.current === key) return;
    const raf = requestAnimationFrame(() => {
      const viewport = pager.viewportRef.current;
      const active = viewport?.querySelector<HTMLElement>('[data-reader-speech-active]');
      if (!viewport || !active) return;
      const marks = Array.from(active.querySelectorAll<HTMLElement>('[data-reader-speech-range]'));
      const rects = marks.flatMap(mark => Array.from(mark.getClientRects())).filter(rect => rect.height > 0);
      const rect = rects.length ? {
        top: Math.min(...rects.map(rect => rect.top)),
        height: Math.max(...rects.map(rect => rect.bottom)) - Math.min(...rects.map(rect => rect.top)),
      } : active.getBoundingClientRect();
      const bounds = viewport.getBoundingClientRect();
      const bar = speechBarRef.current?.getBoundingClientRect();
      const chrome = chromeVisible ? readerChromeRef.current?.getBoundingClientRect() : undefined;
      const overlap = Math.max(0, bar ? bounds.bottom - bar.top + 8 : 0, chrome ? bounds.bottom - chrome.top : 0);
      const visible = Math.max(0, viewport.clientHeight - overlap);
      lastSpeechFollowRef.current = key;
      const target = readerSpeechScrollTarget(rect.top - bounds.top + viewport.scrollTop, rect.height, viewport.scrollTop, visible, viewport.scrollHeight - viewport.clientHeight);
      if (target !== null) viewport.scrollTo({ top: target, behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(raf);
  }, [playback.state?.id, playback.state?.page, playback.state?.playing, playback.waiting, pager.page, pager.viewportRef]);

  // ── Go-to-page dialog (mobile parity: click the page counter) ──
  const [moreOpen, setMoreOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpValue, setJumpValue] = useState('');
  const openJump = useCallback(() => {
    setJumpValue(String(pager.page));
    setJumpOpen(true);
  }, [pager.page]);
  const submitJump = useCallback(() => {
    const n = parseInt(jumpValue, 10);
    if (!isNaN(n) && n >= 1) pager.goToPage(n);
    setJumpOpen(false);
  }, [jumpValue, pager.goToPage]);

  // Keyboard paging (arrows, PageUp/Down) — never while typing in an
  // input/textarea/select/contenteditable (e.g. the sidebar search box).
  // Space is NOT a page turn: it scrolls the current page down by a viewport
  // (see below), so a long page is read by scrolling before advancing.
  const { prevPage, nextPage } = pager;
  useEffect(() => {
    if (disableKeyboardPaging || speechSettingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, select, [contenteditable="true"], [data-reader-translation-divider]')) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') prevPage();
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        nextPage();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [prevPage, nextPage, disableKeyboardPaging, speechSettingsOpen]);

  // ── Space scrolls the page (never turns it) ──
  // A page that overflows the viewport (a tall block, or a translation taller
  // than measured) is read by scrolling; Space scrolls down one viewport and
  // Shift+Space scrolls up. At the top/bottom nothing else happens — page
  // turns stay on the arrow keys and buttons.
  useEffect(() => {
    if (disableKeyboardPaging || speechSettingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ') return;
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, select, [contenteditable="true"], [data-reader-translation-divider]')) return;
      const vp = pager.viewportRef.current;
      if (!vp) return;
      e.preventDefault();
      const dir = e.shiftKey ? -1 : 1;
      vp.scrollBy({ top: dir * Math.max(1, vp.clientHeight * 0.9), behavior: 'smooth' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [disableKeyboardPaging, speechSettingsOpen, pager.viewportRef]);

  // ── Long-page scroll affordance (down-arrow) ──
  // When the current page overflows the viewport, a floating down-arrow sits
  // just above the page counter; tapping it scrolls to the bottom. Hidden at
  // the bottom (or when the page fits) so it never blocks a page turn.
  const [canScrollDown, setCanScrollDown] = useState(false);
  const [atPageBottom, setAtPageBottom] = useState(false);
  /** The reader's visible scroll-viewport height (px), used to cap standalone
   *  image blocks so an image is never taller than the page it lives on
   *  (SPEC-087/SPEC-077 image sizing). Exposed as `--reader-page-height` on the
   *  content + measuring mirrors so the image max-height rule (which reads
   *  that CSS variable) applies identically to visible content and the
   *  pagination mirror. */
  const [readerPageHeight, setReaderPageHeight] = useState(0);
  const updateScrollState = useCallback(() => {
    const vp = pager.viewportRef.current;
    if (!vp) return;
    const overflow = vp.scrollHeight - vp.clientHeight;
    setCanScrollDown(overflow > 8);
    setAtPageBottom(overflow > 8 && vp.scrollTop >= overflow - 8);
    // Expose the scroll area's height for the image max-height cap.
    if (vp.clientHeight > 0) setReaderPageHeight(vp.clientHeight);
  }, [pager.viewportRef]);
  // Re-check after every page renders, when the viewport resizes, and on scroll.
  useEffect(() => {
    updateScrollState();
    window.addEventListener('resize', updateScrollState);
    return () => window.removeEventListener('resize', updateScrollState);
  }, [updateScrollState, pager.page, pager.measureWindow, showTranslation]);

  // Report page changes upward (epub page's "Back to page {n}" button).
  useEffect(() => {
    onPageChange?.(pager.page, pager.totalPages);
  }, [onPageChange, pager.page, pager.totalPages]);
  const scrollPageToBottom = useCallback(() => {
    const vp = pager.viewportRef.current;
    if (!vp) return;
    vp.scrollTo({ top: vp.scrollHeight, behavior: 'smooth' });
  }, [pager.viewportRef]);

  // ── Swipe/flick left/right page turns (mobile parity) ──
  // Pointer-based horizontal drag on the scroll viewport: the page follows
  // the pointer, a fast horizontal velocity (or enough drag distance) turns
  // the page, otherwise it snaps back. `touch-action: pan-y` on the viewport
  // keeps vertical scrolling native while handing horizontal pans to us.
  // Taps keep working (a drag only claims the gesture after a horizontal
  // offset), and a click that follows a drag is suppressed so flicking
  // across a link never navigates.
  const dragRef = useRef<HTMLDivElement>(null);
  const speechActive = !!playback.state;
  // Read real rectangles after any lazy translation, resize, font or image
  // reflow. These observers only update clearance; follow remains sentence-
  // driven, and live DOM range positions are read at that time.
  useEffect(() => {
    if (!speechActive) { setSpeechTail(0); return; }
    const viewport = pager.viewportRef.current;
    const column = dragRef.current;
    const bar = speechBarRef.current;
    if (!viewport || !column || !bar) return;
    const measure = () => {
      const bounds = viewport.getBoundingClientRect();
      const chrome = chromeVisible ? readerChromeRef.current?.getBoundingClientRect() : undefined;
      const overlap = Math.max(0, bounds.bottom - bar.getBoundingClientRect().top + 8, chrome ? bounds.bottom - chrome.top : 0);
      // The centered column has min-height:100%; use its children's actual
      // extent for short pages instead of counting blank centered space.
      const children = Array.from(column.children).map(child => child.getBoundingClientRect()).filter(rect => rect.height > 0);
      const height = children.length ? Math.max(...children.map(r => r.bottom)) - Math.min(...children.map(r => r.top)) : 0;
      const geometry = readerSpeechViewport(viewport.clientHeight, 0, overlap, Math.max(height, column.scrollHeight > viewport.clientHeight ? column.scrollHeight : 0));
      setSpeechTail(geometry.tail);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(column);
    observer.observe(bar);
    if (readerChromeRef.current) observer.observe(readerChromeRef.current);
    for (const child of Array.from(column.children)) observer.observe(child);
    return () => observer.disconnect();
  }, [speechActive, pager.viewportRef, pager.page, chromeVisible, speechBarBottom, showTranslation]);
  const pagerActionsRef = useRef({ hasPrev: pager.hasPrev, hasNext: pager.hasNext, prevPage, nextPage });
  pagerActionsRef.current = { hasPrev: pager.hasPrev, hasNext: pager.hasNext, prevPage, nextPage };

  // Report the current page's joined text so the reader can scope its
  // "Ask AI → summarize this page" request to the visible page.
  useEffect(() => {
    if (!onPageTextChange) return;
    const parts: string[] = [];
    for (const item of pager.pageBlocks) {
      const t = (item as any).block?.text ?? (item as any).text;
      if (typeof t === 'string' && t.trim()) parts.push(t);
    }
    onPageTextChange(parts.join('\n'));
  }, [pager.pageBlocks, onPageTextChange]);
  const dragStateRef = useRef({
    active: false,
    pointerId: null as number | null,
    tracking: false,
    commitNext: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastT: 0,
    animating: false,
  });
  const wheelStateRef = useRef({
    deltaX: 0,
    lastTime: 0,
    gestureLocked: false,
  });

  useEffect(() => {
    const el = pager.viewportRef.current;
    const content = dragRef.current;
    if (!el || !content) return;

    const state = dragStateRef.current;
    const wheelState = wheelStateRef.current;
    /** Horizontal velocity (px/s) at release that counts as a "flick" even
     *  with a short stroke (iBooks-style, mobile parity). */
    const FLICK_VELOCITY = 800;
    /** Horizontal offset (px) before the gesture claims the drag. */
    const ACTIVATE = 8;

    const resetTransform = () => {
      content.style.transition = '';
      content.style.transform = '';
    };

    const cancelDrag = () => {
      state.active = false;
      state.pointerId = null;
      state.tracking = false;
      content.style.transition = 'transform 160ms ease-out';
      content.style.transform = 'translateX(0px)';
      window.setTimeout(resetTransform, 180);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (state.animating || state.active) return;
      // Native viewport listeners run before React's delegated pointer handlers.
      // Inspect the origin rather than relying on stopPropagation or capture
      // in the splitter: a drag that starts there belongs to resizing.
      if ((e.target as Element | null)?.closest?.('[data-reader-translation-divider]')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      // A mouse drag over reader text is the browser's primary text-selection
      // gesture. Leave it entirely to the browser; trackpad paging is handled
      // by the horizontal wheel path below, and touch still supports flicks.
      if (e.pointerType === 'mouse') return;
      // Never hijack a drag that starts while text is selected (selection UX).
      if (window.getSelection()?.toString()) return;
      const { hasPrev, hasNext } = pagerActionsRef.current;
      if (!hasPrev && !hasNext) return;
      state.active = true;
      state.pointerId = e.pointerId;
      state.tracking = false;
      state.startX = state.lastX = e.clientX;
      state.startY = e.clientY;
      state.lastT = e.timeStamp;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!state.active || state.pointerId !== e.pointerId || state.animating) return;
      const dx = e.clientX - state.startX;
      const dy = e.clientY - state.startY;
      if (!state.tracking) {
        if (Math.abs(dx) < ACTIVATE && Math.abs(dy) < ACTIVATE) return;
        // Selection can be created after pointerdown. Check again immediately
        // before claiming the horizontal gesture so selection handles/ranges
        // always win over paging.
        if (window.getSelection()?.type === 'Range') {
          state.active = false;
          return;
        }
        // Vertical intent → leave it to native scrolling.
        if (Math.abs(dy) > Math.abs(dx)) {
          state.active = false;
          return;
        }
        if (Math.abs(dx) < ACTIVATE) return;
        state.tracking = true;
        try { el.setPointerCapture(e.pointerId); } catch { /* already released */ }
      }
      state.lastX = e.clientX;
      state.lastT = e.timeStamp;
      // The page follows the pointer, clamped so a slow full-width drag
      // can't shove the page entirely off-screen.
      const maxDrag = Math.min(120, el.clientWidth * 0.3);
      const clamped = Math.max(-maxDrag, Math.min(maxDrag, dx));
      content.style.transition = '';
      content.style.transform = `translateX(${clamped}px)`;
    };

    const settle = (commit: boolean) => {
      const width = el.clientWidth;
      const tx = commit ? (state.commitNext ? -width : width) : 0;
      content.style.transition = 'transform 120ms ease-out';
      content.style.transform = `translateX(${tx}px)`;
      state.animating = true;
      window.setTimeout(() => {
        state.animating = false;
        resetTransform();
        if (commit) {
          const actions = pagerActionsRef.current;
          if (state.commitNext) actions.nextPage();
          else actions.prevPage();
        }
      }, commit ? 130 : 190);
    };

    // macOS two-finger trackpad swipes arrive in browsers as horizontal wheel
    // deltas (deltaMode === DOM_DELTA_PIXEL). Accumulate the gesture so small
    // inertial events do not turn multiple pages, and require horizontal
    // dominance so ordinary vertical scrolling remains untouched.
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      const target = e.target as HTMLElement | null;
      const onControl = !!target?.closest?.('a, button, input, textarea, select, [contenteditable="true"], [data-reader-translation-divider]');

      const scale = e.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : e.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? el.clientWidth
          : 1;
      const dx = e.deltaX * scale;
      const dy = e.deltaY * scale;
      if (Math.abs(dx) < 1 || Math.abs(dx) <= Math.abs(dy) * 1.15) {
        if (e.timeStamp - wheelState.lastTime > 180) wheelState.deltaX = 0;
        return;
      }

      // Cancel horizontal overscroll as soon as the gesture is recognized;
      // waiting until the page threshold is reached lets Safari/Chrome treat
      // the initial two-finger movement as browser history navigation.
      e.preventDefault();
      const now = e.timeStamp;
      // A single trackpad swipe produces an inertial burst after the fingers
      // leave the surface. Consume that burst until horizontal wheel events
      // have been quiet long enough to indicate a new physical swipe.
      if (wheelState.gestureLocked) {
        if (now - wheelState.lastTime <= 240) {
          wheelState.lastTime = now;
          return;
        }
        wheelState.gestureLocked = false;
        wheelState.deltaX = 0;
      }
      if (state.animating || onControl) return;
      if (now - wheelState.lastTime > 180) wheelState.deltaX = 0;
      wheelState.lastTime = now;
      wheelState.deltaX += dx;
      if (Math.abs(wheelState.deltaX) < 64) return;

      // With natural trackpad scrolling, a physical swipe left produces a
      // positive horizontal scroll delta; left is next, right is previous.
      const next = wheelState.deltaX > 0;
      const { hasPrev, hasNext } = pagerActionsRef.current;
      const canTurn = next ? hasNext : hasPrev;
      wheelState.deltaX = 0;
      wheelState.gestureLocked = true;
      wheelState.lastTime = now;
      if (!canTurn) return;

      state.commitNext = next;
      settle(true);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!state.active || state.pointerId !== e.pointerId) return;
      state.active = false;
      state.pointerId = null;
      if (!state.tracking) return;
      state.tracking = false;
      const dx = e.clientX - state.startX;
      const dt = Math.max(1, e.timeStamp - state.lastT);
      const vx = ((e.clientX - state.lastX) / dt) * 1000;
      const isFlick = Math.abs(vx) > FLICK_VELOCITY;
      const threshold = Math.min(64, el.clientWidth * 0.18);
      const { hasPrev, hasNext } = pagerActionsRef.current;
      const shouldNext = (dx < -threshold || (isFlick && vx < -FLICK_VELOCITY)) && hasNext;
      const shouldPrev = (dx > threshold || (isFlick && vx > FLICK_VELOCITY)) && hasPrev;
      if (shouldNext || shouldPrev) {
        state.commitNext = shouldNext;
        settle(true);
      } else {
        settle(false);
      }
      // A drag that ends over a link must not then activate it.
      const suppress = (ev: MouseEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
      };
      el.addEventListener('click', suppress, true);
      window.setTimeout(() => el.removeEventListener('click', suppress, true), 300);
    };

    const onPointerCancel = (e: PointerEvent) => {
      if (state.active && state.pointerId === e.pointerId) cancelDrag();
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerCancel);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerCancel);
      el.removeEventListener('wheel', onWheel);
    };
    // The viewport/content elements are stable for the reader's lifetime;
    // dynamic values (hasPrev/hasNext/prevPage/nextPage) go through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Blank-space tap toggles the immersive chrome. The listener lives on the
  // padded container — the reader's full-area root — so the tap surface
  // covers the entire screen: the text column, the empty area below the last
  // paragraph, and both reserved strips (SPEC-085 §5). Token clicks
  // stopPropagation in token-span, so only taps on truly empty space reach
  // this handler; links and controls are excluded via closest(). Text
  // selection never toggles.
  const tapSurfaceRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!immersive || !onToggleChrome) return;
    const el = tapSurfaceRef.current;
    if (!el) return;
    const onTap = (e: MouseEvent) => {
      // A dialog that overlays the reader (popup dictionary, TOC, Search)
      // never reaches the reader surface while open, but the click that
      // DISMISSES it can fall through after the overlay unmounts — ignore it
      // so quitting a dialog never toggles the chrome (reader-tap-guard).
      if (isReaderTapSuppressed()) return;
      if (window.getSelection()?.toString()) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('a, button, input, textarea, select, [contenteditable="true"], [data-reader-translation-divider]')) return;
      onToggleChrome();
    };
    el.addEventListener('click', onTap);
    return () => el.removeEventListener('click', onTap);
    // The container element is stable for the reader's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [immersive, onToggleChrome]);

  // Pre-parse fallback: raw text, stripped of markdown (parse failure or the
  // frame before blocks arrive).
  const showFallback = !blocks && !!text && !book;

  // After a TOC / search / anchor jump, bring the target block into view inside
  // the page. Switching to the page that contains it is not enough when the
  // page overflows its viewport and the target sits below the fold.
  const lastScrolledJumpRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!location || !('blockIndex' in location) || !jumpNonce) return;
    if (lastScrolledJumpRef.current === jumpNonce) return;
    const targetBlock = location.blockIndex;
    const idx = pager.pageBlocks.findIndex(
      item => (item.loc as { blockIndex?: number }).blockIndex === targetBlock,
    );
    if (idx < 0) return;
    const container = dragRef.current;
    if (!container) return;
    const raf = requestAnimationFrame(() => {
      const offset = pager.pageBlocks.length > 0 && header ? 1 : 0;
      const element = container.children[offset + idx] as HTMLElement | undefined;
      const viewport = pager.viewportRef.current;
      if (!element || !viewport) return;
      lastScrolledJumpRef.current = jumpNonce;
      // scrollIntoView also scrolls the overflow-hidden shell, displacing the title and toolbar.
      viewport.scrollTop += element.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
    });
    return () => cancelAnimationFrame(raf);
  }, [jumpNonce, location, pager.pageBlocks, pager.viewportRef, header]);

  // Reveal a saved jump only after the measured page has scrolled into place.
  useEffect(() => {
    if (!onSourceRender || !speechPageReady) return;
    const frame = requestAnimationFrame(() => {
      if (!jumpNonce || lastScrolledJumpRef.current === jumpNonce) onSourceRender();
    });
    return () => cancelAnimationFrame(frame);
  }, [onSourceRender, speechPageReady, jumpNonce, pager.pageBlocks]);

  const dir = l2.direction === 'rtl' ? 'rtl' : 'ltr';

  const firstText = pager.pageBlocks.findIndex(item => item.kind === 'text');
  return (
    <div
      ref={tapSurfaceRef}
      className="relative min-w-0 flex-1 flex flex-col min-h-0 overflow-hidden"
      style={immersive && immersiveReserve
        ? { paddingTop: immersiveReserve.top, paddingBottom: immersiveReserve.bottom }
        : undefined}
    >
      <div
        ref={pager.viewportRef}
        className="min-h-0 flex-1 overflow-auto touch-pan-y"
        style={{ overscrollBehaviorX: 'contain' }}
        onScroll={updateScrollState}
      >
        <div
          ref={dragRef}
          className={`${contentClassName} ${immersive ? 'flex min-h-full flex-col justify-center' : ''}`}
          style={{ ...hPad, '--reader-page-height': readerPageHeight > 0 ? `${readerPageHeight}px` : '100vh' } as CSSProperties}
          lang={glyphLang}
          dir={dir}
        >
          {!textPending && pager.pageBlocks.length > 0 && header}
          {textPending ? pendingContent : showFallback ? (
            <TextActionMenu text={stripMarkdown(text!)} l2Code={l2.code} l1Code={l1.code}>
              <TokenizedText text={stripMarkdown(text!)} l2Code={l2.code} textScale={1} context={ctx} selectionDictionary />
            </TextActionMenu>
          ) : pager.measuring && pager.pageBlocks.length === 0 ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            pager.pageBlocks.map((item, index) => {
              const id = String(index);
              const range = readerSpeechHighlightRange(playback.state, playback.waiting, pager.page, id);
              const active = !!range;
              const value = item.kind === 'text' ? {
                text: item.text, id, active, range,
                start: (offset?: number) => playback.startBlock(id, offset),
              } : null;
              return <ReaderPlaybackBlockContext.Provider key={item.key} value={value}>
              {renderBlock(item, {
                showSplitGrip: index === firstText,
                tokens: pager.tokenCache.get(item.key),
                translation: showTranslation ? pager.blockTranslations[item.key] : undefined,
                isTranslating: pager.isTranslating && !pager.blockTranslations[item.key],
              })}
              </ReaderPlaybackBlockContext.Provider>;
            })
          )}
        </div>
        {speechActive && speechTail > 0 && <div aria-hidden="true" style={{ height: speechTail }} />}
      </div>

      {playback.state && (
        <div ref={speechBarRef} className="absolute inset-x-0 z-30 flex justify-center pointer-events-none" style={{ bottom: speechBarBottom }}>
          <ReaderSpeechPlaybackBar mediaControlsEnabled={!speechSettingsOpen} language={l2.code} playback={playback} onSettings={() => changeSpeechSettingsOpen(true)} />
        </div>
      )}

      <Dialog open={speechSettingsOpen} onOpenChange={changeSpeechSettingsOpen}>
        <DialogContent className="min-w-0 grid-cols-[minmax(0,1fr)] max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <DialogHeader className="flex-row items-center gap-1 pe-9">
            <DialogTitle className="min-w-0 flex-1">{speechEnhanced ? t('reader_voice.title') : t('setting.speech')}</DialogTitle>
            <ContextHelp article="reading/read-aloud" />
          </DialogHeader>
          <VoicePicker scope="reader" languageCode={l2.code} />
        </DialogContent>
      </Dialog>

      {/* Page navigation + translation — the immersive reader floats it over
          the reserved bottom strip; non-immersive readers keep it in flow.
          The optional bottom panel (PDF page carousel) sits just above the bar
          and slides away with the chrome. */}
      <div
        ref={readerChromeRef}
        className={
          immersive
            ? 'absolute inset-x-0 bottom-0 z-20 flex flex-col transition-transform duration-300'
            : 'flex-shrink-0'
        }
        style={immersive
          ? {
              transform: chromeVisible ? 'translateY(0)' : 'translateY(100%)',
              pointerEvents: chromeVisible ? 'auto' : 'none',
            }
          : undefined}
      >
        {bottomPanel}
        <div className="flex items-center justify-center gap-3 border-t border-border bg-background py-2 text-xs text-muted-foreground">
        <button onClick={pager.prevPage} disabled={!pager.hasPrev || !navigationReady}
          className="rounded p-1 hover:bg-muted disabled:opacity-30">
          <ChevronLeft className="h-4 w-4" />
        </button>
        {/* Page counter — click to jump to an arbitrary page (mobile parity). */}
        <button
          onClick={(event) => { event.stopPropagation(); openJump(); }}
          disabled={!navigationReady}
          aria-label={t('action.go_to_page')}
          title={t('action.go_to_page')}
          className="select-none rounded px-1.5 py-0.5 hover:bg-muted disabled:opacity-50 disabled:hover:bg-transparent"
        >
          {pager.page}
          {pager.totalPages > 0 ? ` / ${pager.totalPagesIsEstimate ? '~' : ''}${pager.totalPages}` : ''}
        </button>
        <button onClick={pager.nextPage} disabled={!pager.hasNext || !navigationReady}
          className="rounded p-1 hover:bg-muted disabled:opacity-30">
          <ChevronRight className="h-4 w-4" />
        </button>
        <label
          className="flex items-center gap-2 cursor-pointer select-none"
          aria-label={t('action.translation')}
          title={t('action.translation')}
        >
          <Languages className="h-4 w-4" aria-hidden="true" />
          <Switch
            checked={showTranslation}
            onCheckedChange={(checked) => updateL2(l2.code, {
              display: { ...getL2(l2.code).display, translation: checked },
            })}
            className="shrink-0"
          />
        </label>
        {!playback.state && (textPending || speechPageBlocks.length > 0) && (
          <button type="button" disabled={!speechPageReady} onClick={(event) => { event.stopPropagation(); playback.startFirst(pager.page); }}
            className="rounded p-1 hover:bg-muted disabled:opacity-30"
            aria-label={t('reader_voice.title')} title={t('reader_voice.title')}>
            <Play className="h-4 w-4" />
          </button>
        )}
        {(onOpenToc || tocDisabled) && (
          <button
            onClick={onOpenToc}
            disabled={tocDisabled || !onOpenToc}
            className="flex items-center gap-1 rounded p-1 hover:bg-muted disabled:opacity-30 disabled:hover:bg-transparent"
            aria-label={t(source ? 'action.contents' : 'action.table_of_contents')}
            title={t('action.table_of_contents')}
          >
            <List className="h-4 w-4" />
            {source && <span className="hidden md:inline">{t('action.contents')}</span>}
          </button>
        )}
        {onOpenSearch && (
          <button
            onClick={onOpenSearch}
            disabled={textPending}
            className="rounded p-1 hover:bg-muted disabled:opacity-30"
            aria-label={t('action.search')}
            title={t('action.search')}
          >
            <Search className="h-4 w-4" />
          </button>
        )}
        {onOpenAskAi && (
          <button
            onClick={onOpenAskAi}
            disabled={textPending}
            className="rounded p-1 hover:bg-muted disabled:opacity-30"
            aria-label={t('action.ask_ai')}
            title={t('action.ask_ai')}
          >
            <Sparkles className="h-4 w-4" />
          </button>
        )}
        {onOpenFeedback && (
          <button
            onClick={onOpenFeedback}
            className="rounded p-1 hover:bg-muted"
            aria-label={t('action.corrective_feedback')}
            title={t('action.corrective_feedback')}
          >
            <FilePenLine className="h-4 w-4" />
          </button>
        )}
        {(readerUrl || onOpenHistory) && (
          <Popover open={actionsOpen} onOpenChange={setActionsOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={t('action.more')}
                title={t('action.more')}
                className="rounded p-1 hover:bg-muted"
              >
                <Ellipsis className="h-4 w-4" />
              </button>
            </PopoverTrigger>
            <PopoverContent side="top" align="end" className="w-auto">
              <div className="flex flex-col">
                {onOpenHistory && (
                  <button
                    type="button"
                    onClick={() => { setActionsOpen(false); onOpenHistory(); }}
                    className="flex items-center gap-2 rounded p-2 text-left hover:bg-muted"
                  >
                    <History className="h-4 w-4" />
                    {t('label.history')}
                  </button>
                )}
                {readerUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setActionsOpen(false);
                      void navigator.clipboard?.writeText(readerUrl).catch(() => {});
                    }}
                    className="flex items-center gap-2 rounded p-2 text-left hover:bg-muted"
                  >
                    <Copy className="h-4 w-4" />
                    {t('action.copy_url')}
                  </button>
                )}
                {readerUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setActionsOpen(false);
                      window.open(readerUrl, '_blank', 'noopener,noreferrer');
                    }}
                    className="flex items-center gap-2 rounded p-2 text-left hover:bg-muted"
                  >
                    <ExternalLink className="h-4 w-4" />
                    {t('action.open_in_browser')}
                  </button>
                )}
              </div>
            </PopoverContent>
          </Popover>
        )}
        {onReRecognize && (
          <Popover open={moreOpen} onOpenChange={setMoreOpen}>
            <PopoverTrigger asChild>
              <button aria-label={t('action.more')} disabled={textPending} className="rounded p-1 hover:bg-muted disabled:opacity-30">
                <Ellipsis className="h-4 w-4" />
              </button>
            </PopoverTrigger>
            <PopoverContent side="top" align="end" className="w-auto">
              <button
                disabled={textPending || reRecognizeDisabled}
                onClick={() => { setMoreOpen(false); onReRecognize(); }}
                className="flex items-center gap-2 rounded p-2 hover:bg-muted disabled:opacity-50"
              >
                <RefreshCw className="h-4 w-4" />
                {t('action.re_recognize')}
              </button>
              {reRecognizeDisabled && <p className="text-xs">{t('msg.re_recognize_limit', { limit: String(OCR_RERECOGNIZE_LIMIT) })}</p>}
            </PopoverContent>
          </Popover>
        )}
        </div>
      </div>

      {/* Immersive metadata overlays — muted chapter title (top strip) and
          page count (bottom strip). Non-interactive, never reflow the book.
          Their offsets are fixed inside the reserved strips (SPEC-085 §6.2):
          the title line starts reserve.top − 20 (= H + 12) from the screen
          top and the counter line bottom sits reserve.bottom − 24
          (= BAR_H + 8) above the screen bottom, so the chrome bars never
          cover them and toggling the chrome never moves them. */}
      {immersive && (
        <>
          {topOverlay && !chromeVisible && (
            <div
              className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center px-4"
              style={{ paddingTop: immersiveReserve ? immersiveReserve.top - 20 : 10 }}
            >
              {topOverlay}
            </div>
          )}
          {pageInfoOverlay && (!source || !chromeVisible) && (
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center px-4"
              style={{ paddingBottom: source ? 12 : immersiveReserve ? immersiveReserve.bottom - 24 : 10 }}
            >
              {pageInfoOverlay(pager.page, pager.totalPages, pager.totalPagesIsEstimate)}
            </div>
          )}
        </>
      )}

      {/* Long-page scroll affordance: a floating down-arrow just above the
          page counter (or the bottom bar) when the current page overflows
          the viewport. Tapping scrolls to the bottom; hidden at the bottom
          and when the page fits. */}
      {!textPending && canScrollDown && !atPageBottom && (
        <div
          className="pointer-events-none absolute inset-x-0 z-10 flex justify-center"
          style={{ bottom: immersive ? (immersiveReserve?.bottom ?? 0) + (source ? 4 : -32) : 56 }}
        >
          <button
            onClick={scrollPageToBottom}
            aria-label={t('action.scroll_down')}
            title={t('action.scroll_down')}
            className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full border border-border bg-background/90 text-muted-foreground shadow-sm transition-colors hover:text-foreground"
          >
            <ArrowDown className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Hidden measuring mirror — mirrors the current window exactly,
          including per-block spacing, the translation column (when on) and
          the text-zoom + ruby/furigana height estimates. Each block must be
          ONE direct child of measureRef: the paginator reads
          measureRef.children as one element per block to compute page breaks
          (one wrapper around all blocks would measure a single child →
          1-block pages). */}
      <div
        ref={pager.measureRef}
        aria-hidden="true"
        className={`absolute inset-x-0 top-0 -z-10 overflow-hidden opacity-0 pointer-events-none ${measureClassName ?? contentClassName}`}
        style={{ ...hPad, '--reader-page-height': readerPageHeight > 0 ? `${readerPageHeight}px` : '100vh' } as CSSProperties}
        lang={glyphLang} dir={dir}
      >
        {pager.measureWindow.map((item, i) => renderMeasureBlock(item, i))}
      </div>

      {/* Go-to-page dialog (mobile parity: click the page counter). */}
      <Dialog open={jumpOpen} onOpenChange={setJumpOpen}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>{t('action.go_to_page')}</DialogTitle>
          </DialogHeader>
          <input
            type="number"
            min={1}
            max={pager.totalPages}
            value={jumpValue}
            onChange={(e) => setJumpValue(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submitJump(); } }}
            autoFocus
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-1 focus:ring-primary"
            aria-label={t('action.go_to_page')}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setJumpOpen(false)}>
              {t('action.cancel')}
            </Button>
            <Button onClick={submitJump}>
              {t('action.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
