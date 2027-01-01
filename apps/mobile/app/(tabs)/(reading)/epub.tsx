import { useReducedMotion, useUiMotion } from '@/hooks/use-ui-motion';
import { useStudySurface } from '@/lib/study-time';
import { listShelf, updateShelfMetadata } from '@/lib/shelf-sync';
import { getBookCover } from '@/lib/book-cover-cache';
import { loadSavedSourceCandidates } from '@/lib/saved-source-candidates';
import { resolveMobileDestination } from '@/lib/saved-source-navigation';
import { useMobileLocalHandle } from '@/lib/saved-source-local';
import { savedPageReady, runSavedBookLanding, type SavedBookLandingPhase } from '@/lib/saved-book-landing';
import { mobileEpubCapture, findSavedQuote, peekSavedSourceIntent, finishSavedSourceIntent, type SourceIntent } from '@/lib/saved-source-navigation';
import { useAuth } from '@/contexts/AuthContext';
import { sha256FileHex } from '@/lib/book-hash';
import { KeyboardHeightSpacer } from '@/components/ui/keyboard-height-spacer';
import { useReaderOverlay, useReaderOverlayForeground } from '@/hooks/use-reader-overlay';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Image, ActivityIndicator, Modal, Animated, ScrollView, useWindowDimensions, Linking, AppState, Alert } from 'react-native';
import { Button, buttonTextClass } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { useFocusEffect, useLocalSearchParams, useNavigation, router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEpub } from '@/hooks/use-epub';
import { isOfflineModeEnabled } from '@/lib/offline-mode';
import { getConnectivity, subscribeConnectivity } from '@/lib/connectivity';
import { useBookCovers } from '@/hooks/use-book-covers';
import { useShelf } from '@/hooks/use-shelf';
import { useEpubPagination } from '@/hooks/use-epub-pagination';
import { readerLeadingPx, READER_DEFAULT_LEADING, CONTENT_CONTAINER_WIDTH } from '@/lib/reader-layout';
import { EpubChapterSidebar } from '@/components/reader/epub-chapter-sidebar';
import { EpubSearchPanel } from '@/components/reader/EpubSearchPanel';
import { EpubCover } from '@/components/reader/EpubCover';
import { EpubBookshelf, type AvailabilityToggle } from '@/components/reader/EpubBookshelf';
import { ShelfFirstEnablePrompt, useFirstEnable } from '@/components/reader/ShelfFirstEnablePrompt';
import { PaginatedReader } from '@/components/reader/PaginatedReader';
import { PdfReaderPanel } from '@/components/reader/PdfReaderPanel';
import { ReaderAskAiSheet } from '@/components/reader/ReaderAskAiSheet';
import { READER_ASK_AI_EPUB_PRESETS, type ReaderAiContent } from '@langplayer/utils';
import { Header } from '@/components/layout/Header';
import { ReaderChromeProvider, useReaderChrome } from '@/contexts/ReaderChromeContext';
import { BookOpen, PanelTopOpen, X, ChevronLeft, ChevronRight, ArrowLeft, Trash2, CloudOff } from 'lucide-react-native';
import { baseCode } from '@langplayer/utils';
import {
  ebookShelf,
  EBOOK_SYNC_MAX_BYTES,
  FREE_SHELF_PER_LANGUAGE,
  PRO_SHELF_PER_LANGUAGE,
  type ShelfItem,
} from '@langplayer/shared';
import { libraryFileUri } from '@/lib/epub-store';
import {
  maxSizeMb,
  planShelfItems,
  type ShelfCandidate,
  type ShelfRemoval,
} from '@/lib/shelf-plan';
import { ICON_MUTED, ICON_DESTRUCTIVE } from '@/lib/theme-colors';
import { translationLogger, log, logwarn } from '@/lib/logger';
import { isReaderTapSuppressed, suppressReaderTap } from '@/lib/reader-tap-guard';
import { PYTHON_API_URL } from '@/lib/api-url';
import type { BookLocation, TocMarker } from '@/lib/epub-book';

/** Persist the reading location this long after the last page turn. Rapid
 *  flipping would otherwise write to disk on every single turn. */
const SAVE_LOCATION_DEBOUNCE_MS = 800;

type BookAttempt = { token: string; intent: SourceIntent; phase: SavedBookLandingPhase };

export default function EpubReaderScreen() {
  const { view, savedSource } = useLocalSearchParams<{ view?: string; savedSource?: string }>();
  const { user }=useAuth();
  const ownerRef=useRef(user?.id); ownerRef.current=user?.id;
  const [sourceTarget,setSourceTarget]=useState<(SourceIntent&{routeToken:string})|null>(null);
  const sourceAttempt = useRef<BookAttempt | null>(null);
  const sourceHandled=useRef<string|null>(null);
  const navigation = useNavigation();
  const { l1Lang, l2Lang } = useLanguage();
  const { display, updateDisplay, getL2, updateL2, tokenizedText } = useSettingsContext();
  const t = useT();
  // Translation lines are PER-L2 (`l2[code].display.translation`).
  const showTranslation = getL2(l2Lang.code).display.translation;
  // The account's shelf (SPEC-130). Created before `useEpub` because the import
  // pipeline uploads through it: the book is on the server by the time the
  // import progress bar completes.
  const shelf = useShelf(true);
  const booksFirstEnable = useFirstEnable('books');
  const epub = useEpub(l2Lang.code, { uploadBook: shelf.syncImportedBook });
  const { items, accountLoaded, isOffline, refresh } = shelf;
  const { local, remote, missingCovers } = useMemo(
    () => ebookShelf(epub.books, items, accountLoaded, isOffline, book => book.bookId),
    [epub.books, items, accountLoaded, isOffline],
  );
  useBookCovers(savedSource ? [] : missingCovers);
  // Enrich the owner-scoped cloud shelf from already-known counts, including
  // those learned during offline reading. Never download remote PDFs here.
  const pageCountAttempts = useRef(new Set<string>());
  useEffect(() => {
    pageCountAttempts.current.clear();
  }, [user?.id]);
  useEffect(() => {
    const owner = user?.id;
    if (!owner || !accountLoaded || savedSource || isOfflineModeEnabled() || getConnectivity() === 'offline') return;
    let cancelled = false;
    void (async () => {
      for (const book of epub.books) {
        if (cancelled || ownerRef.current !== owner) break;
        if (!book.bookId || !book.pdfPageCount || book.format !== 'pdf') continue;
        const row = items.find(item => item.kind === 'ebook' && item.sha256 === book.bookId);
        // Undefined means the current server does not support the field yet.
        if (row?.pdfPageCount !== null) continue;
        const key = JSON.stringify([owner, book.bookId, book.pdfPageCount]);
        if (pageCountAttempts.current.has(key)) continue;
        pageCountAttempts.current.add(key);
        try {
          await updateShelfMetadata(book.bookId, 'ebook', { pdfPageCount: book.pdfPageCount });
        } catch {
          pageCountAttempts.current.delete(key);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [accountLoaded, epub.books, items, savedSource, user?.id]);

  // The tab stays mounted while other readers or devices change the shelf.
  const retryFailed = useRef(() => {});
  retryFailed.current = () => {
    if (savedSource || !accountLoaded || isOfflineModeEnabled() || getConnectivity() === 'offline') return;
    for (const id of epub.failedUploads) {
      const book = local.find(entry => entry.id === id);
      if (book && !book.unavailable && !shelf.isOnShelf(book.bookId ?? '')) epub.retryUpload(id);
    }
  };
  const previouslyFocused = useRef(false);
  useFocusEffect(useCallback(() => {
    const check = () => {
      if (AppState.currentState === 'active' && getConnectivity() !== 'offline' && !isOfflineModeEnabled()) {
        void refresh();
      }
    };
    if (previouslyFocused.current) {
      check();
      retryFailed.current();
    }
    previouslyFocused.current = true;
    const sub = AppState.addEventListener('change', check);
    const unsubscribe = subscribeConnectivity(state => {
      if (state === 'online') {
        check();
        retryFailed.current();
      }
    });
    const timer = setInterval(check, 30_000);
    return () => {
      sub.remove();
      unsubscribe();
      clearInterval(timer);
    };
  }, [refresh]));

  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { setImmersed } = useReaderChrome();
  // Reader translation goes side-by-side from md (>=768px) — portrait iPads.
  const { isMd } = useResponsive();

  // Right-edge alignment for the chromeless "show toolbars" / "close" buttons:
  // the reader's text column is clamped to CONTENT_CONTAINER_WIDTH and centred
  // with leading margins on both sides, and the per-block action-menu trigger
  // (⋮) sits at the content column's right edge. The close button's right edge
  // must line up with it, so its offset from the screen's right edge equals
  // max(leading, (windowWidth − CONTENT_CONTAINER_WIDTH) / 2).
  const closeRightMargin = useMemo(() => {
    const leadingPx = readerLeadingPx(
      tokenizedText.zoom,
      tokenizedText.leading ?? READER_DEFAULT_LEADING,
    );
    return Math.max(leadingPx, (windowWidth - CONTENT_CONTAINER_WIDTH) / 2);
  }, [tokenizedText.zoom, tokenizedText.leading, windowWidth]);

  /** Top strip reserved for the app-header chrome + the muted chapter title:
   *  header (insets.top + 57) + 8 clearance + 16 title line + 8 breathing
   *  room (SPEC-085 §6.2) — the dropped-down header never obscures content. */
  const TOP_CHROME_RESERVE = insets.top + 112;
  /** Bottom strip reserved for the pagination-bar chrome + the muted page
   *  count: bar (27 + insets.bottom) + 8 clearance + 16 counter line + 8
   *  breathing room (SPEC-085 §6.2) — the bottom bar never covers the counter. */
  const BOTTOM_CHROME_RESERVE = 59 + insets.bottom;

  const [openingId, setOpeningId] = useState<string | null>(null);
  /** Synchronous open guard — the `openingId` STATE is stale in the render
   *  closure, so a tap landing before the state commit (or the mount-time
   *  auto-open racing a manual tap) would launch two concurrent opens, and the
   *  losing one's error path kicks the reader back to the bookshelf. A ref is
   *  set before the state update closes that window (web parity). */
  const openingIdRef = useRef<string | null>(null);
  const [location, setLocation] = useState<BookLocation | null>(null);
  const [seekBlock, setSeekBlock] = useState<number | null>(null);
  /** Active search-match highlight (block + char range), if any. */
  const [highlight, setHighlight] = useState<{ blockIndex: number; start: number; end: number } | null>(null);
  /** Immersive reader chrome: hidden by default, toggled by tapping blank space. */
  const [chromeVisible, setChromeVisible] = useState(false);
  /** TOC and Search are modals now (the sidebar is gone). */
  const [tocOpen, setTocOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  /** Reader "Ask AI" summary chat. */
  const [askAiOpen, setAskAiOpen] = useState(false);
  const [currentPageText, setCurrentPageText] = useState('');
  /** Reader "Ask AI" content (SPEC-087 §7.1): the full book is preloaded as
   *  follow-up context (`text`), while the page/chapter/book-up-to-chapter
   *  presets stay scoped to their own ranges. Derived from the whole-book
   *  block stream + TOC chapter boundaries at the current block. */
  const epubAskAiContent = useMemo<ReaderAiContent>(() => {
    const blocks = epub.blocks ?? [];
    const textOf = (s: number, e: number) =>
      blocks.slice(s, e).map((b: any) => b.text ?? '').join('\n\n');
    const bi = location?.blockIndex ?? 0;
    const bounds = (epub.chapterLabels ?? [])
      .map((c) => c.blockIndex)
      .filter((i) => i >= 0)
      .sort((a, b) => a - b);
    let s = 0;
    for (const i of bounds) if (i <= bi) s = i;
    let e = blocks.length;
    for (const i of bounds) if (i > bi) { e = i; break; }
    return {
      text: textOf(0, blocks.length),
      page: currentPageText,
      chapter: textOf(s, e),
      bookUpToChapter: textOf(0, e),
    };
  }, [epub.blocks, epub.chapterLabels, location?.blockIndex, currentPageText]);
  /** Pre-fill the search (quote chips) — `searchNonce` re-applies the query. */
  const [searchQuery, setSearchQuery] = useState('');
  const [searchNonce, setSearchNonce] = useState(0);
  const locationRef = useRef<BookLocation | null>(null);
  const historyRef = useRef<BookLocation[]>([]);
  /** The page each history entry was pushed FROM, parallel to historyRef —
   *  labels the "Back to page {n}" button (1-based, like the page counter). */
  const historyPageRef = useRef<number[]>([]);
  /** Whether a jump is undoable (drives the chromeless Back-to-page button). */
  const [canJumpBack, setCanJumpBack] = useState(false);
  /** Latest page the pagination reported (for the button label). */
  const [currentPage, setCurrentPage] = useState(1);
  const pendingJumpRef = useRef<BookLocation | null>(null);
  const saveLocationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Auto-open the last-read book once per mount (returning to the epub
   *  screen resumes reading instead of landing on the bookshelf). An explicit
   *  Close keeps the shelf for the rest of this session. */
  const autoOpenedRef = useRef(false);

  useEffect(() => { locationRef.current = location; }, [location]);


  /** Persist the current position — debounced so rapid flipping doesn't write
   *  the location to disk on every turn. Flushed on close/unmount/background.
   *  Returns the in-flight write so a caller (close) can await it before the
   *  book's final progress row is queued. */
  const flushSaveLocation = useCallback((): Promise<void> => {
    if (saveLocationTimerRef.current) {
      clearTimeout(saveLocationTimerRef.current);
      saveLocationTimerRef.current = null;
      const cur = locationRef.current;
      if (cur) return epub.saveLocation(cur);
    }
    return Promise.resolve();
  }, [epub]);

  // Flush any pending save when the screen unmounts (tab switch).
  useEffect(() => {
    return () => {
      void flushSaveLocation();
    };
  }, [flushSaveLocation]);

  // Flush on background too (`flushSaveLocation` gets a new identity each render
  // because it closes over the hook object, so it is reached through a ref: the
  // AppState subscription must not be torn down and re-added on every render).
  const flushSaveLocationRef = useRef(flushSaveLocation);
  useEffect(() => {
    flushSaveLocationRef.current = flushSaveLocation;
  }, [flushSaveLocation]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') void flushSaveLocationRef.current();
    });
    return () => sub.remove();
  }, []);

  const openMeta=epub.books.find(b=>b.id===epub.openBookId);
  const localSource=useMobileLocalHandle(user?.id,openMeta?.format==='pdf'||/\.pdf$/i.test(openMeta?.fileName??'')?'pdf':'epub',openMeta?.id,openMeta?.addedAt,openMeta?.bookId);
  const hasBook = epub.openBookId != null;

  const pagination = useEpubPagination({
    canonicalTranslation: true,
    text: '',
    l1Code: l1Lang.code,
    l2Code: l2Lang.code,
    showTranslation,
    translationSplit: display.translationSplit,
    resetKey: epub.openBookId,
    preParsedBlocks: epub.blocks,
    initialBlockIndex: seekBlock,
    onBlockChange: useCallback((blockIndex: number) => {
      const loc: BookLocation = { blockIndex, offset: 0 };
      setLocation(loc);
      // Debounce persistence: rapid page flipping would otherwise write the
      // reading location to disk on every turn. Flushed on close/unmount.
      if (savedSource && sourceAttempt.current) return;
      if (saveLocationTimerRef.current) clearTimeout(saveLocationTimerRef.current);
      saveLocationTimerRef.current = setTimeout(() => {
        saveLocationTimerRef.current = null;
        void epub.saveLocation(loc);
      }, SAVE_LOCATION_DEBOUNCE_MS);
    }, [epub, savedSource]),
    estimate: true,
    // The reader fills the screen with the top/bottom chrome strips reserved
    // as padding — the paginator measures against the true remaining height
    // (viewportReserve only seeds the pre-layout fallback).
    viewportReserve: { top: TOP_CHROME_RESERVE, bottom: BOTTOM_CHROME_RESERVE },
  });

  // Track the 1-based page for the chromeless "Back to page {n}" label.
  // pagination.page is 0-based (the reader's pageInfoOverlay adds 1).
  useEffect(() => {
    setCurrentPage((p) => (pagination.page + 1 === p ? p : pagination.page + 1));
  }, [pagination.page]);

  // Seek to the resume location once the reader enters content (cover tap or
  // straight-to-content bookshelf open).
  useEffect(() => {
    if (!epub.openBookId) { setSeekBlock(null); return; }
    setSeekBlock(epub.coverTapped ? (epub.initialLocation?.blockIndex ?? null) : null);
  }, [epub.openBookId, epub.coverTapped, epub.initialLocation]);

  // ── Navigation ──
  const pushHistory = useCallback(() => {
    const cur = locationRef.current;
    if (!cur) return;
    const stack = historyRef.current;
    const last = stack[stack.length - 1];
    if (last && last.blockIndex === cur.blockIndex) return;
    historyRef.current = [...stack, cur].slice(-50);
    historyPageRef.current = [...historyPageRef.current, paginationRef.current.page].slice(-50);
    setCanJumpBack(true);
  }, []);

  // Stable refs to the epub/pagination objects so callbacks passed down to
  // every reader token (onOpenLink) keep a stable identity. The hook returns
  // a fresh object each render; depending on it directly made onOpenLink a new
  // function every render, defeating TokenizedText's memoization and forcing
  // the whole reader page to re-render on every scroll/sync update.
  const epubRef = useRef(epub);
  epubRef.current = epub;
  const paginationRef = useRef(pagination);
  paginationRef.current = pagination;

  const jumpToBlock = useCallback((loc: BookLocation | null) => {
    if (!loc) return;
    pendingJumpRef.current = loc;
    const p = paginationRef.current;
    if (p.hasMeasured) {
      pendingJumpRef.current = null;
      p.goToBlock(loc.blockIndex);
    }
    setLocation(loc);
  }, []);

  // Apply a jump queued while whole-book measurement was still running.
  useEffect(() => {
    if (!pagination.hasMeasured || !pendingJumpRef.current) return;
    const loc = pendingJumpRef.current;
    pendingJumpRef.current = null;
    pagination.goToBlock(loc.blockIndex);
  }, [pagination.hasMeasured, pagination]);

  const jumpToMarker = useCallback((marker: TocMarker | null) => {
    if (!marker) return;
    pushHistory();
    jumpToBlock(marker.location);
  }, [pushHistory, jumpToBlock]);

  const handleOpenBook = useCallback(async (id: string, opts?: { quiet?: boolean; sourceIntent?:SourceIntent; sourceOpenCurrent?:()=>boolean }) => {
    if (opts?.sourceOpenCurrent && !opts.sourceOpenCurrent()) return;
    // Ref guard (not just the `openingId` state) so a tap racing the
    // mount-time auto-open can't launch two concurrent opens (web parity).
    if (openingIdRef.current) {
      log('[epub] handleOpenBook ignored — a book is already opening', { id, openingIdRef: openingIdRef.current });
      return;
    }
    openingIdRef.current = id;
    setOpeningId(id);
    setLocation(null);
    historyRef.current = [];
    historyPageRef.current = [];
    setCanJumpBack(false);
    log('[epub] handleOpenBook start', { id, label: epub.books.find((b) => b.id === id)?.fileName ?? null });
    try {
      const start = await epub.openBook(id, { skipCover: true, quiet: opts?.quiet, sourceIntent:opts?.sourceIntent, sourceOpenCurrent:opts?.sourceOpenCurrent });
      log('[epub] handleOpenBook finish', { id, gotStart: Boolean(start) });
      if (start && (!opts?.sourceOpenCurrent || opts.sourceOpenCurrent())) setLocation(start);
    } finally {
      openingIdRef.current = null;
      setOpeningId(null);
    }
  }, [epub]);

  // Auto-open the book the user left open in the current L2, once the shelf is
  // ready — returning to the epub screen resumes reading instead of showing the
  // bookshelf.
  //
  // The auto-open is GATED on the persisted "last open book" record (SPEC-065 §
  // Resume behaviour): it is written when a book is opened and cleared by an
  // explicit close, so a reader that was closed (or that has never been used in
  // this language) stays on the bookshelf instead of snapping into a book the
  // user did not have open. The per-L2 `readerClosed` latch remains as the
  // companion guard. Fires once per mount so an explicit Close keeps the shelf
  // for this session.
  useEffect(() => {
    if (autoOpenedRef.current || !epub.ready || epub.openBookId != null) return;
    if (view === 'shelf' || savedSource) {
      autoOpenedRef.current = true;
      return;
    }
    if (epub.readerClosed) {
      autoOpenedRef.current = true;
      log('[epub] auto-open skipped — reader explicitly closed (persisted latch)');
      return;
    }
    // Wait for the persisted open-book record: `null` is a real "closed" answer,
    // so deciding before the read resolves would latch the shelf for this mount
    // even when a book was left open.
    if (!epub.lastOpenBookLoaded) return;
    const lastOpenId = epub.lastOpenBookId;
    if (!lastOpenId) {
      autoOpenedRef.current = true;
      log('[epub] auto-open skipped — no book left open in this language');
      return;
    }
    autoOpenedRef.current = true;
    const l2Primary = baseCode(l2Lang.code);
    // Same language filter as the bookshelf (legacy untagged books count
    // everywhere). The book must still exist: a removed book leaves nothing to
    // resume, and the shelf is the right screen then.
    const last = epub.books.find(
      (b) => b.id === lastOpenId && (!b.language || baseCode(b.language) === l2Primary),
    );
    log('[epub] auto-open (book left open on return)', {
      ready: epub.ready,
      openBookId: epub.openBookId,
      lastOpenId,
      found: Boolean(last),
      lastLabel: last?.fileName ?? null,
      books: epub.books.length,
    });
    // Quiet: a failure badges the card (and is logged) instead of raising a
    // banner about a book the user did not ask for.
    if (last) void handleOpenBook(last.id, { quiet: true });
  }, [view, savedSource, epub.ready, epub.books, epub.openBookId, epub.readerClosed, epub.lastOpenBookId, epub.lastOpenBookLoaded, l2Lang.code, handleOpenBook]);

  const handleAddBook = useCallback(async () => {
    setLocation(null);
    historyRef.current = [];
    historyPageRef.current = [];
    setCanJumpBack(false);
    await epub.pickFile(l2Lang.code);
  }, [epub, l2Lang.code]);

  const handleCoverOpen = useCallback(() => {
    epub.dismissCover();
    if (epub.initialLocation) setLocation(epub.initialLocation);
  }, [epub]);

  const handleClose = useCallback(async () => {
    log('[epub] handleClose (book close / return to bookshelf)', { openBookId: epub.openBookId });
    // Persist the final position BEFORE closing: close() queues the book's last
    // progress row from the stored metadata, so the write has to have landed.
    await flushSaveLocation();
    setLocation(null);
    historyRef.current = [];
    historyPageRef.current = [];
    setCanJumpBack(false);
    setChromeVisible(false);
    setTocOpen(false);
    setSearchOpen(false);
    setHighlight(null);
    await epub.close();
  }, [epub, flushSaveLocation]);

  // Close button (top-right X in the immersive reader).
  const handleCloseReader = useCallback(() => {
    void handleClose().then(()=>{if(savedSource){finishSavedSourceIntent(savedSource);router.back();}});
  }, [handleClose,savedSource]);

  // NOTE: the nav menu's same-route "Epub Reader" close (requestCloseReader /
  // registerCloseReader) is DISABLED. It could feed back into the epub
  // auto-open effect and create an open->close->reopen loop where a book could
  // never be opened. Leaving the reader is the reader's own chromeless close
  // button (handleCloseReader) and the back stack; the nav item is a plain
  // navigation. No close handler is registered here.

  const handleChapterSelect = useCallback((href: string) => {
    setTocOpen(false);
    setHighlight(null);
    pushHistory();
    void epub.resolveHref(href).then(jumpToBlock);
  }, [epub, pushHistory, jumpToBlock]);

  const handleSearchSelect = useCallback((match: { blockIndex: number; start: number; end: number }) => {
    setSearchOpen(false);
    setHighlight(match);
    pushHistory();
    jumpToBlock({ blockIndex: match.blockIndex, offset: match.start });
  }, [pushHistory, jumpToBlock]);

  /** Open the search modal pre-filled with a query (quote chip tap). */
  const openSearchFor = useCallback((query: string) => {
    setSearchQuery(query);
    setSearchNonce((n) => n + 1);
    setSearchOpen(true);
  }, []);

  // Chromeless "Back to page {n}": undo the last in-book jump (TOC, search,
  // internal link) and return to the page it was made from.
  const handleJumpBack = useCallback(() => {
    const prev = historyRef.current.pop();
    const prevPage = historyPageRef.current.pop();
    if (prev) {
      setHighlight(null);
      setCanJumpBack(historyRef.current.length > 0);
      jumpToBlock(prev);
      if (prevPage) setCurrentPage(prevPage);
    } else {
      setCanJumpBack(false);
    }
  }, [jumpToBlock]);

  const handleOpenLink = useCallback((href: string) => {
    if (/^https?:\/\//i.test(href)) {
      Linking.openURL(href).catch(() => {});
      return;
    }
    if (!href || href === '#') return;
    const e = epubRef.current;
    const cur = locationRef.current;
    const block = cur ? e.blocks?.[cur.blockIndex] : undefined;
    const fromHref = block && block.kind === 'text'
      ? e.spineHrefs[block.spineIndex ?? 0]
      : undefined;
    pushHistory();
    void e.resolveHref(href, fromHref).then(jumpToBlock);
  }, [pushHistory, jumpToBlock]);

  // Remove every unreadable book on the shelf in one go (one shelf reload).
  const handleRemoveBooks = useCallback((ids: string[]) => {
    void epub.removeBooks(ids);
  }, [epub]);

  const handleRemoveBook = useCallback((id: string) => {
    const book = epub.books.find(entry => entry.id === id);
    const row = items.find(item => item.sha256 === book?.bookId);
    if (row && book && !book.unavailable && epub.openFailureId !== id) {
      void shelf.removeItem(row).then(() => epub.removeBook(id)).catch(error => {
        log('[LP Mobile] Shelf: failed to remove book', String(error));
      });
    } else {
      void epub.removeBook(id);
    }
  }, [epub, items, shelf]);

  // ── The reader shelf (SPEC-130) ──

  /**
   * The book lists for the first-enable dialog (SPEC-130 § First enable).
   *
   * Computed from the same rules the upload path applies, so the lists are a
   * promise: per language, the most recently added books that fit the byte cap
   * and the plan limit upload, and everything else is removed with its reason.
   *
   * A book with no SHA-256 (`bookId`) cannot be described to the server, so it
   * is in neither list and neither action touches it — "nothing outside the two
   * lists is touched". It keeps its place on the device.
   */
  const bookPlan = useMemo<{ upload: ShelfCandidate[]; remove: ShelfRemoval[] }>(() => {
    const pending = epub.books.filter(
      (book) => Boolean(book.bookId) && !shelf.isOffline(book.bookId!),
    );
    return planShelfItems(
      pending.map((book) => ({
        id: book.id,
        name: book.fileName || book.id.slice(0, 8),
        byteSize: book.fileSize,
        l2: baseCode(book.language ?? l2Lang.code),
        addedAt: book.addedAt,
      })),
      {
        limit: shelf.limit || FREE_SHELF_PER_LANGUAGE,
        maxBytes: EBOOK_SYNC_MAX_BYTES,
      },
    );
  }, [epub.books, shelf, l2Lang.code]);

  /** Upload exactly the listed books, then remove exactly the listed ones. */
  const handleFirstSyncUploadAll = useCallback(async () => {
    for (const candidate of bookPlan.upload) {
      const book = epub.books.find((b) => b.id === candidate.id);
      if (!book?.bookId) continue;
      const result = await shelf.syncImportedBook({
        sha256: book.bookId,
        fileUri: libraryFileUri(book.id),
        fileName: book.fileName,
        l2: candidate.l2,
        title: book.fileName.replace(/\.[^.]+$/, ''),
        bookTitle: book.bookTitle || undefined, author: book.author || undefined, publicationYear: book.publicationYear ?? undefined, pdfPageCount: book.pdfPageCount ?? undefined,
      });
      if (!result.ok) {
        // A failed upload keeps the book: it was never in the removal list.
        log(`[epub] first sync: "${candidate.name}" stayed local (${result.error ?? 'upload failed'})`);
      }
    }
    if (bookPlan.remove.length > 0) {
      await epub.removeBooks(bookPlan.remove.map((item) => item.id));
    }
    await shelf.refresh();
  }, [bookPlan, epub, shelf]);

  /** Remove every pending local book; nothing is uploaded. */
  const handleFirstSyncRemoveAll = useCallback(async () => {
    const pending = epub.books
      .filter((book) => Boolean(book.bookId) && !shelf.isOffline(book.bookId!))
      .map((book) => book.id);
    await epub.removeBooks(pending);
    await shelf.refresh();
  }, [epub, shelf]);

  /**
   * The single availability action (SPEC-130 § Action menu).
   *
   * "Make online only" deletes THIS device's copy only — the account's shelf
   * and every other device keep theirs. "Make available offline" runs the same
   * download the card tap does, with no reader open.
   */
  const handleToggleAvailability = useCallback((toggle: AvailabilityToggle) => {
    if (toggle.availableOffline) {
      if (toggle.localBookId) {
        void epub.removeBook(toggle.localBookId, { localOnly: true }).then(() => {
          shelf.makeOnlineOnly(toggle.sha256);
        }).catch(error => log('[LP Mobile] Shelf: removing offline copy failed', String(error)));
      }
      return;
    }
    const item = shelf.items.find((entry) => entry.sha256 === toggle.sha256);
    if (!item) {
      log(`[epub] availability: ${toggle.sha256.slice(0, 12)} is not on the shelf — nothing to download`);
      return;
    }
    void shelf.makeAvailableOffline(item).then(async (localId) => {
      if (localId) await epub.refreshBooks();
    });
  }, [epub, shelf]);

  /** Card tap on an online-only book: download it, then open the reader. */
  const handleOpenRemote = useCallback(async (item: ShelfItem) => {
    const localId = await shelf.makeAvailableOffline(item);
    if (!localId) return;
    await epub.refreshBooks();
    await handleOpenBook(localId);
  }, [shelf, epub, handleOpenBook]);

  // SPEC-153: keep one attempt through local or cloud rendering and
  // never open a downloaded book after Back, blur or identity change.
  const sourceRequest = useRef<string | null>(null);
  const sourceRouteRef = useRef(savedSource); sourceRouteRef.current = savedSource;
  const sourceLanguageRef = useRef(l2Lang.code); sourceLanguageRef.current = l2Lang.code;
  const sourceFocused = useRef(false);
  const [sourceLanding, setSourceLanding] = useState<BookAttempt | null>(null);
  const cancelPendingSource = useCallback(() => {
    const attempt = sourceAttempt.current;
    sourceAttempt.current = null;
    if (attempt) sourceHandled.current = null;
    finishSavedSourceIntent(attempt?.token ?? sourceRouteRef.current);
    setSourceLanding(null);
    setSourceTarget(null);
  }, []);
  useFocusEffect(useCallback(() => {
    sourceFocused.current = true;
    // A blurred pending route must never resume or sit on an empty wait.
    if (sourceRequest.current && sourceRequest.current === sourceRouteRef.current &&
        !sourceAttempt.current && sourceHandled.current !== sourceRequest.current) router.back();
    return () => {
      sourceFocused.current = false;
      // A development effect replay re-focuses synchronously. A real blur
      // invalidates the attempt immediately via sourceFocused, even before
      // the reader has loaded its local inventory.
      const token = sourceRouteRef.current;
      queueMicrotask(() => {
        if (sourceFocused.current || !token || sourceRouteRef.current !== token) return;
        if (sourceAttempt.current) cancelPendingSource();
        else if (sourceRequest.current !== token) finishSavedSourceIntent(token);
      });
    };
  }, [cancelPendingSource]));

  const startSavedBook = useCallback(async (intent: SourceIntent, token: string) => {
    if (sourceAttempt.current) return;
    setHighlight(null);
    const attempt: BookAttempt = { token, intent, phase: 'opening' };
    sourceAttempt.current = attempt;
    const valid = () => sourceAttempt.current === attempt && sourceFocused.current
      && ownerRef.current === intent.owner && sourceRouteRef.current === token
      && baseCode(sourceLanguageRef.current) === intent.l2;
    // The remote classification can be stale if the transfer already finished;
    // test the actual local library before showing a download state.
    const localBook = epub.books.find(b => !b.unavailable && (intent.destination.sha256
      ? b.bookId === intent.destination.sha256 : b.id === intent.destination.id));
    setSourceLanding({ token, intent, phase: 'opening' });
    try {
      const candidates = await loadSavedSourceCandidates(intent.context, intent.owner, l2Lang.code, true);
      if (!valid()) return;
      const fresh = resolveMobileDestination(intent.context, candidates);
      const expected = intent.destination;
      if (!fresh || fresh.kind !== expected.kind || (expected.sha256
        ? fresh.sha256 !== expected.sha256 : fresh.id !== expected.id)) throw new Error('Book changed');
    } catch {
      if (valid()) {
        attempt.phase = 'failed';
        setSourceLanding({ token, intent, phase: 'failed' });
      }
      return;
    }
    attempt.phase = localBook ? 'opening' : 'downloading';
    setSourceLanding({ token, intent, phase: attempt.phase });
    const outcome = await runSavedBookLanding({
      current: valid,
      local: () => localBook?.id,
      download: async () => {
        if (isOfflineModeEnabled() || getConnectivity() === 'offline') return null;
        // A failed initial shelf load leaves accountLoaded false. Re-check
        // the current inventory on Retry instead of waiting on that flag.
        const rows = shelf.accountLoaded ? shelf.items : (await listShelf('ebook')).items;
        const item = rows.find(i => i.kind === 'ebook' && i.sha256 === intent.destination.sha256);
        return item && valid() ? shelf.makeAvailableOffline(item) : null;
      },
      verify: async id => !intent.destination.sha256 || await sha256FileHex(libraryFileUri(id)) === intent.destination.sha256,
      refresh: async () => { await epub.refreshBooks(); },
      phase: phase => {
        if (!valid()) return;
        attempt.phase = phase;
        setSourceLanding({ token, intent, phase });
      },
      open: async id => {
        if (!valid()) return;
        setSourceTarget({ ...intent, routeToken: token });
        await handleOpenBook(id, { sourceIntent: intent, sourceOpenCurrent: valid });
      },
    });
    if (!valid()) return;
    if (outcome === 'failed') {
      setSourceTarget(null);
    }
  }, [epub, shelf, handleOpenBook, l2Lang.code]);
  useEffect(() => {
    if (!savedSource || sourceRequest.current === savedSource || !epub.ready || !user || !sourceFocused.current) return;
    const intent = peekSavedSourceIntent(savedSource, user.id, l2Lang.code, ['epub','pdf']);
    if (!intent) { router.back(); return; }
    if (sourceAttempt.current && sourceAttempt.current.token !== savedSource) cancelPendingSource();
    sourceRequest.current = savedSource;
    void startSavedBook(intent, savedSource);
  }, [savedSource, epub.ready, shelf.accountLoaded, user?.id, l2Lang.code, startSavedBook, cancelPendingSource]);
  const leaveSourceLanding = useCallback(() => {
    sourceRequest.current = savedSource ?? null;
    finishSavedSourceIntent(savedSource);
    cancelPendingSource();
    if (sourceTarget || epub.openBookId) void epub.close();
    router.back();
  }, [cancelPendingSource, savedSource, epub.close, epub.openBookId, sourceTarget]);
  const retrySourceLanding = useCallback(() => {
    if (!sourceLanding || sourceLanding.phase !== 'failed' || sourceLanding.token !== savedSource
      || sourceLanding.intent.owner !== user?.id || sourceLanding.intent.l2 !== baseCode(l2Lang.code)
      || !sourceFocused.current || sourceAttempt.current?.token !== savedSource
      || sourceAttempt.current.phase !== 'failed') return;
    sourceAttempt.current = null;
    sourceHandled.current = null;
    void startSavedBook(sourceLanding.intent, sourceLanding.token);
  }, [sourceLanding, savedSource, user?.id, l2Lang.code, startSavedBook]);
  useEffect(() => {
    const attempt = sourceAttempt.current;
    if (attempt && (attempt.token !== savedSource || attempt.intent.owner !== user?.id
      || attempt.intent.l2 !== baseCode(l2Lang.code))) {
      cancelPendingSource();
      if (attempt.token === savedSource && sourceFocused.current) router.back();
    }
  }, [savedSource, user?.id, l2Lang.code, cancelPendingSource]);
  useEffect(()=>{
    if(sourceTarget&&sourceTarget.owner!==user?.id){setSourceTarget(null);void epub.close();}
  },[sourceTarget,user?.id,epub.close]);
  useEffect(()=>{
    if(!sourceFocused.current||!savedSource||!sourceTarget||sourceTarget.routeToken!==savedSource||sourceHandled.current===savedSource||sourceTarget.owner!==user?.id||!epub.openBookId)return;
    const active=epub.books.find(b=>b.id===epub.openBookId);
    if(sourceTarget.destination.sha256 ? active?.bookId!==sourceTarget.destination.sha256 : active?.id!==sourceTarget.destination.id)return;
    if(epub.pdfDoc){sourceHandled.current=savedSource;finishSavedSourceIntent(savedSource);return;}
    if(!epub.blocks||!pagination.hasMeasured)return;
    const loc=sourceTarget.context.source?.location;
    const candidate=loc?.kind==='epub'?epub.resolvePortableLocation(loc.portable):null;
    const match=findSavedQuote(epub.blocks,sourceTarget.context.text,candidate?.blockIndex);
    sourceHandled.current=savedSource;finishSavedSourceIntent(savedSource);
    if(match){setHighlight(match);jumpToBlock({blockIndex:match.blockIndex,offset:match.start});}
    else Alert.alert(t('msg.saved_source_quote_not_found'));
  },[savedSource,sourceTarget,user?.id,epub.openBookId,epub.books,epub.pdfDoc,epub.blocks,pagination.hasMeasured,jumpToBlock]);
  useEffect(() => {
    if (!savedSource || !sourceTarget || sourceTarget.routeToken !== savedSource || epub.loading || openingId) return;
    const attempt = sourceAttempt.current;
    if (!attempt || attempt.token !== savedSource || attempt.intent.owner !== user?.id || !sourceFocused.current) return;
    if (epub.error) {
      setSourceTarget(null);
      attempt.phase = 'failed';
      setSourceLanding({ ...attempt });
    }
  }, [savedSource, sourceTarget, epub.error, epub.loading, openingId, user?.id]);
  /** Remove an online-only item from the account's shelf on every device. */
  const handleRemoveShelfItem = useCallback(async (item: ShelfItem) => {
    try {
      await shelf.removeItem(item);
    } catch (err) {
      log(`[epub] could not remove ${item.sha256.slice(0, 12)} from the shelf: ${String(err)}`);
    }
  }, [shelf]);

  // ── Header metadata ──
  const nearestMarker = useMemo(() => {
    if (!location || epub.markers.length === 0) return null;
    let best: TocMarker | null = null;
    for (const m of epub.markers) {
      if (m.location.blockIndex <= location.blockIndex) best = m;
      else break;
    }
    return best;
  }, [location, epub.markers]);

  const markerNav = useMemo(() => {
    if (!location || epub.markers.length === 0) {
      return { prev: null as TocMarker | null, next: null as TocMarker | null };
    }
    const idx = epub.markers.findIndex((m) => m.location.blockIndex >= location.blockIndex);
    const currentIdx = idx === -1
      ? epub.markers.length - 1
      : (epub.markers[idx]!.location.blockIndex === location.blockIndex ? idx : idx - 1);
    return {
      prev: currentIdx > 0 ? epub.markers[currentIdx - 1] ?? null : null,
      next: currentIdx >= 0 && currentIdx < epub.markers.length - 1
        ? epub.markers[currentIdx + 1] ?? null
        : null,
    };
  }, [location, epub.markers]);

  // `epub.error` is a translation KEY (see use-epub.ts) — render it directly so
  // "the file is gone" is distinguishable from "this EPUB cannot be parsed".
  // `msg.file_open_failed` carries a `{format}` placeholder ("Could not open
  // this PDF file."); other keys take no values.
  const errorText = epub.error
    ? t(epub.error, epub.errorFormat ? { format: epub.errorFormat } : undefined)
    : null;

  // The book reader is active — the final render path after the bookshelf,
  // opening, error and cover screens.
  const readerActive = hasBook
    && !openingId
    && !(epub.loading && !epub.coverTapped)
    && !epub.error
    && epub.coverTapped;

  // Immerse while the book reader is open — the global app header hides so the
  // book fills the screen; the reader renders its own chrome as overlays.
  // Reset on blur so switching tabs restores the normal chrome.
  useFocusEffect(
    useCallback(() => {
      setImmersed(readerActive);
      return () => setImmersed(false);
    }, [readerActive, setImmersed]),
  );

  // The nested reading stack and its parent route can both claim iOS
  // back-swipes. While a PDF is open, these gestures belong to the document,
  // including its loading/error states instead of popping to Dashboard.
  const pdfReaderActive = readerActive && !!epub.pdfDoc;
  useStudySurface('reading',l2Lang.code,readerActive&&!epub.loading);
  useFocusEffect(useCallback(() => {
    if (!pdfReaderActive) return;
    const parent = navigation.getParent();
    navigation.setOptions({ gestureEnabled: false });
    parent?.setOptions({ gestureEnabled: false });
    return () => {
      navigation.setOptions({ gestureEnabled: true });
      parent?.setOptions({ gestureEnabled: true });
    };
  }, [navigation, pdfReaderActive]));

  // Reset the overlay chrome whenever the reader is not active.
  useEffect(() => {
    if (!readerActive) {
      setChromeVisible(false);
      setTocOpen(false);
      setSearchOpen(false);
    }
  }, [readerActive]);

  // ── Immersive chrome animations: the app header slides down from the top
  // when the chrome is shown (pure overlay, no reflow). The chromeless
  // controls (show toolbars + close) simply render when the chrome is hidden. ──
  const topChromeTranslateY = useUiMotion(-160, chromeVisible ? 0 : -160, 250, { curve: 'native' });
  const chromeActionShift = topChromeTranslateY.interpolate({ inputRange: [-160, 0], outputRange: [0, 57] });

  // Blank-space tap in the reader toggles the immersive chrome. Quitting a
  // dialog must never toggle it: the tap that dismissed the dialog can land
  // on the tap surface right after the overlay disappears (reader-tap-guard),
  // so ignore taps inside the suppression window.
  const [pdfOriginal, setPdfOriginal] = useState(true);
  const transientActions = !!epub.pdfDoc && pdfOriginal;
  const overlayForeground = useReaderOverlayForeground();
  const { shown: overlayShown, reveal: revealOverlay, opacity: overlayOpacity } = useReaderOverlay(transientActions ? epub.pdfDoc?.id : undefined, chromeVisible);

  const toggleChrome = useCallback(() => {
    if (isReaderTapSuppressed()) {
      log('[epub] blank-tap ignored — dialog recently closed (chrome guard)');
      return;
    }
    revealOverlay();
    setChromeVisible(v => !v);
  }, [revealOverlay]);

  const pending = savedSource && sourceLanding?.token === savedSource ? sourceLanding : null;
  const intent = pending && pending.intent.owner === user?.id && pending.intent.l2 === baseCode(l2Lang.code)
    ? pending.intent : peekSavedSourceIntent(savedSource, user?.id, l2Lang.code, ['epub','pdf']);
  const waiting = !!savedSource && (!!pending || sourceTarget?.routeToken !== savedSource);
  const finishRender = useCallback((failed = false) => {
    const attempt = sourceAttempt.current;
    if (!attempt || attempt.token !== savedSource || sourceRouteRef.current !== savedSource || attempt.phase !== 'opening' ||
        !sourceFocused.current || attempt.intent.owner !== ownerRef.current ||
        attempt.intent.l2 !== baseCode(sourceLanguageRef.current)) return;
    if (failed) {
      attempt.phase = 'failed';
      setSourceTarget(null);
      setSourceLanding({ ...attempt });
      return;
    }
    sourceAttempt.current = null;
    setSourceLanding(null);
  }, [savedSource]);
  useEffect(() => {
    if (!pending || sourceHandled.current !== savedSource || epub.pdfDoc || openingId || epub.error ||
        !savedPageReady(pagination, highlight?.blockIndex)) return;
    const frame = requestAnimationFrame(() => finishRender());
    return () => cancelAnimationFrame(frame);
  }, [pending, savedSource, epub.pdfDoc, epub.error, pagination, highlight, openingId, finishRender]);

  const landing = waiting ? (
    <BookWait key={savedSource} intent={intent} phase={pending?.phase} top={insets.top}
      onClose={leaveSourceLanding} onRetry={retrySourceLanding} />
  ) : null;
  if (waiting && (!sourceTarget || sourceTarget.routeToken !== savedSource || !hasBook ||
      openingId || epub.loading || epub.error || !epub.coverTapped)) {
    return <View className="flex-1 bg-background">{landing}</View>;
  }

  // ── Bookshelf (no book open) ──
  if (!hasBook) {
    if (!epub.ready || (epub.loading && !epub.error)) {
      return (
        <View className="flex-1 items-center justify-center bg-background">
          <ActivityIndicator size="large" color={ICON_MUTED} />
        </View>
      );
    }
    return (
      <View className="flex-1 bg-background">
        {/* First enable (SPEC-130 § First enable): asks once per account whether
            the books already on this device are uploaded or removed. It renders
            nothing when there is nothing to decide, and records that answer. */}
        {booksFirstEnable.loaded && booksFirstEnable.needed && (
          <ShelfFirstEnablePrompt
            subject="books"
            uploading={bookPlan.upload}
            removing={bookPlan.remove}
            ready
            isPro={shelf.isPro}
            limit={shelf.limit || FREE_SHELF_PER_LANGUAGE}
            proLimit={PRO_SHELF_PER_LANGUAGE}
            maxMb={maxSizeMb(EBOOK_SYNC_MAX_BYTES)}
            onUploadAll={handleFirstSyncUploadAll}
            onRemoveAll={handleFirstSyncRemoveAll}
            onAnswered={booksFirstEnable.answer}
          />
        )}
        {/* An import was refused because the language is at its plan limit. */}
        {shelf.limitHit && (
          <View className="mx-4 mb-3 flex-row items-center gap-3 rounded-lg border border-border bg-muted/40 p-3">
            <CloudOff size={16} color={ICON_MUTED} />
            <Text className="flex-1 text-xs text-foreground">
              {t('msg.book_limit_reached', {
                kind: shelf.limitHit.kind === 'image' ? t('title.images') : t('title.my_books'),
                limit: shelf.limitHit.limit,
                proLimit: PRO_SHELF_PER_LANGUAGE,
              })}
            </Text>
            <Pressable
              onPress={shelf.clearLimitHit}
              hitSlop={8}
              className="rounded p-1 active:bg-muted"
              accessibilityRole="button"
              accessibilityLabel={t('action.close')}
            >
              <X size={14} color={ICON_MUTED} />
            </Pressable>
          </View>
        )}
        <EpubBookshelf
          owner={user?.id}
          books={local}
          l2Code={l2Lang.code}
          l2Name={l2Lang.name}
          openingId={openingId}
          importing={epub.importing}
          failedUploads={epub.failedUploads}
          onRetryUpload={epub.retryUpload}
          error={errorText}
          onOpenBook={handleOpenBook}
          onRemoveBook={handleRemoveBook}
          onRemoveBooks={handleRemoveBooks}
          onAddBook={handleAddBook}
          remoteBooks={remote}
          isOffline={shelf.isOnShelf}
          isOnShelf={shelf.isOnShelf}
          onToggleAvailability={handleToggleAvailability}
          onOpenRemote={(item) => { void handleOpenRemote(item); }}
          onRemoveShelfItem={(item) => { void handleRemoveShelfItem(item); }}
          downloadProgress={shelf.downloadProgress}
          downloadingSha={shelf.downloadingSha}
        />
      </View>
    );
  }

  // ── Opening ──
  if (openingId || (epub.loading && !epub.coverTapped)) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator size="large" color={ICON_MUTED} />
      </View>
    );
  }

  // ── Error ──
  if (epub.error) {
    return (
      <View className="flex-1 bg-background">
        <View className="px-4 py-5 flex-row items-center justify-between">
          <Text className="text-xl font-bold text-foreground">{epub.fileName}</Text>
          <Button onPress={handleClose} variant="ghost" size="icon">
            <X size={18} color={ICON_MUTED} />
          </Button>
        </View>
        <View className="mx-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3">
          <Text className="text-sm text-destructive">{errorText}</Text>
          {/* Recovery: the stored file is gone (deleted from the sandbox, or the
              library metadata cannot be read) — drop the dead entry and let the
              user import the file again. Removing also returns to the shelf,
              because the open-failure flag is cleared with it. */}
          {epub.openFailureId && (
            <View className="mt-3 flex-row items-center gap-2">
              <Button
                onPress={() => handleRemoveBook(epub.openFailureId!)}
                variant="outline"
                size="sm"
              >
                <Trash2 size={14} color={ICON_DESTRUCTIVE} />
                <Text className={buttonTextClass('outline')}>{t('action.remove')}</Text>
              </Button>
              <Button onPress={epub.clearOpenFailure} variant="ghost" size="sm">
                <Text className={buttonTextClass('ghost')}>{t('action.close')}</Text>
              </Button>
            </View>
          )}
        </View>
      </View>
    );
  }

  // ── Cover (new imports) ──
  if (!epub.coverTapped) {
    return (
      <EpubCover
        fileName={epub.fileName}
        epubTitle={epub.epubTitle}
        epubAuthor={epub.epubAuthor}
        coverUrl={epub.coverUrl}
        onClose={handleClose}
        onOpen={handleCoverOpen}
        windowHeight={windowHeight}
        t={t}
      />
    );
  }

  // ── Reader (EPUB or PDF, sharing one immersive chrome) ──
  // Only the resolved intent for this specific route and book may supply its
  // saved page. A new same-book source gets its own reader session/key.
  const sourceForOpenPdf=sourceTarget && sourceTarget.routeToken===savedSource && epub.pdfDoc &&
    (sourceTarget.destination.sha256?epub.pdfDoc.bookId===sourceTarget.destination.sha256:epub.pdfDoc.id===sourceTarget.destination.id)?sourceTarget:null;
  return (
    <View className="flex-1 bg-background">
      {landing}
      <View className="flex-1" accessibilityElementsHidden={!!waiting} importantForAccessibility={waiting ? 'no-hide-descendants' : 'auto'}>
        {epub.pdfDoc ? (
          <PdfReaderPanel
            mediaMetadata={{title:openMeta?.bookTitle||epub.pdfDoc.title||openMeta?.title||epub.pdfDoc.fileName,coverUri:openMeta?.coverUrl}}
            key={JSON.stringify([epub.pdfDoc.id,sourceForOpenPdf?.routeToken])}
            uri={epub.pdfDoc.uri}
            fixedLayout={epub.pdfDoc.fixedLayout}
            fileName={epub.pdfDoc.fileName}
            sourceTitle={epub.pdfDoc.fixedLayout ? (openMeta?.bookTitle || epub.pdfDoc.title || epub.pdfDoc.fileName) : undefined}
            sourceId={epub.pdfDoc.bookId ?? epub.pdfDoc.id}
            sourceSha256={epub.pdfDoc.bookId}
            sourceLocal={localSource}
            pageCount={epub.pdfDoc.pageCount}
            outline={epub.pdfDoc.outline}
            initialPage={epub.pdfDoc.initialPage}
            onSourceRender={waiting ? finishRender : undefined}
            sourceQuote={sourceForOpenPdf?.context.text}
            sourcePageHint={sourceForOpenPdf?.destination.pageHint}
            onPageChange={(page) => { revealOverlay(); if (!waiting) void epub.savePdfPage(page); }}
            onOriginalChange={setPdfOriginal}
            overlayShown={overlayShown}
            overlayOpacity={overlayOpacity}
            chromeVisible={chromeVisible}
            chromeInset={closeRightMargin}
            chromeShift={chromeActionShift}
            onToggleChrome={toggleChrome}
            immersiveReserve={{ top: TOP_CHROME_RESERVE, bottom: BOTTOM_CHROME_RESERVE }}
          />
        ) : (
          <PaginatedReader
          mediaMetadata={{title:openMeta?.bookTitle||epub.epubTitle||openMeta?.title||epub.fileName||'Language Player',coverUri:epub.coverUrl||openMeta?.coverUrl}}
          blocks={pagination.blocks}
          visibleBlocks={pagination.visibleBlocks}
          visibleStartIdx={pagination.visibleStartIdx}
          nextPageFirstSentences={pagination.nextPageFirstSentences}
          page={pagination.page}
          totalPages={pagination.totalPages}
          hasMeasured={pagination.hasMeasured}
          loadingTokens={pagination.loadingTokens}
          tokenCache={pagination.tokenCache}
          blockTranslations={pagination.blockTranslations}
          translationIncomplete={pagination.translationIncomplete}
          onRetryTranslations={pagination.retryTranslations}
          isTranslating={pagination.isTranslating}
          prevPage={pagination.prevPage}
          nextPage={pagination.nextPage}
          goToPage={pagination.goToPage}
          handleMeasureBlock={pagination.handleMeasureBlock}
          onVisibleBlocksChange={pagination.onVisibleBlocksChange}
          contentWidth={pagination.contentWidth}
          measureStart={pagination.measureStart}
          measureEnd={pagination.measureEnd}
          measureNonce={pagination.measureNonce}
          onViewportLayout={pagination.handleViewportLayout}
          hasPrev={pagination.hasPrev}
          hasNext={pagination.hasNext}
          flipping={pagination.flipping}
          measuring={pagination.measuring}
          lazyPagination
          l2Code={l2Lang.code}
          l1Code={l1Lang.code}
          showTranslation={showTranslation}
          onToggleTranslation={() => {
            const next = !showTranslation;
            translationLogger.log(`toggle translation → ${next ? 'on' : 'off'}`);
            updateL2(l2Lang.code, {
              display: { ...getL2(l2Lang.code).display, translation: next },
            });
          }}
          showTextActions
          translationSideBySide={isMd}
          selectionDictionary
          firstLineIndent
          onOpenLink={handleOpenLink}
          // Resource attribution never depends on the current TOC marker.
          // A portable chapter/block belongs exclusively to the location.
          ctx={mobileEpubCapture(openMeta,{fileName:epub.fileName,title:epub.epubTitle,fallbackTitle:t('title.epub_reader')},localSource)}
          ctxForBlock={(blockIndex) => {
            const portable = epub.toPortableLocation({ blockIndex, offset: 0 });
            return mobileEpubCapture(openMeta,{fileName:epub.fileName,title:epub.epubTitle,fallbackTitle:t('title.epub_reader')},localSource,portable ? {kind:'epub',portable} : undefined);
          }}
          highlight={highlight}
          textScale={1}
          t={t}
          immersive
          immersiveReserve={{ top: TOP_CHROME_RESERVE, bottom: BOTTOM_CHROME_RESERVE }}
          chromeVisible={chromeVisible}
          onToggleChrome={toggleChrome}
          onOpenToc={epub.toc.length > 0 ? () => setTocOpen(true) : undefined}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenAskAi={() => setAskAiOpen(true)}
          onPageTextChange={setCurrentPageText}
          topOverlay={
            <Text
              className="max-w-[85%] text-xs text-muted-foreground"
              numberOfLines={1}
            >
              {nearestMarker?.label || epub.fileName || t('title.epub_reader')}
            </Text>
          }
          pageInfoOverlay={(page, total) => (
            <Text className="text-xs text-muted-foreground">{page} / {total}</Text>
          )}
          />
        )}
      </View>

      {/* Top chrome: the app header (logo, cloud, search…) — hidden by
          default, slides down when the chrome is shown. */}
      <Animated.View
        pointerEvents={chromeVisible ? 'auto' : 'none'}
          accessibilityElementsHidden={!chromeVisible}
          importantForAccessibility={chromeVisible ? 'auto' : 'no-hide-descendants'}
        className="absolute inset-x-0 top-0 z-30"
        style={{ transform: [{ translateY: topChromeTranslateY }] }}
      >
        <ReaderChromeProvider immersed={false}>
          <Header />
        </ReaderChromeProvider>
      </Animated.View>

      {/* Reader actions move with the header and remain available in either state. */}
      <Animated.View
        className="absolute z-40 flex-row items-center gap-2"
            pointerEvents={overlayShown ? 'auto' : 'none'}
        style={{ top: insets.top + (57 - 36) / 2, right: closeRightMargin, opacity: overlayOpacity, transform: [{ translateY: chromeActionShift }] }}
      >
        {canJumpBack && (
          <Button
            onPress={handleJumpBack}
            variant="outline"
              className={transientActions ? 'border-input/30 bg-background/30 active:bg-muted/30' : undefined}
            size="sm"
            accessibilityRole="button"
            accessibilityLabel={t('action.back_to_page', { n: currentPage })}
          >
            <ArrowLeft size={14} color={transientActions ? overlayForeground : ICON_MUTED} />
            {isMd && <Text className={buttonTextClass('outline')}>{t('action.back_to_page', { n: currentPage })}</Text>}
          </Button>
        )}
        <Button
          onPress={toggleChrome}
          variant="outline"
              className={transientActions ? 'border-input/30 bg-background/30 active:bg-muted/30' : undefined}
          size="sm"
          accessibilityRole="button"
          accessibilityState={{ expanded: chromeVisible }}
            accessibilityLabel={t(chromeVisible ? 'action.hide_toolbars' : 'action.show_toolbars')}
        >
          <PanelTopOpen size={14} color={transientActions ? overlayForeground : ICON_MUTED} />
          {isMd && <Text className={buttonTextClass('outline')}>{t(chromeVisible ? 'action.hide_toolbars' : 'action.show_toolbars')}</Text>}
        </Button>
        <Button
          onPress={handleCloseReader}
          variant="outline"
              className={transientActions ? 'border-input/30 bg-background/30 active:bg-muted/30' : undefined}
          size="sm"
          accessibilityRole="button"
          accessibilityLabel={t('action.close')}
        >
          <X size={14} color={transientActions ? overlayForeground : ICON_MUTED} />
          {isMd && <Text className={buttonTextClass('outline')}>{t('action.close')}</Text>}
        </Button>
      </Animated.View>

      {/* ── TOC modal (replaces the sidebar) ── */}
      {epub.toc.length > 0 && (
        <Modal
          visible={tocOpen}
          transparent
          animationType="fade"
          onRequestClose={() => { suppressReaderTap(); setTocOpen(false); }}
        >
        <View className="min-h-0 flex-1 items-center justify-center px-6">
          <View className="max-h-[85%] w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-lg">
            <View className="flex-row items-center gap-2 border-b border-border px-4 py-3">
              <Text className="flex-1 text-base font-semibold text-foreground" numberOfLines={1}>
                {t('title.chapters')}
              </Text>
              <Button
                onPress={() => jumpToMarker(markerNav.prev)}
                disabled={!markerNav.prev}
                variant="ghost"
                size="sm"
                accessibilityLabel={t('action.previous_chapter')}
              >
                <ChevronLeft size={16} color={ICON_MUTED} />
                <Text className="text-xs font-medium text-primary">{t('action.previous_chapter')}</Text>
              </Button>
              <Button
                onPress={() => jumpToMarker(markerNav.next)}
                disabled={!markerNav.next}
                variant="ghost"
                size="sm"
                accessibilityLabel={t('action.next_chapter')}
              >
                <Text className="text-xs font-medium text-primary">{t('action.next_chapter')}</Text>
                <ChevronRight size={16} color={ICON_MUTED} />
              </Button>
              <Pressable
                onPress={() => { suppressReaderTap(); setTocOpen(false); }}
                className="rounded p-1 active:bg-muted"
                accessibilityLabel={t('action.close')}
              >
                <X size={18} color={ICON_MUTED} />
              </Pressable>
            </View>
            {/* The list must be capped with a viewport-relative height (vh), not a
                percentage of the card or flex-1. A card-relative `%` (max-h-[70%])
                left a white gap at the card's bottom, and flex-1 collapsed the list
                to zero because the card has only maxHeight (no definite height to
                distribute flex space against). vh resolves against the screen, so
                the list scrolls and the card shrinks to fit its content. */}
            <ScrollView className="max-h-[70vh]" keyboardShouldPersistTaps="handled">
              <EpubChapterSidebar
                toc={epub.toc}
                chapterHref={nearestMarker?.href ?? null}
                onSelect={handleChapterSelect}
              />
            </ScrollView>
          </View>
        </View>
        </Modal>
      )}

      {/* ── Search modal (replaces the sidebar) ── */}
      {/* Fixed height, independent of the result count (SPEC-085 §9): the
          search bar stays pinned at the top and the results area reserves
          its space even when empty, so the bar sits well above the software
          keyboard; the keyboard-height spacer reflows the results area. */}
      <Modal
        visible={searchOpen}
        transparent
        animationType="fade"
        onRequestClose={() => { suppressReaderTap(); setSearchOpen(false); }}
      >
        <View className="flex-1 bg-black/40">
          <View className="flex-1 items-center justify-center bg-black/40 px-6">
            <View className="h-[70%] w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-lg">
              <View className="flex-row items-center justify-between border-b border-border px-4 py-3">
                <Text className="flex-1 text-base font-semibold text-foreground">{t('action.search')}</Text>
                <Pressable
                  onPress={() => { suppressReaderTap(); setSearchOpen(false); }}
                  className="rounded p-1 active:bg-muted"
                  accessibilityLabel={t('action.close')}
                >
                  <X size={18} color={ICON_MUTED} />
                </Pressable>
              </View>
              <View className="flex-1">
                <EpubSearchPanel
                  blocks={pagination.blocks}
                  chapterLabels={epub.chapterLabels}
                  onSelect={handleSearchSelect}
                  initialQuery={searchQuery}
                  queryNonce={searchNonce}
                />
              </View>
            </View>
          </View>
          <KeyboardHeightSpacer />
        </View>
      </Modal>

      {/* ── "Ask AI" summary chat (epub reader) — auto-summarize current page;
          chapter/book presets source from the book's blocks. ── */}
      <ReaderAskAiSheet
        open={askAiOpen}
        onClose={() => setAskAiOpen(false)}
        title={nearestMarker?.label || epub.fileName || t('title.epub_reader')}
        presets={READER_ASK_AI_EPUB_PRESETS}
        content={epubAskAiContent}
        storageKey={epub.openBookId != null ? `lp-ask-ai:epub:${epub.openBookId}` : undefined}
        onQuotePress={openSearchFor}
      />
    </View>
  );
}

function BookWait({ intent, phase, top, onClose, onRetry }: {
  intent: SourceIntent | null; phase?: SavedBookLandingPhase; top: number;
  onClose(): void; onRetry(): void;
}) {
  const t = useT();
  const [cover, setCover] = useState<string | null>(null);
  const reduceMotion = useReducedMotion();
  const [motion] = useState(() => new Animated.Value(0));
  const failed = phase === 'failed';
  const label = t(failed ? 'msg.saved_source_unavailable' : phase === 'downloading' ? 'log.downloading' : 'msg.loading');
  useEffect(() => {
    let active = true;
    setCover(intent?.destination.coverUri || null);
    const id = intent?.destination.coverFileId;
    if (intent && id && !intent.destination.coverUri) {
      void getBookCover(intent.owner, id).then(uri => { if (active) setCover(uri); }, () => {});
    }
    return () => { active = false; };
  }, [intent]);
  useEffect(() => {
    if (failed) return;
    motion.setValue(reduceMotion ? 0.5 : 0);
    if (reduceMotion) return;
    const loop = Animated.loop(Animated.timing(motion, { toValue: 1, duration: 1350, useNativeDriver: true, isInteraction: false }));
    loop.start();
    return () => loop.stop();
  }, [motion, failed, reduceMotion]);
  return (
    <View className="absolute inset-0 z-50 items-center justify-center gap-4 bg-background px-6" accessibilityViewIsModal>
      <Pressable style={{ position: 'absolute', top: top + 8, right: 12, padding: 12 }} accessibilityLabel={t('action.close')} accessibilityRole="button" onPress={onClose}>
        <X size={22} color={ICON_MUTED} />
      </Pressable>
      <View className="items-center justify-center rounded-lg bg-muted overflow-hidden" style={{ width: 120, height: 174 }}>
        {cover ? <Image source={{ uri: cover }} style={{ width: 120, height: 174 }} resizeMode="contain" onError={() => setCover(null)} /> : <BookOpen size={40} color={ICON_MUTED} />}
      </View>
      <Text numberOfLines={2} className="text-center text-lg font-semibold text-foreground">{intent?.destination.displayTitle || intent?.context.source?.title || intent?.context.textTitle || t('title.epub_reader')}</Text>
      {!failed && <View accessibilityRole="progressbar" accessibilityLabel={label} className="overflow-hidden rounded-full bg-muted" style={{ width: 216, height: 5 }}>
        <Animated.View className="bg-primary" style={{ width: 72, height: 5, transform: [{ translateX: motion.interpolate({ inputRange: [0, 1], outputRange: [-72, 216] }) }] }} />
      </View>}
      <Text accessibilityLiveRegion="polite" className="text-center text-sm text-muted-foreground">{label}</Text>
      {failed && <Button onPress={onRetry}><Text className={buttonTextClass()}>{t('action.retry')}</Text></Button>}
    </View>
  );
}
