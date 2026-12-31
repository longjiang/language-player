import { useTranslationDemandActive } from '@/hooks/use-translation-demand-active';
import { useLayoutEffect } from 'react';
import { useTranslationAccess } from '@/hooks/use-translation-access';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useWindowDimensions } from 'react-native';
import { parseMarkdownBlocks } from '@/lib/parse-markdown';
import type { ContentBlock, TextBlock } from '@/lib/parse-markdown';
import { PYTHON_API_URL } from '@/lib/api-url';
import type { LemmatizedToken } from '@langplayer/shared';
import { readerSpeechFirstSentences, canonicalParagraphGroups } from '@langplayer/utils';
import { lemmatizeLogger, readerLogger, translationLogger, log as appLog } from '@/lib/logger';
import { isOfflineModeEnabled } from '@/lib/offline-mode';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { readerClampedContentWidth, readerHorizontalPadding } from '@/lib/reader-layout';

const { log } = lemmatizeLogger;
const { log: paginationLog, logwarn: paginationWarn } = readerLogger;

interface UseEpubPaginationOptions {
  singlePage?: boolean;
  /** True only for complete authorized semantic content, not one physical/OCR page. */
  canonicalTranslation?: boolean;
  text: string;
  l1Code: string;
  l2Code: string;
  showTranslation: boolean;
  /** Committed side-by-side split (display.translationSplit, SPEC-082 Task 3).
   *  Changing it invalidates page-break measurements. Default 0.6. */
  translationSplit?: number;
  /** Resets all state when changed (e.g., file name changes) */
  resetKey: string | null;
  /** Pre-parsed whole-book blocks (EPUB, SPEC-049 §9.1) — skips markdown parsing. */
  preParsedBlocks?: ContentBlock[] | null;
  /** If set, seek to the page containing this text snippet after measurement. */
  initialAnchor?: string | null;
  /** If set, seek to the page containing this whole-book block index (EPUB). */
  initialBlockIndex?: number | null;
  /** Called with the first ~40 chars of the first text block on the current page. */
  onAnchorChange?: (anchor: string) => void;
  /** Called with the global block index of the first text block on the page. */
  onBlockChange?: (blockIndex: number) => void;
  /** Measure the hidden view in chunks (large whole-book streams). Default: all at once. */
  measureChunkSize?: number;
  /** When true, use web-style lazy measured pagination: only a window around
   *  the current page is measured, heights are cached, and the total page
   *  count is an estimate. Used by the whole-book EPUB reader. */
  estimate?: boolean;
  /** Top/bottom chrome strips reserved around the reader (immersive mode).
   *  Only used as the pre-layout fallback page height, so the first estimate
   *  matches the real page area instead of a fixed windowHeight - 260 (which
   *  leaves ~130px pages on short landscape windows). */
  viewportReserve?: { top: number; bottom: number };
  /** Reader text scale (1 = default) — the pagination content width derives
   *  from the reader's horizontal padding (left margin = the text's leading,
   *  right = 16px), so measured widths match the visible ScrollView. */
  textScale?: number;
}

/** Translate at most this many paragraphs per request (progressive/lazy). */
const TRANSLATE_CHUNK_SIZE = 10;
/** Max attempts per unresolved target; never publish suspected incomplete data. */
const MAX_TRUNCATED_ATTEMPTS = 3;
const TRANSLATE_BUDGET_MS = 45000;
/** Max blocks rendered into the hidden measuring window at once. 160 keeps a
 *  page turn cheap on mobile while still covering several pages per pass. */
const WINDOW_LIMIT = 160;
/** Fallback vertical gap between blocks when measured tops aren't available.
 *  Web parity: text blocks render with `mb-0` (paragraphs separated by the
 *  first-line indent, SPEC-082/085), so the default inter-block gap is 0. */
const DEFAULT_BLOCK_GAP = 0;
/** How long after the last page flip the reader waits before running heavy
 *  work (exact re-measure, tokenization, translation). Rapid flipping shows
 *  instant estimated pages; the heavy work runs once flipping stops. */
const SETTLE_MS = 600;
/** After this much continuous idle, the reader commits to the current page and
 *  lets the heavy tokenized (ruby/furigana) render happen. Longer than
 *  SETTLE_MS on purpose: tokenization/translation run in the background during
 *  the gap, and if the user flips again before this fires, no heavy render was
 *  ever started — so nothing from the pause leaks into the next flip streak. */
const RENDER_COMMIT_MS = 1500;
/** Base wait with NO measurement progress (a non-estimate reader stays on its
 *  loading spinner until every block has reported its layout) before the
 *  measurement is treated as stalled and recovered. Scaled by the block count
 *  (see the watchdog's `stallMs`) so a large stream's first layout pass isn't
 *  mistaken for a stall — progress events restart the timer, so this is only
 *  ever a no-progress timeout. */
const MEASURE_STALL_MS = 2000;
/** How many times a stalled measurement may be recovered per block stream. */
const MAX_MEASURE_STALL_RECOVERIES = 2;

const TERMINAL_PUNCTUATION = /[。．.！？!?…"”』」"')\]]$/;

/**
 * Heuristic: a paragraph translation is probably truncated when it is much
 * shorter than the source (LLM output-token cutoff) and ends without any
 * sentence-final punctuation. Purely a signal for logging/retry — a short
 * legitimate translation can match it, which is why retries are capped.
 */
function isSuspectedTruncated(source: string, translation: string, l1: string, l2: string): boolean {
  const src = source.trim();
  const tr = translation.trim();
  if (src.length < 30 || tr.length === 0) return false;
  // A fixed PDF page may end mid-sentence. A compact-script translation can
  // also be much shorter than its source without losing any meaning. Neither
  // case is evidence of an output-token cutoff. Structural checks still apply.
  const compact = /^(?:zh|ja|ko|th|yue|lzh)(?:[-_]|$)/i;
  if (!TERMINAL_PUNCTUATION.test(src) || compact.test(l1) || compact.test(l2)) return false;
  if (tr.length / src.length >= 0.5) return false;
  return !TERMINAL_PUNCTUATION.test(tr);
}

/** Reject only a high-confidence source echo: a long literal tail of a Latin-script
 * source copied into an expected CJK translation. Names and short borrowed terms
 * are legitimate unchanged text; treat this narrowly as an unresolved result. */
function isMostlySourceEcho(source: string, translation: string, l1: string, l2: string): boolean {
  if (!/^(?:zh|ja|ko|yue|lzh)(?:[-_]|$)/i.test(l1) || /^(?:zh|ja|ko|yue|lzh)(?:[-_]|$)/i.test(l2)) return false;
  const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  const src = normalize(source);
  if (src.length < 90 || (src.match(/[a-z]/g)?.length ?? 0) < src.length * 0.55) return false;
  // Ignore the first third (e.g. a translated name) and look for the remaining
  // long source tail, not a few individually borrowed words.
  const tail = src.slice(Math.ceil(src.length / 3)).trim();
  return tail.length >= 60 && normalize(translation).includes(tail);
}

/** Rough block height estimate used for non-blocking EPUB pagination. */
function estimateBlockHeight(block: ContentBlock, contentWidth: number): number {
  if (block.kind === 'image') return contentWidth * 0.6 + 24;
  if (block.kind === 'table') return (block.rows.length + 1) * 32 + 16 + 12;
  if (block.kind === 'hr') return 25;
  const text = block.kind === 'text' || block.kind === 'code' || block.kind === 'html'
    ? block.text
    : '';
  const charsPerLine = Math.max(20, Math.floor(contentWidth / 8));
  const lines = Math.max(1, Math.ceil(text.length / charsPerLine));
  // No trailing block gap (text blocks render with mb-0, web parity).
  return lines * 24;
}

interface BlockMetrics {
  height: number;
  top: number;
  /** Slice-start this metric was measured against (layout.y is slice-relative). */
  origin: number;
}

/** Count blocks in [start, end) that have no measured metric yet. */
function missingCount(metrics: (BlockMetrics | undefined)[], start: number, end: number): number {
  let n = 0;
  for (let i = start; i < end; i++) {
    if (!metrics[i]) n++;
  }
  return n;
}

/** Vertical gap between block i-1 and block i, using real layout tops when possible. */
function gapBetween(metrics: (BlockMetrics | undefined)[], i: number): number {
  const prev = metrics[i - 1];
  const cur = metrics[i];
  if (prev && cur && prev.origin === cur.origin) {
    return Math.max(0, cur.top - (prev.top + prev.height));
  }
  return DEFAULT_BLOCK_GAP;
}

/** Height + inter-block gap for one block (measured when available, else estimated). */
function blockCost(
  block: ContentBlock,
  i: number,
  start: number,
  metrics: (BlockMetrics | undefined)[],
  contentWidth: number,
): number {
  const m = metrics[i];
  const height = m ? m.height : estimateBlockHeight(block, contentWidth);
  const gap = i > start ? gapBetween(metrics, i) : 0;
  return height + gap;
}

/**
 * Forward walk over measured metrics only: the exclusive end of the page
 * starting at `start`. `blocked` means the walk needs the height of an
 * unmeasured block inside the window (caller should wait for more layout
 * events); `needsMore` means the whole window fit and must be extended before
 * a break can be trusted. Unlike the old full-window gate, this only needs the
 * handful of blocks that actually determine the break.
 */
function walkForwardEnd(
  blocks: ContentBlock[],
  start: number,
  end: number,
  availableHeight: number,
  metrics: (BlockMetrics | undefined)[],
  hardStarts: ReadonlySet<number>,
): { endIndex: number; blocked: boolean; needsMore: boolean } {
  let accumulated = 0;
  for (let i = start; i < end; i++) {
    // SPEC-082 Task 5: a hard page start (new EPUB spine item) begins a new
    // page even if it would fit on the current one.
    if (i > start && hardStarts.has(i)) {
      return { endIndex: i, blocked: false, needsMore: false };
    }
    const m = metrics[i];
    if (!m) return { endIndex: i, blocked: true, needsMore: false };
    const gap = i > start ? gapBetween(metrics, i) : 0;
    const cost = m.height + gap;
    if (accumulated + cost > availableHeight && accumulated > 0) {
      return { endIndex: i, blocked: false, needsMore: false };
    }
    accumulated += cost;
  }
  return { endIndex: end, blocked: false, needsMore: end < blocks.length };
}

/** Inspect the immediate next page only if a measured walk determines its
 * end. No estimated, unmeasured, fetched or skipped blocks. */
export function readerSpeechNextMeasuredPage(
  blocks: ContentBlock[],
  start: number,
  end: number,
  height: number,
  metrics: (BlockMetrics | undefined)[],
  hardStarts: ReadonlySet<number>,
): string[] | undefined {
  if (start < 0 || start >= end || start >= blocks.length) return undefined;
  const page = walkForwardEnd(blocks, start, Math.min(end, blocks.length), height, metrics, hardStarts);
  if (page.blocked || page.needsMore) return undefined;
  return readerSpeechFirstSentences(blocks.slice(start, page.endIndex));
}

/**
 * Backward walk over measured metrics only: the start index of the page ending
 * at `end` (exclusive). Same blocked/needsMore semantics as walkForwardEnd.
 */
function walkBackwardStart(
  blocks: ContentBlock[],
  start: number,
  end: number,
  availableHeight: number,
  metrics: (BlockMetrics | undefined)[],
  hardStarts: ReadonlySet<number>,
): { startIndex: number; blocked: boolean; needsMore: boolean } {
  let accumulated = 0;
  let prevStart = start;
  for (let i = end - 1; i >= start; i--) {
    const m = metrics[i];
    if (!m) return { startIndex: i + 1, blocked: true, needsMore: false };
    const gap = i < end - 1 ? gapBetween(metrics, i + 1) : 0;
    const cost = m.height + gap;
    if (accumulated + cost > availableHeight && accumulated > 0) {
      prevStart = i + 1;
      break;
    }
    // SPEC-082 Task 5: a hard page start is always the first block of a page,
    // so the page ending at `end` starts here.
    if (i > start && hardStarts.has(i)) {
      prevStart = i;
      break;
    }
    accumulated += cost;
  }
  return { startIndex: prevStart, blocked: false, needsMore: prevStart === start && start > 0 };
}

/** Average chars per page sampled from up to 3 measured page breaks. */
function sampleCharsPerPage(
  blocks: ContentBlock[],
  start: number,
  end: number,
  availableHeight: number,
  metrics: (BlockMetrics | undefined)[],
  contentWidth: number,
  hardStarts: ReadonlySet<number>,
): number | null {
  const breaks: number[] = [];
  let accumulated = 0;
  for (let i = start; i < end && breaks.length < 4; i++) {
    const cost = blockCost(blocks[i]!, i, start, metrics, contentWidth);
    // SPEC-082 Task 5: hard page starts count as breaks for the estimate.
    if ((hardStarts.has(i) && accumulated > 0) || (accumulated + cost > availableHeight && accumulated > 0)) {
      breaks.push(i);
      accumulated = cost;
    } else {
      accumulated += cost;
    }
  }
  if (breaks.length === 0) return null;
  const pageStarts = [start, ...breaks.slice(0, 3)];
  const pageEnds = [...breaks.slice(0, 3), end];
  let chars = 0;
  let count = 0;
  for (let k = 0; k < Math.min(3, pageStarts.length); k++) {
    let pageChars = 0;
    for (let j = pageStarts[k]!; j < pageEnds[k]! && j < blocks.length; j++) {
      const b = blocks[j]!;
      if (b.kind === 'text') pageChars += b.text.length;
    }
    if (pageChars > 0) {
      chars += pageChars;
      count++;
    }
  }
  return count > 0 ? Math.max(100, Math.round(chars / count)) : null;
}

interface UseEpubPaginationReturn {
  blocks: ContentBlock[] | null;
  visibleBlocks: ContentBlock[] | null;
  /** Exact first sentence of the already measured immediate next page. */
  nextPageFirstSentences?: readonly string[];
  page: number;
  totalPages: number;
  hasMeasured: boolean;
  loadingTokens: boolean;
  tokenCache: Record<number, LemmatizedToken[]>;
  blockTranslations: Record<number, string>;
  isTranslating: boolean;
  translationIncomplete: boolean;
  retryTranslations: () => void;
  prevPage: () => void;
  nextPage: () => void;
  goToPage: (page: number) => void;
  /** Jump straight to a global block index (search / links / restore). */
  goToBlock: (blockIndex: number) => void;
  /** Map a global block index to the page containing it (in-book search). */
  blockPage: (blockIndex: number) => number;
  handleMeasureBlock: (index: number, height: number, top?: number, origin?: number) => void;
  /** Called by PaginatedReader as blocks scroll near the viewport (SPEC-019 O2). */
  onVisibleBlocksChange: (globalIndices: number[]) => void;
  /** Report the real page-display viewport size from the reader ScrollView. */
  handleViewportLayout: (width: number, height: number) => void;
  contentWidth: number;
  /** Number of blocks currently rendered in the hidden measuring view. */
  measuredWindow: number;
  /** First global block index rendered in the hidden measuring view (lazy mode). */
  measureStart: number;
  /** Exclusive end index rendered in the hidden measuring view (lazy mode). */
  measureEnd: number;
  /** Bumped when the measuring window must remount (layout/translation changes). */
  measureNonce: number;
  /** Whether the current page has a previous / next page (lazy mode). */
  hasPrev: boolean;
  hasNext: boolean;
  /** True while the user is actively flipping pages (plain-text fast render). */
  flipping: boolean;
  /** True while an exact re-measure is in flight (hidden window mounted). */
  measuring: boolean;
  /** Total measured content height (sum of block heights), 0 until measured. */
  contentHeight: number;
}

export function useEpubPagination({
  text, l1Code, l2Code, showTranslation, translationSplit = 0.6, resetKey,
  preParsedBlocks, initialAnchor, initialBlockIndex,
  onAnchorChange, onBlockChange, measureChunkSize, estimate = false, singlePage = false, textScale = 1,
  viewportReserve, canonicalTranslation=false,
}: UseEpubPaginationOptions): UseEpubPaginationReturn {
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const { tokenizedText } = useSettingsContext();
  const { ownerId, fetcher } = useTranslationAccess('reader');
  const demandActive = useTranslationDemandActive();
  showTranslation = showTranslation && !!ownerId;

  const [blocks, setBlocks] = useState<ContentBlock[] | null>(null);
  /** SPEC-082 Task 5: global block indices that start a new EPUB spine item
   *  (hard page starts). Derived from the block metadata set in epub-book.ts. */
  const hardStarts = useMemo(() => {
    if (!blocks) return new Set<number>();
    const set = new Set<number>();
    blocks.forEach((b, i) => {
      if (i > 0 && (b as { startsNewSpine?: boolean }).startsNewSpine) set.add(i);
    });
    return set;
  }, [blocks]);
  const [measuredWindow, setMeasuredWindow] = useState(0);
  const [page, setPage] = useState(0);
  const [pageBreaks, setPageBreaks] = useState<number[]>([]);
  const [hasMeasured, setHasMeasured] = useState(false);
  const [measuredBlockCount, setMeasuredBlockCount] = useState(0);
  const [tokenCache, setTokenCache] = useState<Record<number, LemmatizedToken[]>>({});
  const [loadingTokens, setLoadingTokens] = useState(false);
  const [blockTranslations, setBlockTranslations] = useState<Record<number, string>>({});
  const [isTranslating, setIsTranslating] = useState(false);
  const [translationIncomplete, setTranslationIncomplete] = useState(false);
  /** Global block indices currently near the reader viewport (lazy loading). */
  const [visibleIndices, setVisibleIndices] = useState<number[]>([]);
  const visibleIndicesKeyRef = useRef('');
  /** Real reader viewport (lazy mode; window dimensions are the fallback). */
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number } | null>(null);
  // Reader horizontal padding: both margins equal the text's leading (reader
  // layout rule). The content width is the viewport minus that padding,
  // clamped to the content container width (CONTENT_CONTAINER_WIDTH), so it
  // always matches the visible ScrollView (and the hidden measuring mirror).
  // The text column is at most min(CONTENT_CONTAINER_WIDTH, viewport − 2 × L).
  const { total: readerPadX } = readerHorizontalPadding(
    tokenizedText.zoom,
    tokenizedText.leading ?? 1.625,
    textScale,
  );
  const contentWidth = readerClampedContentWidth(
    viewportSize ? viewportSize.width - readerPadX : windowWidth - readerPadX,
  );
  // Pre-layout fallback page height: the real reader viewport (ScrollView
  // onLayout) wins once reported; until then subtract the reader's actual
  // reserved chrome (or the legacy 260px guess) — windowHeight - 260 leaves
  // ~130px pages on short landscape windows (one paragraph per page).
  const fallbackHeight = viewportReserve
    ? Math.max(120, windowHeight - viewportReserve.top - viewportReserve.bottom)
    : windowHeight - 260;
  const availableHeight = estimate
    ? Math.max(120, viewportSize ? viewportSize.height : fallbackHeight)
    : windowHeight - 260;
  /** Lazy mode: current page boundaries in the global block stream. */
  const [lazyPageStart, setLazyPageStart] = useState<number | null>(null);
  const [lazyPageEnd, setLazyPageEnd] = useState<number | null>(null);
  const [totalPagesEstimate, setTotalPagesEstimate] = useState(0);
  const [measureStart, setMeasureStart] = useState(0);
  const [measureEnd, setMeasureEnd] = useState(0);
  const [measureNonce, setMeasureNonce] = useState(0);
  const [metricsVersion, setMetricsVersion] = useState(0);

  const blockHeightsRef = useRef<(number | null)[]>([]);
  const blockMetricsRef = useRef<(BlockMetrics | undefined)[]>([]);
  const totalCharsRef = useRef(0);
  const prefixCharsRef = useRef<number[]>([]);
  const charsPerPageRef = useRef(400);
  const charsPerPageLayoutRef = useRef<string | null>(null);
  const layoutKeyRef = useRef<string | null>(null);
  const requestRef = useRef<{ id: number; mode: 'refine'; base: number; endBase: number | null } | null>(null);
  const requestIdRef = useRef(0);
  const requestStartedAtRef = useRef(0);
  const measureOriginRef = useRef(0);
  const measureRafRef = useRef<ReturnType<typeof requestAnimationFrame> | null>(null);
  const lazySeekKeyRef = useRef<string | null>(null);
  const waitingMissingRef = useRef(-1);
  const prevShowTranslationRef = useRef(showTranslation);
  const tokenLoadGenRef = useRef(0);
  const translateGenRef = useRef(0);
  const translateStartedRef = useRef(0);
  const translationTerminalRef = useRef(false);
  const translateDoneRef = useRef<Set<number>>(new Set());
  const translateEchoRef = useRef<Set<number>>(new Set());
  const translateAttemptsRef = useRef<Map<number, number>>(new Map());
  const translateInFlightRef = useRef(false);
  const pageTextKeyRef = useRef('');
  const translateRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const translateRetryDelayRef = useRef(1000);
  const [translateRetry, setTranslateRetry] = useState(0);
  const anchorSeenRef = useRef(false);
  const prevPageRef = useRef(0);
  /** Global block index of the first text block on the visible page — the
   *  anchor kept across re-measures (window resize / rotation / layout change)
   *  so the reader never resets to page 1 (SPEC-077 §10). */
  const anchorBlockRef = useRef(0);
  /** True once the user has stopped flipping. Navigation resets this via a
   *  debounce; tokenization / translation / exact re-measure run only when
   *  true, so rapid flipping stays cheap (instant estimated pages). */
  const [interactionSettled, setInteractionSettled] = useState(true);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** True once the user has been idle long enough (RENDER_COMMIT_MS) that the
   *  heavy tokenized render is worth committing to. `flipping` = !this. */
  const [renderCommitted, setRenderCommitted] = useState(true);
  const renderCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Abort controllers for the settle-triggered lemmatize/translate requests —
   *  aborted the moment the user starts flipping again so no pause work leaks
   *  into the new streak. */
  const lemmatizeAbortRef = useRef<AbortController | null>(null);
  const translateAbortRef = useRef<AbortController | null>(null);
  /** True while an exact-measure (refine) request is in flight — the reader
   *  only mounts the hidden measuring window during this window, so a page
   *  with already-exact boundaries never pays a 320-block remount at commit. */
  const [measuring, setMeasuring] = useState(false);
  /** Whether the current page boundaries came from measured data (exact)
   *  rather than an estimate — skips the settle-time re-measure when already
   *  exact, so stopping after in-window flips causes no boundary correction. */
  const boundariesExactRef = useRef(false);

  /** Report visible blocks from PaginatedReader (deduped by index set). */
  const onVisibleBlocksChange = useCallback((indices: number[]) => {
    const key = indices.join(',');
    if (key === visibleIndicesKeyRef.current) return;
    visibleIndicesKeyRef.current = key;
    setVisibleIndices(indices);
  }, []);

  const visibleSet = useMemo(() => new Set(visibleIndices), [visibleIndices]);

  /** Real viewport from PaginatedReader's ScrollView (width/height of the
   *  actual page-display area — no guessing chrome/padding). */
  const handleViewportLayout = useCallback((width: number, height: number) => {
    paginationLog(`[Pagination] 📐 viewport reported ${width}x${height}`);
    setViewportSize(prev => {
      if (!prev || Math.abs(prev.width - width) > 1 || Math.abs(prev.height - height) > 1) {
        paginationLog(`[Pagination] 📐 viewport changed ${prev?.width ?? '?'}x${prev?.height ?? '?'} → ${width}x${height}`);
        return { width, height };
      }
      return prev;
    });
  }, []);

  /** Mark that the user is actively flipping pages: defers tokenization,
   *  translation, and exact re-measurement until flipping stops (SETTLE_MS
   *  after the last navigation), and keeps the page rendering plain until
   *  RENDER_COMMIT_MS of continuous idle so a short pause never pays for a
   *  heavy tokenized render that gets thrown away on the next flip. */
  const noteInteraction = useCallback(() => {
    setInteractionSettled(false);
    setRenderCommitted(false);
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(() => {
      settleTimerRef.current = null;
      setInteractionSettled(true);
    }, SETTLE_MS);
    if (renderCommitTimerRef.current) clearTimeout(renderCommitTimerRef.current);
    renderCommitTimerRef.current = setTimeout(() => {
      renderCommitTimerRef.current = null;
      setRenderCommitted(true);
    }, RENDER_COMMIT_MS);
  }, []);

  /** Instant (non-blocking) forward boundary: exact when the break is already
   *  computable from measured metrics inside the current window, else a
   *  char-count estimate. Never waits for measurement. */
  const estimateForwardEnd = useCallback((base: number): { end: number; exact: boolean } => {
    if (!blocks) return { end: base, exact: false };
    if (base >= blocks.length) return { end: blocks.length, exact: true };
    const endCap = Math.min(blocks.length, measureEnd);
    if (endCap > base) {
      const r = walkForwardEnd(blocks, base, endCap, availableHeight, blockMetricsRef.current, hardStarts);
      if (!r.blocked && !r.needsMore) return { end: r.endIndex, exact: true };
    }
    const target = (prefixCharsRef.current[base] ?? 0) + Math.max(1, charsPerPageRef.current);
    let lo = base;
    let hi = blocks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((prefixCharsRef.current[mid] ?? 0) >= target) hi = mid;
      else lo = mid + 1;
    }
    return { end: Math.max(base + 1, Math.min(blocks.length, lo)), exact: false };
  }, [blocks, measureEnd, availableHeight, hardStarts]);

  /** Instant (non-blocking) backward boundary: start of the page ending at
   *  `base`. Exact when computable from measured metrics, else char estimate. */
  const estimateBackwardStart = useCallback((base: number): { start: number; exact: boolean } => {
    if (!blocks) return { start: 0, exact: false };
    if (base <= 0) return { start: 0, exact: true };
    const loCap = Math.max(0, measureStart);
    if (base > loCap) {
      const r = walkBackwardStart(blocks, loCap, base, availableHeight, blockMetricsRef.current, hardStarts);
      if (!r.blocked && !r.needsMore) return { start: r.startIndex, exact: true };
    }
    const target = Math.max(0, (prefixCharsRef.current[base] ?? 0) - Math.max(1, charsPerPageRef.current));
    let lo = 0;
    let hi = base;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((prefixCharsRef.current[mid] ?? 0) >= target) hi = mid;
      else lo = mid + 1;
    }
    return { start: Math.min(base - 1, Math.max(0, lo)), exact: false };
  }, [blocks, measureStart, availableHeight, hardStarts]);

  /** Apply a page turn instantly — exact when the break is already measured,
   *  otherwise estimated. Never blocks, never shows a spinner, never waits. */
  const applyEstimatedPage = useCallback((dir: 'forward' | 'backward', base: number, pageNumber: number) => {
    if (!blocks || blocks.length === 0) return;
    const clamped = Math.max(0, Math.min(base, blocks.length));
    let start: number;
    let end: number;
    let exact: boolean;
    if (dir === 'forward') {
      const r = estimateForwardEnd(clamped);
      start = clamped;
      end = r.end;
      exact = r.exact;
    } else {
      const r = estimateBackwardStart(clamped);
      start = r.start;
      end = clamped;
      exact = r.exact;
    }
    if (end < start) end = start;
    const navigateAt = Date.now();
    // Timing markers use the GLOBAL logger (appLog) — always visible, no env
    // var needed — so flip timing shows up unconditionally.
    appLog(`[Pagination] ⚡ navigate ${dir} page=${pageNumber - 1} base=${clamped} → [${start},${end}) exact=${exact} t=${navigateAt}`);
    // Drop any in-flight refinement — it targeted the previous page.
    requestIdRef.current += 1;
    requestRef.current = null;
    setMeasuring(false);
    // Drop in-flight lemmatize/translate responses from the previous page.
    // Tokenization is keyed by global block index (stale writes are harmless
    // but wasteful), while translations are keyed by the page's LOCAL block
    // index — a stale response would put the old page's text under the new
    // page's blocks, so the generation must advance here, not only when the
    // (settle-gated) translate effect next runs.
    tokenLoadGenRef.current += 1;
    translateGenRef.current += 1;
    // Abort any in-flight lemmatize/translate requests from the paused page —
    // nothing from the pause should leak into the new flip streak.
    lemmatizeAbortRef.current?.abort();
    lemmatizeAbortRef.current = null;
    translateAbortRef.current?.abort();
    translateAbortRef.current = null;
    setMeasuring(false);
    translateInFlightRef.current = false;
    translateDoneRef.current = new Set();
    translateEchoRef.current = new Set();
    translateAttemptsRef.current = new Map();
    translateRetryDelayRef.current = 1000;
    if (translateRetryTimerRef.current) {
      clearTimeout(translateRetryTimerRef.current);
      translateRetryTimerRef.current = null;
    }
    pageTextKeyRef.current = '';
    setLazyPageStart(start);
    setLazyPageEnd(end);
    setPage(pageNumber - 1);
    setHasMeasured(true);
    setBlockTranslations({});
    setTranslationIncomplete(false);
    setIsTranslating(false);
    boundariesExactRef.current = exact;
    noteInteraction();
    paginationLog(`[Pagination] ✅ navigate applied page=${pageNumber - 1} stateSet elapsed=${Date.now() - navigateAt}ms t=${Date.now()}`);
  }, [blocks, estimateForwardEnd, estimateBackwardStart, noteInteraction]);

  /** Queue an exact re-measure of the page [base, endBase): extends the hidden
   *  measuring window as needed and recomputes the true page boundaries. Runs
   *  in the background — the visible page keeps its estimated content until
   *  the refined boundaries land. */
  const startRefine = useCallback((base: number, endBase: number | null) => {
    if (!blocks || blocks.length === 0) return;
    setMeasuring(true);
    const id = ++requestIdRef.current;
    requestRef.current = { id, mode: 'refine', base, endBase };
    requestStartedAtRef.current = Date.now();
    const end = endBase ?? Math.min(blocks.length, base + 1);
    const neededStart = Math.max(0, base - WINDOW_LIMIT);
    const neededEnd = Math.min(blocks.length, Math.max(end, base + WINDOW_LIMIT));
    paginationLog(`[Pagination] 🎯 refine #${id} page=[${base},${end}) window=[${neededStart},${neededEnd}) t=${Date.now()}`);
    if (measureStart !== neededStart || measureEnd !== neededEnd) {
      setMeasureStart(neededStart);
      setMeasureEnd(neededEnd);
      measureOriginRef.current = neededStart;
    }
  }, [blocks, measureStart, measureEnd]);

  /** Estimated 1-based page number for a global block (lazy mode). */
  const lazyPageForBlock = useCallback((index: number) => {
    const before = prefixCharsRef.current[index] ?? 0;
    return Math.max(1, Math.floor(before / Math.max(1, charsPerPageRef.current)) + 1);
  }, []);

  // ── Reset all state when resetKey changes ──
  useEffect(() => {
    paginationLog(`[Pagination] 🔁 reset resetKey=${resetKey ?? 'null'}`);
    setBlocks(null);
    setPageBreaks([]);
    // One source page never needs page-break measurement. In particular, the
    // same parsed block array can be reused after browsing PDF originals.
    setHasMeasured(singlePage);
    setMeasuredBlockCount(0);
    setLazyPageStart(null);
    setLazyPageEnd(null);
    setTotalPagesEstimate(0);
    setMeasureStart(0);
    setMeasureEnd(0);
    // Bump (never reset to 0): the nonce must stay monotonic so the measuring
    // window's key always changes on a new stream. Resetting it could round-trip
    // back to a key the reused measuring views already carry (note A and note B
    // both ending on nonce 1), leaving blocks that kept their height with no
    // re-report — the same permanent-hole hang the text reset guards against.
    setMeasureNonce(n => n + 1);
    setMetricsVersion(0);
    setTokenCache({});
    setBlockTranslations({});
    setTranslationIncomplete(false);
    setVisibleIndices([]);
    visibleIndicesKeyRef.current = '';
    blockHeightsRef.current = [];
    blockMetricsRef.current = [];
    totalCharsRef.current = 0;
    prefixCharsRef.current = [];
    charsPerPageRef.current = 400;
    charsPerPageLayoutRef.current = null;
    layoutKeyRef.current = null;
    requestRef.current = null;
    requestIdRef.current += 1;
    requestStartedAtRef.current = 0;
    measureOriginRef.current = 0;
    waitingMissingRef.current = -1;
    lazySeekKeyRef.current = null;
    setPage(0);
    anchorSeenRef.current = false;
    prevPageRef.current = 0;
    anchorBlockRef.current = 0;
    setInteractionSettled(true);
    setRenderCommitted(true);
    boundariesExactRef.current = false;
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (renderCommitTimerRef.current) {
      clearTimeout(renderCommitTimerRef.current);
      renderCommitTimerRef.current = null;
    }
    lemmatizeAbortRef.current?.abort();
    lemmatizeAbortRef.current = null;
    translateAbortRef.current?.abort();
    translateAbortRef.current = null;
    // A PDF page is a fresh block stream starting at zero. Dropping the
    // displayed translations must invalidate their completion state too.
    pageTextKeyRef.current = '';
    translateInFlightRef.current = false;
    if (translateRetryTimerRef.current) clearTimeout(translateRetryTimerRef.current);
    translateRetryTimerRef.current = null;
    setIsTranslating(false);
    setLoadingTokens(false);
    // Bump the generation counters too (not just abort): the aborted batch's
    // .catch fallback checks `tokenLoadGenRef.current !== gen` before writing,
    // and without a bump the OLD book's tokens could land in the NEW book's
    // cache (stale-token pollution after a resetKey change). The page-flip
    // path already bumps them (see applyEstimatedPage).
    tokenLoadGenRef.current += 1;
    translateGenRef.current += 1;
    setMeasuring(false);
    // Estimate mode: 0 keeps the hidden measuring view empty until the seek
    // sets the window (MAX would render the whole book for a frame).
    setMeasuredWindow(estimate ? 0 : (measureChunkSize ?? Number.MAX_SAFE_INTEGER));
  }, [resetKey, measureChunkSize, singlePage]);

  // ── Use pre-parsed whole-book blocks, or parse markdown when text changes ──
  // The reset above clears blocks even when two source pages have identical
  // markdown or the same cached blocks. Rehydrate on a single-page reset too.
  const parseResetKey = singlePage ? resetKey : null;
  useEffect(() => {
    if (preParsedBlocks) {
      paginationLog(`[Pagination] 📚 pre-parsed blocks=${preParsedBlocks.length}`);
      setBlocks(preParsedBlocks);
      return;
    }
    if (!text.trim()) { setBlocks(null); return; }
    try {
      const t0 = Date.now();
      const parsed = parseMarkdownBlocks(text);
      paginationLog(`[Pagination] 📚 parsed markdown blocks=${parsed.length} chars=${text.length} parse=${Date.now() - t0}ms`);
      setBlocks(parsed);
    } catch {
      paginationWarn(`[Pagination] ⚠️ markdown parse failed — blocks=null`);
      setBlocks(null);
    }
  }, [text, preParsedBlocks, parseResetKey]);

  // ── Lazy pagination (EPUB whole-book mode, web-style) ──
  // Build prefix chars once for estimated page numbers / go-to-page jumps.
  useEffect(() => {
    if (!estimate || !blocks) return;
    let total = 0;
    const prefix: number[] = new Array(blocks.length);
    for (let i = 0; i < blocks.length; i++) {
      prefix[i] = total;
      const b = blocks[i]!;
      if (b.kind === 'text') total += b.text.length;
    }
    totalCharsRef.current = total;
    prefixCharsRef.current = prefix;
    charsPerPageRef.current = 400;
    charsPerPageLayoutRef.current = null;
    setTotalPagesEstimate(Math.max(1, Math.ceil(total / 400)));
    paginationLog(`[Pagination] 📊 built prefix chars blocks=${blocks.length} totalChars=${total} initialTotalPages=${Math.max(1, Math.ceil(total / 400))}`);
  }, [estimate, blocks]);

  // Show an estimated page at the requested location (or page 1) immediately,
  // then refine the exact boundaries in the background — no initial spinner.
  useEffect(() => {
    if (!estimate || !blocks || blocks.length === 0) return;
    const seekKey = `${blocks.length}:${initialBlockIndex ?? ''}:${initialAnchor ?? ''}`;
    if (lazySeekKeyRef.current === seekKey) return;
    lazySeekKeyRef.current = seekKey;

    let base = 0;
    if (initialBlockIndex != null && initialBlockIndex >= 0 && initialBlockIndex < blocks.length) {
      base = initialBlockIndex;
    } else if (initialAnchor) {
      const found = blocks.findIndex(
        (b): b is TextBlock =>
          b.kind === 'text'
          && (b.type === 'paragraph' || b.type === 'blockquote' || b.type === 'list-item' || b.type === 'heading')
          && b.text.includes(initialAnchor),
      );
      if (found >= 0) base = found;
    }
    paginationLog(`[Pagination] 🎯 initial seek initialBlockIndex=${initialBlockIndex ?? 'null'} initialAnchor=${initialAnchor ? JSON.stringify(initialAnchor.slice(0, 40)) : 'null'} → base=${base}`);
    const est = estimateForwardEnd(base);
    setLazyPageStart(base);
    setLazyPageEnd(est.end);
    setPage(Math.max(0, lazyPageForBlock(base) - 1));
    setHasMeasured(true);
    boundariesExactRef.current = est.exact;
    paginationLog(`[Pagination] ⚡ first estimated page [${base},${est.end}) exact=${est.exact} at ${Date.now()}ms (epoch)`);
    startRefine(base, est.end);
  }, [estimate, blocks, initialAnchor, initialBlockIndex, lazyPageForBlock, estimateForwardEnd, startRefine]);

  // ── Reset measurement state when text (chapter) changes ──
  useEffect(() => {
    paginationLog(`[Pagination] 🔁 text reset textLength=${text.length}`);
    // Always visible (global channel, no env var): a text reset that lands
    // AFTER the stream was already measured is the setup for the reused-window
    // hole below — the line says how much had been measured when the heights
    // were dropped, so a stalled reader can be traced to its wipe.
    appLog(
      `[Pagination] 🔁 text reset — dropping ${measuredBlockCount} measured heights`
      + ` (wasMeasured=${hasMeasured} textLength=${text.length} nonce=${measureNonce}→${measureNonce + 1})`,
    );
    setPageBreaks([]);
    setHasMeasured(false);
    setMeasuredBlockCount(0);
    setLazyPageStart(null);
    setLazyPageEnd(null);
    setTotalPagesEstimate(0);
    setMeasureStart(0);
    setMeasureEnd(0);
    // BUMP (never reset to 0) the measuring-window nonce: the heights just
    // cleared below have to be re-reported, and the hidden measuring views are
    // keyed by this nonce. A content change that leaves the window key
    // untouched REUSES the mounted measure views — React only re-fires
    // onLayout where the layout actually changed — so a block whose height
    // happens to match the previous stream's leaves a permanent hole in
    // blockHeightsRef/blockMetricsRef and `hasMeasured` never becomes true:
    // the reader sits on its loading spinner forever (until the reader is
    // unmounted, e.g. by switching to the Edit tab and back).
    setMeasureNonce(n => n + 1);
    setMetricsVersion(0);
    setTokenCache({});
    setVisibleIndices([]);
    visibleIndicesKeyRef.current = '';
    blockHeightsRef.current = [];
    blockMetricsRef.current = [];
    totalCharsRef.current = 0;
    prefixCharsRef.current = [];
    charsPerPageRef.current = 400;
    charsPerPageLayoutRef.current = null;
    layoutKeyRef.current = null;
    requestRef.current = null;
    requestIdRef.current += 1;
    requestStartedAtRef.current = 0;
    measureOriginRef.current = 0;
    waitingMissingRef.current = -1;
    lazySeekKeyRef.current = null;
    setPage(0);
    anchorBlockRef.current = 0;
    // Estimate mode: 0 keeps the hidden measuring view empty until the seek
    // sets the window (MAX would render the whole book for a frame).
    setMeasuredWindow(estimate ? 0 : (measureChunkSize ?? Number.MAX_SAFE_INTEGER));
  }, [text, measureChunkSize]);

  // ── Advance the chunked measurement window as blocks report heights ──
  useEffect(() => {
    if (!measureChunkSize || !blocks) return;
    if (measuredWindow >= blocks.length) return;
    if (measuredBlockCount < measuredWindow) return;
    setMeasuredWindow((w) => Math.min(blocks.length, w + measureChunkSize));
  }, [measuredBlockCount, measuredWindow, measureChunkSize, blocks]);

  // ── Compute visible blocks for the current page ──
  const visibleBlocks = useMemo(() => {
    if (!blocks) return null;
    if (estimate) {
      if (lazyPageStart == null) return null;
      const end = lazyPageEnd ?? blocks.length;
      return blocks.slice(lazyPageStart, end);
    }
    if (pageBreaks.length === 0) return blocks;
    const start = page === 0 ? 0 : pageBreaks[page - 1]!;
    const end = page < pageBreaks.length ? pageBreaks[page]! : blocks.length;
    return blocks.slice(start, end);
  }, [blocks, pageBreaks, page, estimate, lazyPageStart, lazyPageEnd]);

  const totalPages = estimate ? Math.max(1, totalPagesEstimate) : Math.max(1, pageBreaks.length + 1);

  // ── Block height measurement ──
  const handleMeasureBlock = useCallback((index: number, height: number, top = 0, origin?: number) => {
    const prevMetric = blockMetricsRef.current[index];
    blockMetricsRef.current[index] = {
      height,
      top,
      origin: origin ?? (estimate ? measureOriginRef.current : 0),
    };
    if (estimate) {
      const changed = !prevMetric
        || Math.abs(prevMetric.height - height) > 1
        || Math.abs(prevMetric.top - top) > 1
        || prevMetric.origin !== (origin ?? measureOriginRef.current);
      if (changed && measureRafRef.current == null) {
        paginationLog(`[Pagination] 📏 scheduling metrics flush (rAF)`);
        measureRafRef.current = requestAnimationFrame(() => {
          measureRafRef.current = null;
          setMetricsVersion(v => {
            paginationLog(`[Pagination] 📏 metrics flush → version=${v + 1}`);
            return v + 1;
          });
        });
      }
      return;
    }
    const wasUnmeasured = blockHeightsRef.current[index] == null;
    blockHeightsRef.current[index] = height;
    if (wasUnmeasured) setMeasuredBlockCount(c => c + 1);
  }, [estimate]);

  // ── Lazy refinement: recompute the current page's exact boundaries once the
  // blocks that determine them are measured (greedy — never waits for the
  // whole window). Runs only for 'refine' requests (initial seek, settle, and
  // layout changes); page navigation is instant and never enqueues here. ──
  useEffect(() => {
    if (!estimate || !blocks || blocks.length === 0) return;
    const req = requestRef.current;
    if (!req || req.id !== requestIdRef.current || req.mode !== 'refine') return;
    if (measureEnd <= measureStart) return;

    if (totalCharsRef.current <= 0) {
      let total = 0;
      const prefix: number[] = new Array(blocks.length);
      for (let i = 0; i < blocks.length; i++) {
        prefix[i] = total;
        const b = blocks[i]!;
        if (b.kind === 'text') total += b.text.length;
      }
      totalCharsRef.current = total;
      prefixCharsRef.current = prefix;
      paginationLog(`[Pagination] 📊 fallback prefix rebuild totalChars=${total}`);
    }

    // Anchor: the middle of the requested (possibly estimated) page range. The
    // true page containing the anchor is what the user is looking at — this
    // keeps the refined page stable when the estimate was slightly off.
    const anchor = Math.max(0, Math.min(
      blocks.length - 1,
      Math.floor((req.base + (req.endBase ?? req.base + 1)) / 2),
    ));

    // Backward walk from the anchor to find the true page start.
    const bwd = walkBackwardStart(blocks, measureStart, anchor + 1, availableHeight, blockMetricsRef.current, hardStarts);
    if (bwd.blocked) {
      const missing = missingCount(blockMetricsRef.current, measureStart, anchor + 1);
      if (waitingMissingRef.current !== missing) {
        waitingMissingRef.current = missing;
        paginationLog(`[Pagination] ⏳ refine waiting backward missing=${missing}/${anchor + 1 - measureStart} elapsed=${Date.now() - requestStartedAtRef.current}ms`);
      }
      return;
    }
    if (bwd.needsMore) {
      paginationLog(`[Pagination] ⚙ refine backward needsMore — extending window`);
      const nextStart = Math.max(0, measureStart - WINDOW_LIMIT);
      if (nextStart < measureStart) {
        measureOriginRef.current = nextStart;
        setMeasureStart(nextStart);
        return;
      }
    }
    const trueStart = bwd.needsMore ? 0 : bwd.startIndex;

    // Forward walk from the true start to find the page end.
    const fwd = walkForwardEnd(blocks, trueStart, measureEnd, availableHeight, blockMetricsRef.current, hardStarts);
    if (fwd.blocked) {
      const missing = missingCount(blockMetricsRef.current, trueStart, measureEnd);
      if (waitingMissingRef.current !== missing) {
        waitingMissingRef.current = missing;
        paginationLog(`[Pagination] ⏳ refine waiting forward missing=${missing}/${measureEnd - trueStart} elapsed=${Date.now() - requestStartedAtRef.current}ms`);
      }
      return;
    }
    if (fwd.needsMore) {
      paginationLog(`[Pagination] ⚙ refine forward needsMore — extending window`);
      const nextEnd = Math.min(blocks.length, measureEnd + WINDOW_LIMIT);
      if (nextEnd > measureEnd) {
        setMeasureEnd(nextEnd);
        return;
      }
    }
    const trueEnd = fwd.needsMore ? blocks.length : fwd.endIndex;
    waitingMissingRef.current = -1;
    paginationLog(`[Pagination] ⚙ refine applied page=[${trueStart},${trueEnd}) requested=[${req.base},${req.endBase ?? '?'}) elapsed=${Date.now() - requestStartedAtRef.current}ms`);

    // Re-sample chars-per-page when the layout signature changed so future
    // estimates stay grounded in the real page size.
    const layoutKey = `${contentWidth}:${availableHeight}:${showTranslation ? 1 : 0}:${translationSplit}`;
    if (charsPerPageLayoutRef.current !== layoutKey) {
      charsPerPageLayoutRef.current = layoutKey;
      const sampled = sampleCharsPerPage(
        blocks,
        trueStart,
        Math.min(measureEnd, blocks.length),
        availableHeight,
        blockMetricsRef.current,
        contentWidth,
        hardStarts,
      );
      if (sampled) {
        charsPerPageRef.current = sampled;
        paginationLog(`[Pagination] 📄 charsPerPage sample=${sampled} totalPages=${Math.max(1, Math.ceil(totalCharsRef.current / sampled))}`);
      } else {
        paginationLog(`[Pagination] 📄 charsPerPage sample skipped (no break in window)`);
      }
    }
    if (totalCharsRef.current > 0) {
      setTotalPagesEstimate(Math.max(1, Math.ceil(totalCharsRef.current / Math.max(1, charsPerPageRef.current))));
    }
    setLazyPageStart(trueStart);
    setLazyPageEnd(trueEnd);
    setHasMeasured(true);
    boundariesExactRef.current = true;
    setMeasuring(false);
    requestRef.current = null;
  }, [
    estimate, blocks, measureStart, measureEnd, metricsVersion,
    availableHeight, contentWidth, showTranslation, hardStarts,
  ]);

  // ── Compute page breaks when all blocks have been measured ──
  useEffect(() => {
    if (singlePage) {
      setHasMeasured(true);
      return;
    }
    if (estimate || !blocks || blocks.length === 0) return;
    const heights = blockHeightsRef.current;
    const mets = blockMetricsRef.current;
    // A split-drag / width change re-measures blocks, which can clear (or
    // partially populate) blockMetricsRef while blockHeightsRef still passes
    // a length guard. Accessing an undefined metric here crashed
    // ('Cannot read property height of undefined'). The old `.some(m => m ==
    // null)` guard skips SPARSE holes, so an index that was never measured
    // (its onLayout did not fire yet) slipped through and read `undefined`.
    // Check every index in [0, blocks.length) explicitly so a hole defers the
    // page-break computation until that block is measured, instead of crashing.
    if (heights.length < blocks.length || mets.length < blocks.length) return;
    let hole = -1;
    for (let i = 0; i < blocks.length; i++) {
      if (heights[i] == null || mets[i] == null) { hole = i; break; }
    }
    if (hole >= 0) {
      paginationLog(`[Pagination] ⏳ waiting on unmeasured block ${hole}/${blocks.length} kind=${blocks[hole]?.kind ?? '?'} measured=${measuredBlockCount} t=${Date.now()}`);
      return;
    }

    const breaks: number[] = [];
    let accumulated = 0;

    for (let i = 0; i < blocks.length; i++) {
      const m = blockMetricsRef.current[i]!;
      const gap = i > 0 ? gapBetween(blockMetricsRef.current, i) : 0;
      const h = m.height + gap;
      // SPEC-082 Task 5: a hard page start (new EPUB spine item) begins a new
      // page even if it would fit on the current one.
      if ((hardStarts.has(i) && accumulated > 0) || (accumulated + h > availableHeight && accumulated > 0)) {
        breaks.push(i);
        accumulated = h;
      } else {
        accumulated += h;
      }
    }

    setPageBreaks(breaks);
    // Preserve the reader's place across re-measures (SPEC-077 §10): restore
    // the page containing the anchor block (the visible page's first text
    // block) instead of resetting to page 1 on a window resize / rotation.
    // On a fresh stream anchorBlockRef is 0 → page 1, and the initial-restore
    // effect below re-applies the saved anchor once measurement is done.
    let targetPage = 0;
    const target = Math.max(0, anchorBlockRef.current);
    for (let b = 0; b < breaks.length; b++) {
      if (breaks[b]! <= target) targetPage = b + 1;
      else break;
    }
    setPage(Math.min(targetPage, breaks.length));
    setHasMeasured(true);
  }, [blocks, availableHeight, measuredBlockCount, estimate, hardStarts, singlePage, measureNonce]);

  // ── Measurement stall watchdog (non-estimate readers) ──
  // Until every block has reported its layout, a non-estimate reader shows a
  // loading spinner — there is no estimated page to fall back on. If a block
  // never reports (an onLayout that never fired, a measuring view that was
  // reused instead of remounted after the heights were dropped), that wait is
  // unbounded and the reader looks frozen with no way out but leaving the
  // screen. After MEASURE_STALL_MS with no progress at all, log the state —
  // the missing block indices are the diagnosis — and force the hidden
  // measuring window to remount so every block reports again. Bounded to
  // MAX_MEASURE_STALL_RECOVERIES per block stream so a genuinely unmeasurable
  // stream can't remount in a loop.
  const stallRecoveriesRef = useRef(0);
  const stallLoggedRef = useRef(false);
  useEffect(() => {
    stallRecoveriesRef.current = 0;
    stallLoggedRef.current = false;
  }, [blocks]);
  useEffect(() => {
    if (estimate || !blocks || blocks.length === 0 || hasMeasured) return;
    // Larger streams need longer for their first layout pass; a progress event
    // (measuredBlockCount) restarts this timer, so only a full stop counts.
    const stallMs = MEASURE_STALL_MS + Math.min(8000, blocks.length * 5);
    const armedAt = Date.now();
    const timer = setTimeout(() => {
      const missing: number[] = [];
      for (let i = 0; i < blocks.length; i++) {
        if (blockHeightsRef.current[i] == null || blockMetricsRef.current[i] == null) missing.push(i);
      }
      const missingKeys = missing.slice(0, 8).map(i => `${i}:${blocks[i]?.kind ?? '?'}`).join(',');
      const report =
        `measured=${measuredBlockCount}/${blocks.length} missing=${missing.length}`
        + (missing.length > 0 ? ` [${missingKeys}${missing.length > 8 ? ',…' : ''}]` : '')
        + ` heightsLen=${blockHeightsRef.current.length} metricsLen=${blockMetricsRef.current.length}`
        + ` window=[${measureStart},${measureEnd}) measuredWindow=${measuredWindow} nonce=${measureNonce}`;
      stallRecoveriesRef.current += 1;
      if (stallRecoveriesRef.current > MAX_MEASURE_STALL_RECOVERIES) {
        if (!stallLoggedRef.current) {
          stallLoggedRef.current = true;
          appLog(`[Pagination] 🛑 measurement still stalled after ${MAX_MEASURE_STALL_RECOVERIES} recoveries — ${report}`);
        }
        return;
      }
      appLog(
        `[Pagination] ⚠️ measurement stalled — no block layout for ${Date.now() - armedAt}ms, forcing a measuring-window remount`
        + ` (recovery ${stallRecoveriesRef.current}/${MAX_MEASURE_STALL_RECOVERIES}) ${report}`,
      );
      blockHeightsRef.current = [];
      blockMetricsRef.current = [];
      setMeasuredBlockCount(0);
      waitingMissingRef.current = -1;
      // Make sure the hidden measuring window is (a) mounted — it needs a
      // non-zero measuredWindow — and (b) remounted, so every block re-reports.
      setMeasuredWindow(w => Math.max(w, blocks.length));
      setMeasureNonce(n => n + 1);
    }, stallMs);
    return () => clearTimeout(timer);
  }, [
    estimate, blocks, hasMeasured, measuredBlockCount,
    measureStart, measureEnd, measuredWindow, measureNonce,
  ]);

  // ── Lazy mode: when the real viewport / translation layout changes, keep the
  // current page visible (its boundaries are close) and refine exactly in the
  // background — never show a spinner. ──
  useEffect(() => {
    if (!estimate || !blocks || !hasMeasured || lazyPageStart == null) return;
    const key = `${contentWidth}:${availableHeight}:${showTranslation ? 1 : 0}:${translationSplit}`;
    if (layoutKeyRef.current === key) return;
    paginationLog(`[Pagination] 🔄 layout changed ${layoutKeyRef.current ?? 'none'} → ${key} — keep page visible, refine in background`);
    layoutKeyRef.current = key;
    // Invalidate every measurement: fonts / viewport / translation layout
    // changed, so old heights no longer apply.
    blockMetricsRef.current = [];
    charsPerPageRef.current = 400;
    charsPerPageLayoutRef.current = null;
    setMeasureNonce(n => n + 1);
    setMetricsVersion(v => v + 1);
    boundariesExactRef.current = false;
    startRefine(lazyPageStart, lazyPageEnd);
  }, [
    estimate, blocks, hasMeasured, lazyPageStart, lazyPageEnd,
    contentWidth, availableHeight, showTranslation, translationSplit, startRefine,
  ]);

  // ── When flipping stops, refine the current page's boundaries exactly if
  // they were estimated (flipped beyond the measured window, or a layout
  // change invalidated them). In-window flips were already exact — no jump. ──
  useEffect(() => {
    if (!estimate || !blocks || !interactionSettled) return;
    if (lazyPageStart == null || boundariesExactRef.current) return;
    const req = requestRef.current;
    if (req && req.id === requestIdRef.current && req.mode === 'refine') return;
    boundariesExactRef.current = true; // one refinement per settle
    startRefine(lazyPageStart, lazyPageEnd);
  }, [interactionSettled, estimate, blocks, lazyPageStart, startRefine]);

  // ── Non-lazy readers: invalidate measurements when translation is toggled
  // or the committed side-by-side split changes (SPEC-082 Task 3) ──
  useEffect(() => {
    // A fixed PDF/illustrated EPUB source page has no calculated page breaks.
    // Its live layout reports new geometry; remounting its ScrollView on a
    // translation toggle would discard the user's scroll position (SPEC-150).
    if (estimate || singlePage || !blocks) return;
    const key = `${showTranslation ? 1 : 0}:${translationSplit}`;
    if (layoutKeyRef.current === key) return;
    layoutKeyRef.current = key;
    if (prevShowTranslationRef.current !== showTranslation) {
      prevShowTranslationRef.current = showTranslation;
    }
    setHasMeasured(false);
    setMeasuredBlockCount(0);
    setPageBreaks([]);
    blockHeightsRef.current = [];
    blockMetricsRef.current = [];
    // Same reason as the text reset above: the heights were just dropped, so
    // the hidden measuring window must remount to report them again — a reused
    // measuring view only re-fires onLayout for blocks whose layout changed.
    setMeasureNonce(n => n + 1);
  }, [estimate, singlePage, blocks, showTranslation, translationSplit]);

  // Cancel a pending measurement rAF on unmount.
  useEffect(() => {
    return () => {
      if (measureRafRef.current != null) cancelAnimationFrame(measureRafRef.current);
    };
  }, []);

  // ── Seek to initialAnchor / initialBlockIndex after measurement completes ──
  useEffect(() => {
    if (estimate) return;
    if ((!initialAnchor && initialBlockIndex == null) || !blocks || !hasMeasured) return;
    if (anchorSeenRef.current) return;
    anchorSeenRef.current = true;
    if (pageBreaks.length === 0) return;
    for (let p = 0; p <= pageBreaks.length; p++) {
      const start = p === 0 ? 0 : pageBreaks[p - 1]!;
      const end = p < pageBreaks.length ? pageBreaks[p]! : blocks.length;
      const pageBlocks = blocks.slice(start, end);
      if (initialBlockIndex != null && initialBlockIndex >= start && initialBlockIndex < end) {
        setPage(p); break;
      }
      const hasAnchor = pageBlocks.some((b): b is TextBlock =>
        initialAnchor != null && b.kind === 'text' && (b.type === 'paragraph' || b.type === 'blockquote' || b.type === 'list-item' || b.type === 'heading') && b.text.includes(initialAnchor),
      );
      if (hasAnchor) { setPage(p); break; }
    }
  }, [initialAnchor, initialBlockIndex, blocks, hasMeasured, pageBreaks]);

  // ── Batch lemmatize visible text blocks (per-page) ──
  // Gated on interactionSettled: while the user is rapidly flipping pages we
  // render instant plain text (TokenizedText defer path) and skip the network
  // batch entirely; tokenization runs once flipping stops.
  useEffect(() => {
    if (!interactionSettled) return;
    if (!hasMeasured || !blocks || !visibleBlocks) return;
    const textBlocks = visibleBlocks.filter(
      (b): b is TextBlock => b.kind === 'text' && (b.type === 'paragraph' || b.type === 'blockquote' || b.type === 'list-item' || b.type === 'heading'),
    );
    if (textBlocks.length === 0) return;

    const missing: { idx: number; text: string }[] = [];
    for (const tb of textBlocks) {
      const globalIdx = blocks.indexOf(tb);
      // Visibility-based lazy loading: only tokenize blocks near the viewport;
      // the rest are tokenized as the user scrolls (SPEC-019 O2).
      if (!visibleSet.has(globalIdx)) continue;
      if (!(globalIdx in tokenCache)) missing.push({ idx: globalIdx, text: tb.text });
    }
    if (missing.length === 0) {
      appLog(`[lemmatize] 📦 DECISION settled=${interactionSettled} visible=${visibleSet.size} page=${page} skip=no_missing_blocks`);
      return;
    }

    const gen = ++tokenLoadGenRef.current;
    setLoadingTokens(true);
    const batchStart = Date.now();
    appLog(`[lemmatize] 📦 BATCH REQ l2=${l2Code} blocks=${missing.length} gen=${gen} t=${batchStart}`);

    // Offline Mode: skip the batch endpoint entirely — lemmatizeText() has
    // the same fast path and goes straight to the local fallback chain.
    if (isOfflineModeEnabled()) {
      appLog(`[lemmatize] 📦 OFFLINE-MODE l2=${l2Code} → local per-block lemmatizeText()`);
      void (async () => {
        if (tokenLoadGenRef.current !== gen) return;
        const { lemmatizeText } = await import('@/lib/tokenizer');
        const results = await Promise.all(
          missing.map(m => lemmatizeText(m.text, l2Code)),
        );
        if (tokenLoadGenRef.current !== gen) return;
        setTokenCache(prev => {
          const next = { ...prev };
          missing.forEach((m, i) => { if (results[i]) next[m.idx] = results[i]!; });
          return next;
        });
        setLoadingTokens(false);
      })();
      return;
    }

    const controller = new AbortController();
    lemmatizeAbortRef.current = controller;
    const timeout = setTimeout(() => controller.abort(), 3000);
    fetch(`${PYTHON_API_URL}/lemmatize-normalized/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts: missing.map(m => m.text), l2: l2Code }),
      signal: controller.signal,
    })
      .then(res => res.json())
      .then(data => {
        if (tokenLoadGenRef.current !== gen) return;
        const results: LemmatizedToken[][] = data?.results ?? [];
        const withLemmas = results.filter(r => r?.some(t => t.lemmas.length > 0)).length;
        appLog(`[lemmatize] 📦 BATCH OK l2=${l2Code} results=${results.length} withLemmas=${withLemmas} elapsed=${Date.now() - batchStart}ms`);
        // Tag server tokens with source so the debug metadata is consistent
        // with the single-line lemmatizeFromServer() path (SPEC-018).
        const tagged = results.map(r => r.map(t => ({ ...t, source: 'server' as const })));
        setTokenCache(prev => {
          const next = { ...prev };
          missing.forEach((m, i) => { if (tagged[i]) next[m.idx] = tagged[i]!; });
          return next;
        });
      })
      .catch(async (e: any) => {
        // Offline fallback: lemmatizeText() has server-first-then-local chain.
        // lemmatizeInflight dedup handles concurrent calls for identical text.
        appLog(`[lemmatize] 📦 BATCH FAIL l2=${l2Code} → falling back to per-block lemmatizeText() elapsed=${Date.now() - batchStart}ms`, e?.message ?? e);
        if (tokenLoadGenRef.current !== gen) return;
        const { lemmatizeText } = await import('@/lib/tokenizer');
        const results = await Promise.all(
          missing.map(m => lemmatizeText(m.text, l2Code)),
        );
        if (tokenLoadGenRef.current !== gen) return;
        setTokenCache(prev => {
          const next = { ...prev };
          missing.forEach((m, i) => { if (results[i]) next[m.idx] = results[i]!; });
          return next;
        });
      })
      .finally(() => {
        clearTimeout(timeout);
        if (tokenLoadGenRef.current === gen) setLoadingTokens(false);
      });
  }, [interactionSettled, hasMeasured, page, blocks, pageBreaks, visibleBlocks, tokenCache, l2Code, visibleSet]);

  useLayoutEffect(() => {
    translateGenRef.current++;
    translateAbortRef.current?.abort();
    translateInFlightRef.current = false;
    pageTextKeyRef.current = '';
    translateDoneRef.current = new Set();
    translateEchoRef.current = new Set();
    translateAttemptsRef.current = new Map();
    if (translateRetryTimerRef.current) clearTimeout(translateRetryTimerRef.current);
    translateRetryTimerRef.current = null;
    setBlockTranslations({});
    setTranslationIncomplete(false);
    setIsTranslating(false);
  }, [ownerId]);

  // Stop hidden/disabled work without dropping completed results. Turning
  // translation back on is an explicit new demand (bounded retry generation).
  useLayoutEffect(() => {
    translateGenRef.current++;
    translateAbortRef.current?.abort();
    translateInFlightRef.current=false;
    if(translateRetryTimerRef.current)clearTimeout(translateRetryTimerRef.current);
    translateRetryTimerRef.current=null;
    translateAttemptsRef.current=new Map();
    translateStartedRef.current=0;
    translationTerminalRef.current=false;
    setTranslationIncomplete(false);
    setIsTranslating(false);
  },[showTranslation,demandActive]);

  // ── Auto-translate visible text blocks (per-page) when showTranslation is on ──
  // Fetches in small chunks and only counts non-empty results as done. The
  // server fills LLM-truncated numbered lines with "", so accepting those
  // would permanently skip every paragraph after the cutoff. Missing/failed
  // lines are retried with backoff; each retry is a different numbered subset,
  // so it misses the truncated server-cache entry and gets a fresh translation.
  useEffect(() => {
    if (!interactionSettled) return;
    if (!demandActive || !showTranslation || !hasMeasured || !blocks || !visibleBlocks) return;
    // Translation consumes raw text and can proceed independently of tokenization.
    const textBlocks = visibleBlocks.filter(
      (b): b is TextBlock => b.kind === 'text' && (b.type === 'paragraph' || b.type === 'blockquote' || b.type === 'list-item' || b.type === 'heading'),
    );
    if (textBlocks.length === 0) return;

    // Local indices repeat on every page, so reset per-page progress whenever
    // the page's text-block set changes (navigation, seek, chapter change).
    const pageKey = JSON.stringify([l1Code, l2Code, textBlocks.map(b => [blocks.indexOf(b), b.text])]);
    if (pageTextKeyRef.current !== pageKey) {
      translationLogger.log(`textBlocks=${textBlocks.length} — decision: reset per-page translation state`);
      pageTextKeyRef.current = pageKey;
      translateStartedRef.current=0;
      translationTerminalRef.current=false;
      translateGenRef.current++;
      translateInFlightRef.current = false;
      translateDoneRef.current = new Set();
      translateEchoRef.current = new Set();
      translateAttemptsRef.current = new Map();
      translateRetryDelayRef.current = 1000;
      if (translateRetryTimerRef.current) {
        clearTimeout(translateRetryTimerRef.current);
        translateRetryTimerRef.current = null;
      }
      setBlockTranslations({});
      setTranslationIncomplete(false);
    }

    const pending: { localIdx: number; globalIdx: number; text: string }[] = [];
    for (let i = 0; i < textBlocks.length; i++) {
      if (translateDoneRef.current.has(i) || (translateAttemptsRef.current.get(i)??0)>=MAX_TRUNCATED_ATTEMPTS) continue;
      pending.push({ localIdx: i, globalIdx: blocks.indexOf(textBlocks[i]), text: textBlocks[i].text });
    }
    if (pending.length === 0 || translateInFlightRef.current || translationTerminalRef.current) return;
    if (!translateStartedRef.current) translateStartedRef.current=Date.now();
    const remaining=TRANSLATE_BUDGET_MS-(Date.now()-translateStartedRef.current);
    if(remaining<=0){
      translationTerminalRef.current=true;
      setIsTranslating(false);
      setTranslationIncomplete(true);
      return;
    }

    // A bad numbered-array result may be cached. Use the existing distinct
    // authenticated single-text request only for a confirmed one-line echo.
    const echo = pending.find(p => translateEchoRef.current.has(p.localIdx) && !/[\r\n]/.test(p.text));
    let chunk = echo ? [echo] : pending.slice(0, TRANSLATE_CHUNK_SIZE);
    const canonical = !echo && process.env.EXPO_PUBLIC_LP_PARAGRAPH_CACHE_ENABLED === '1' && canonicalTranslation && !singlePage
      ? canonicalParagraphGroups(
          blocks.flatMap((block,i)=>block.kind==='text'&&block.text.trim()? [{id:String(i),text:block.text}]:[]),
          chunk.map(p=>String(p.globalIdx)),
        )?.[0]
      : undefined;
    if(canonical)chunk=chunk.slice(0,canonical.texts.length);
    chunk.forEach(p=>translateAttemptsRef.current.set(p.localIdx,(translateAttemptsRef.current.get(p.localIdx)??0)+1));
    const gen = ++translateGenRef.current;
    translateInFlightRef.current = true;
    setTranslationIncomplete(false);
    setIsTranslating(true);
    const queuedAt = Date.now();
    let madeProgress = false;
    let authorizationFailed = false;
    translationLogger.log(
      `request chunk=${chunk.length} pending=${pending.length} local=[${chunk.map(p => p.localIdx).join(',')}] global=[${chunk.map(p => p.globalIdx).join(',')}] l1=${l1Code} l2=${l2Code} t=${queuedAt}`,
    );
    const fetchStart = Date.now();

    const controller = new AbortController();
    translateAbortRef.current = controller;
    const timeout = setTimeout(() => controller.abort(), remaining);
    fetcher(`${PYTHON_API_URL}/${echo ? 'translate' : 'translate_array'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(echo ? { text: echo.text, l1: l1Code, l2: l2Code } : { texts: chunk.map(p => p.text), l1: l1Code, l2: l2Code, ...(canonical?{paragraph_context:canonical.paragraph_context}:{}) }),
      signal: controller.signal,
    })
      .then(async res => {
        if (res.status === 401) authorizationFailed = true;
        if (!res.ok) throw new Error(`translate_array HTTP ${res.status}`);
        return res.json() as Promise<{ translated_texts?: unknown; translated_text?: unknown }>;
      })
      .then(data => {
        if (translateGenRef.current !== gen) return;
        const receivedAt = Date.now();
        const translated = echo ? [data?.translated_text] : Array.isArray(data?.translated_texts) && data.translated_texts.length===chunk.length ? data.translated_texts : [];
        const additions: Record<number, string> = {};
        const missing: { localIdx: number; globalIdx: number; text: string }[] = [];
        const suspected: { localIdx: number; globalIdx: number; text: string; attempts?: number; acceptedAfter?: number }[] = [];
        chunk.forEach((p, i) => {
          const tr = typeof translated[i] === 'string' ? translated[i] : '';
          if (tr.trim().length === 0 || tr.replace(/\r\n/g,'\n').split('\n').length!==p.text.replace(/\r\n/g,'\n').split('\n').length) {
            missing.push(p);
            translationLogger.log(`reject block=${p.globalIdx} local=${p.localIdx} reason=empty_response`);
            return;
          }
          if (isMostlySourceEcho(p.text, tr, l1Code, l2Code)) {
            translateEchoRef.current.add(p.localIdx);
            missing.push(p);
            translationLogger.log(`reject block=${p.globalIdx} local=${p.localIdx} reason=source_echo`);
            return;
          }
          if (isSuspectedTruncated(p.text, tr, l1Code, l2Code)) {
            const attempts = translateAttemptsRef.current.get(p.localIdx) ?? 0;
            suspected.push({ ...p, attempts });
            translationLogger.log(`suspect block=${p.globalIdx} local=${p.localIdx} attempt=${attempts} srcChars=${p.text.length} trChars=${tr.length}`);
            return;
          }
          additions[p.localIdx] = tr;
          translateDoneRef.current.add(p.localIdx);
          translateEchoRef.current.delete(p.localIdx);
          const srcLines = Math.max(1, Math.ceil(p.text.length / 50));
          const trLines = Math.max(1, Math.ceil(tr.length / 50));
          translationLogger.log(
            `accept block=${p.globalIdx} local=${p.localIdx} reason=ok srcChars=${p.text.length} trChars=${tr.length} srcLines≈${srcLines} trLines≈${trLines}${trLines > srcLines ? ' ⚠️ taller-than-skeleton' : ''}`,
          );
        });
        madeProgress = Object.keys(additions).length > 0;
        if (madeProgress) {
          setBlockTranslations(prev => ({ ...prev, ...additions }));
        }
        const processedAt = Date.now();
        translationLogger.log(
          `response fetch=${receivedAt - fetchStart}ms process=${processedAt - receivedAt}ms total=${processedAt - queuedAt}ms got=${translated.length} added=${Object.keys(additions).length} done=${translateDoneRef.current.size}/${textBlocks.length}`
          + (missing.length > 0
            ? ` missing=[${missing.map(p => `${p.localIdx}:${p.globalIdx}`).join(',')}]`
            : '')
          + (suspected.length > 0
            ? ` suspectedTruncated=[${suspected.map(p => `${p.localIdx}:${p.globalIdx}${p.acceptedAfter ? `(acceptedAfter${p.acceptedAfter})` : `(attempt${p.attempts})`}`).join(',')}]`
            : ''),
        );
      })
      .catch((e: any) => {
        translationLogger.logwarn(`request failed fetch=${Date.now() - fetchStart}ms total=${Date.now() - queuedAt}ms local=[${chunk.map(p => p.localIdx).join(',')}] global=[${chunk.map(p => p.globalIdx).join(',')}]:`, e?.message ?? e);
      })
      .finally(() => {
        clearTimeout(timeout);
        if (translateGenRef.current !== gen) return;
        translateInFlightRef.current = false;
        // Keep going until every visible paragraph has a non-empty translation.
        // Back off only when a pass made no progress (failed / all-empty).
        if (authorizationFailed) {
          translationTerminalRef.current=true;
          setIsTranslating(false);
          setTranslationIncomplete(translateDoneRef.current.size < textBlocks.length);
          return;
        }
        const unfinished=textBlocks.some((_,i)=>!translateDoneRef.current.has(i)&&(translateAttemptsRef.current.get(i)??0)<MAX_TRUNCATED_ATTEMPTS);
        if (unfinished && Date.now()-translateStartedRef.current<TRANSLATE_BUDGET_MS) {
          const delay = madeProgress ? 1000 : translateRetryDelayRef.current;
          if (!madeProgress) {
            translateRetryDelayRef.current = Math.min(15000, delay * 2);
          }
          translationLogger.log(
            `retry scheduled in=${delay}ms pending=${textBlocks.length - translateDoneRef.current.size}`
            + ` blocks=[${pending.map(p => `${p.localIdx}:${p.globalIdx}`).join(',')}]`,
          );
          if (translateRetryTimerRef.current) clearTimeout(translateRetryTimerRef.current);
          translateRetryTimerRef.current = setTimeout(() => {
            translateRetryTimerRef.current = null;
            setTranslateRetry(c => c + 1);
          }, Math.min(delay, Math.max(0,TRANSLATE_BUDGET_MS-(Date.now()-translateStartedRef.current))));
          // Stay in the "translating" state during the backoff gap so the
          // skeleton bars don't flicker between chunks.
          setIsTranslating(true);
        } else {
          setIsTranslating(false);
          const missingCount = textBlocks.length - translateDoneRef.current.size;
          translationTerminalRef.current = missingCount > 0;
          setTranslationIncomplete(missingCount > 0);
          translationLogger.log(missingCount > 0
            ? `incomplete — ${missingCount} of ${textBlocks.length} visible paragraphs unresolved`
            : `complete — all ${textBlocks.length} visible paragraphs translated`);
        }
      });
  }, [interactionSettled, visibleBlocks, hasMeasured, showTranslation, blocks, l1Code, l2Code, translateRetry, ownerId, fetcher, demandActive, canonicalTranslation, singlePage]);

  // An explicit user retry renews demand only for missing paragraphs.
  const retryTranslations = useCallback(() => {
    if (!ownerId || !showTranslation || !demandActive || !translationIncomplete || translateInFlightRef.current) return;
    translateAttemptsRef.current = new Map();
    translateStartedRef.current = 0;
    translateRetryDelayRef.current = 1000;
    translationTerminalRef.current = false;
    setTranslationIncomplete(false);
    setTranslateRetry(c => c + 1);
  }, [ownerId, showTranslation, demandActive, translationIncomplete]);

  // Clear the retry timer if the hook unmounts.
  useEffect(() => {
    return () => {
      if (translateRetryTimerRef.current) clearTimeout(translateRetryTimerRef.current);
    };
  }, []);

  // Clear the settle timer if the hook unmounts.
  useEffect(() => {
    return () => {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      if (renderCommitTimerRef.current) clearTimeout(renderCommitTimerRef.current);
      lemmatizeAbortRef.current?.abort();
      translateAbortRef.current?.abort();
    };
  }, []);

  // ── Page navigation ──
  // Estimate mode: turns are instant — the break is computed from already
  // measured metrics when possible, else a char-count estimate. No spinner,
  // no measurement wait; exact re-measurement runs in the background once the
  // user stops flipping.
  const prevPage = useCallback(() => {
    if (estimate) {
      if (!blocks || lazyPageStart == null || lazyPageStart <= 0) return;
      paginationLog(`[Pagination] ◀ prevPage currentPage=${page} start=${lazyPageStart} t=${Date.now()}`);
      applyEstimatedPage('backward', lazyPageStart, page);
      return;
    }
    if (page <= 0) return;
    setPage(p => p - 1);
    setBlockTranslations({});
    setTranslationIncomplete(false);
  }, [estimate, blocks, lazyPageStart, page, applyEstimatedPage]);

  const nextPage = useCallback(() => {
    if (estimate) {
      if (!blocks || lazyPageEnd == null || lazyPageEnd >= blocks.length) return;
      paginationLog(`[Pagination] ▶ nextPage currentPage=${page} start=${lazyPageStart} end=${lazyPageEnd} t=${Date.now()}`);
      applyEstimatedPage('forward', lazyPageEnd, page + 2);
      return;
    }
    if (page >= totalPages - 1) return;
    setPage(p => p + 1);
    setBlockTranslations({});
    setTranslationIncomplete(false);
  }, [estimate, blocks, lazyPageEnd, page, totalPages, applyEstimatedPage]);

  const goToPage = useCallback((target: number) => {
    if (estimate) {
      if (!blocks) return;
      const clamped = Math.max(0, Math.min(target, Math.max(0, totalPages - 1)));
      if (clamped === page) return;
      const targetChars = Math.min(
        totalCharsRef.current,
        clamped * Math.max(1, charsPerPageRef.current),
      );
      let lo = 0;
      let hi = blocks.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if ((prefixCharsRef.current[mid] ?? 0) > targetChars) hi = mid;
        else lo = mid + 1;
      }
      const base = Math.max(0, lo - 1);
      paginationLog(`[Pagination] 🔢 goToPage target=${clamped} chars=${targetChars} → block ${base} t=${Date.now()}`);
      applyEstimatedPage('forward', base, clamped + 1);
      return;
    }
    const clamped = Math.max(0, Math.min(target, totalPages - 1));
    if (clamped === page) return;
    setPage(clamped);
    setBlockTranslations({});
    setTranslationIncomplete(false);
  }, [estimate, blocks, page, totalPages, applyEstimatedPage]);

  // ── Map a global block index to the page that contains it (in-book search) ──
  const blockPage = useCallback((blockIndex: number): number => {
    if (estimate) {
      if (!blocks) return 0;
      if (lazyPageStart != null && blockIndex >= lazyPageStart
        && (lazyPageEnd == null || blockIndex < lazyPageEnd)) {
        return page;
      }
      return lazyPageForBlock(blockIndex) - 1;
    }
    if (pageBreaks.length === 0 || !blocks) return 0;
    for (let p = 0; p <= pageBreaks.length; p++) {
      const start = p === 0 ? 0 : pageBreaks[p - 1]!;
      const end = p < pageBreaks.length ? pageBreaks[p]! : blocks.length;
      if (blockIndex >= start && blockIndex < end) return p;
    }
    return 0;
  }, [estimate, blocks, lazyPageStart, lazyPageEnd, lazyPageForBlock, page, pageBreaks]);

  /** Jump directly to a global block — used by search/TOC/link navigation. */
  const goToBlock = useCallback((blockIndex: number) => {
    if (!blocks || blockIndex < 0 || blockIndex >= blocks.length) return;
    setBlockTranslations({});
    setTranslationIncomplete(false);
    if (estimate) {
      paginationLog(`[Pagination] 🎯 goToBlock block=${blockIndex} estimatedPage=${lazyPageForBlock(blockIndex)} t=${Date.now()}`);
      applyEstimatedPage('forward', blockIndex, lazyPageForBlock(blockIndex));
      return;
    }
    const targetPage = blockPage(blockIndex);
    if (targetPage !== page) setPage(targetPage);
  }, [blocks, estimate, lazyPageForBlock, applyEstimatedPage, blockPage, page]);

  // ── Report anchor / block index on page change (matches web ReaderPanel) ──
  useEffect(() => {
    if (prevPageRef.current === page || (!onAnchorChange && !onBlockChange)) return;
    prevPageRef.current = page;
    const first = visibleBlocks?.find(
      (b): b is TextBlock => b.kind === 'text' && (b.type === 'paragraph' || b.type === 'blockquote' || b.type === 'list-item' || b.type === 'heading'),
    );
    if (!first) return;
    onAnchorChange?.(first.text.slice(0, 40));
    const globalIdx = blocks?.indexOf(first) ?? -1;
    if (globalIdx >= 0) {
      anchorBlockRef.current = globalIdx;
      onBlockChange?.(globalIdx);
    }
  }, [page, visibleBlocks, onAnchorChange, onBlockChange, blocks]);

  // Reuse the measurements already available to normal navigation; never
  // mount another measuring window or request OCR/tokenization for prefetch.
  const boundariesExact = boundariesExactRef.current;
  const nextPageFirstSentences = useMemo(() => {
    if (singlePage || !blocks || !hasMeasured || measuring || !renderCommitted) return undefined;
    if (estimate) {
      return boundariesExact && lazyPageEnd != null
        ? readerSpeechNextMeasuredPage(blocks, lazyPageEnd, measureEnd, availableHeight, blockMetricsRef.current, hardStarts)
        : undefined;
    }
    return page < pageBreaks.length
      ? readerSpeechFirstSentences(blocks.slice(pageBreaks[page]!, pageBreaks[page + 1] ?? blocks.length))
      : undefined;
  }, [singlePage, blocks, hasMeasured, measuring, renderCommitted, estimate,
    boundariesExact, lazyPageEnd, measureEnd, availableHeight, hardStarts, page, pageBreaks,
    metricsVersion, measuredBlockCount]);

  return {
    blocks, visibleBlocks, page, totalPages, hasMeasured, nextPageFirstSentences,
    loadingTokens, tokenCache, blockTranslations: ownerId ? blockTranslations : {}, isTranslating: !!ownerId && isTranslating,
    translationIncomplete: !!ownerId && showTranslation && demandActive && translationIncomplete, retryTranslations,
    prevPage, nextPage, goToPage, goToBlock, blockPage, handleMeasureBlock,
    onVisibleBlocksChange, handleViewportLayout, contentWidth,
    measuredWindow, measureStart, measureEnd, measureNonce,
    hasPrev: estimate
      ? (lazyPageStart != null && lazyPageStart > 0)
      : page > 0,
    hasNext: estimate
      ? (lazyPageEnd != null && blocks != null && lazyPageEnd < blocks.length)
      : page < totalPages - 1,
    /** True while the user is actively flipping — the reader renders visible
     *  pages as plain text (fast) and defers tokenized/translated rendering
     *  until flipping stops. */
    flipping: !renderCommitted,
    /** True while an exact re-measure is in flight. */
    measuring,
    /** Total measured content height (sum of block heights) once measured — the
     *  tokenizer test uses it to clamp the card height so short text doesn't
     *  leave a tall blank pane (SPEC-087). 0 when not measured. */
    contentHeight: hasMeasured ? blockHeightsRef.current.reduce<number>((acc, h) => acc + (h ?? 0), 0) : 0,
  };
}
