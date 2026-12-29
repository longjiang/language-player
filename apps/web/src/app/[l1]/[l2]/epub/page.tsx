'use client';
import { useStudySurface } from '@/lib/study-time';
import { useTranslationOwner } from '@/hooks/use-translation-owner';
import { useSession } from 'next-auth/react';
import { webBookContext,sourceOwner,consumeSourceIntent,type SavedSourceIntent,resolveWebInternal,verifiedQuoteMatches,savedSourcePdfPage } from '@/lib/saved-source-navigation';

import { useReaderOverlay } from '@/hooks/use-reader-overlay';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { bindBookCoverSessionOwner, getBookCover } from '@/lib/book-cover-session-cache';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import type { SavedWordContext } from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { translateTextsKeyed } from '@/lib/translate';
import { EpubReaderPanel } from '@/components/reader/epub-reader-panel';
import { PdfReaderPanel } from '@/components/reader/pdf-reader-panel';
import { EpubBookshelf } from '@/components/reader/epub-bookshelf';
import { PromoBanner } from '@/components/promo/promo-banner';
import { PROMO_IDS } from '@langplayer/shared';
import { EpubImportDialog } from '@/components/reader/epub-import-dialog';
import { EpubImportCapacityDialog } from '@/components/reader/epub-import-capacity-dialog';
import { bookImportCapacity, type BookImportCapacity } from '@/lib/book-import-capacity';
import { EpubChapterSidebar } from '@/components/reader/epub-chapter-sidebar';
import { EpubSearchPanel } from '@/components/reader/epub-search-panel';
import { normalizeLanguageCode } from '@/lib/epub-book';
import { useEpub, markerForLocation } from '@/hooks/use-epub';
import { useShelf } from '@/hooks/use-shelf';
import { ebookShelf, createBookImports, type BookImport } from '@langplayer/shared';
import { useBookCovers } from '@/hooks/use-book-covers';
import { consumeEpubShelfIntent } from '@/lib/epub-reader-url';
import { clearUploadFailed, setAvailableOffline, sha256OfBlob, updateShelfMetadata, type ShelfQuota } from '@/lib/shelf-sync';
import {
  FirstEnablePrompt,
  useFirstEnable,
  type ShelfCandidate,
  type ShelfRemoval,
} from '@/components/reader/shelf-first-enable-prompt';
import type { ShelfItem } from '@langplayer/shared';
import { EBOOK_SYNC_MAX_BYTES, FREE_SHELF_PER_LANGUAGE, PRO_SHELF_PER_LANGUAGE } from '@langplayer/shared';
import type { EpubSummary } from '@/lib/epub-store';
import { loadEpub } from '@/lib/epub-store';
import { createBookPreparationQueue, createBookTransferScheduler } from '@/lib/book-preparation-queue';
import type { BookLocation, TocMarker } from '@/lib/epub-book-types';
import type { EpubFileError, EpubUploadResult } from '@/components/reader/epub-upload';
import type { EpubSearchMatch, EpubSearchResult } from '@/hooks/use-epub';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AiExplanation } from '@/components/ai-explanation';
import {
  READER_ASK_AI_EPUB_PRESETS,
  normalizeBookImport,
  type ReaderAiContent,
} from '@langplayer/utils';
import { Button } from '@/components/ui/button';
import { useSettingsContext } from '@/providers/settings-provider';
import { CONTENT_CONTAINER_WIDTH, READER_DEFAULT_LEADING, readerLeadingPx } from '@/lib/reader-layout';
import { Header } from '@/components/layout/header';
import { ReaderChromeProvider, useReaderChrome } from '@/providers/reader-chrome-provider';
import {
  BookOpen, ArrowLeft, ChevronLeft, ChevronRight, Loader2, PanelTopOpen, Trash2, TriangleAlert, X } from 'lucide-react';
import { epubLog, epubStorageErr } from '@/lib/epub-log';
import { isReaderTapSuppressed, suppressReaderTap } from '@/lib/reader-tap-guard';

/** Height of the app header (h-14 content + border-b) — the reader's top
 *  chrome bar. The chromeless "show toolbars" / "close" buttons centre on
 *  its vertical middle (SPEC-085 §17.1). */
const HEADER_HEIGHT = 57;
/** Height of the reader's bottom pagination bar (py-2 + 24px button row +
 *  1px border). */
const BOTTOM_BAR_HEIGHT = 41;
/** Top reserved strip: header + 8 clearance + 16 title line + 8 breathing
 *  room (SPEC-085 §6.2) — the dropped-down header never obscures the muted
 *  chapter title (title line top = HEADER_HEIGHT + 12). */
const TOP_CHROME_RESERVE = HEADER_HEIGHT + 55;
/** Bottom reserved strip: bar + 8 clearance + 16 counter line + 8 breathing
 *  room (SPEC-085 §6.2) — the bottom bar never covers the muted page counter
 *  (counter line bottom = BOTTOM_BAR_HEIGHT + 8 above the screen bottom). */
const BOTTOM_CHROME_RESERVE = BOTTOM_BAR_HEIGHT + 32; // 73

/** `Name: message` for a caught error, for the storage error log. */
function errMsg(err: unknown): string {
  if (!err || typeof err !== 'object') return String(err);
  const e = err as { name?: unknown; message?: unknown };
  return `${String(e.name ?? 'Error')}: ${String(e.message ?? '')}`;
}

/**
 * "Where was I?" latch for the reader (device state, not synced).
 *
 * The book that was open is remembered so returning to the reader resumes it,
 * and an explicit close clears the intent so the shelf stays put. Session
 * storage is the right scope: a new tab is a fresh decision, and the synced
 * progress row already carries the position across devices.
 */
const LAST_OPEN_BOOK_KEY = 'lp:epub:last-open';
const LAST_BOOK_CLOSED_KEY = 'lp:epub:closed';

function readLastOpenId(): string | null {
  try {
    return window.sessionStorage.getItem(LAST_OPEN_BOOK_KEY);
  } catch {
    return null;
  }
}

/** True when the user closed the book they had open — do not auto-open again. */
function readClosedLatch(): boolean {
  try {
    return window.sessionStorage.getItem(LAST_BOOK_CLOSED_KEY) === '1';
  } catch {
    return false;
  }
}

function markClosedLatch(): void {
  try {
    window.sessionStorage.setItem(LAST_BOOK_CLOSED_KEY, '1');
  } catch {
    /* private mode */
  }
}

export default function EpubPage() {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const router = useRouter();
  const epub = useEpub();
  const {data:session,status:sessionStatus}=useSession();
  const owner=sourceOwner(session);
  const ownerRef=useRef(owner);ownerRef.current=owner;
  const [sourceIntent,setSourceIntent]=useState<SavedSourceIntent|null>(null);
  const sourceToken = useSearchParams().get('sourceIntent');
  const [sourceLanding,setSourceLanding]=useState(!!sourceToken);
  const [sourceFailed, setSourceFailed] = useState(false);
  const [sourceCover, setSourceCover] = useState<string>();
  const [downloadingSource, setDownloadingSource] = useState(false);
  const [retry, setRetry] = useState(0);
  const [sourceDownloadTitle,setSourceDownloadTitle]=useState<string|null>(null);
  const [sourceNotice,setSourceNotice]=useState<string|null>(null);
  const activeSourceBookRef=useRef<string|null>(null);
  activeSourceBookRef.current=epub.openBookId;
  const shelf = useShelf(true);
  const [importing, setImporting] = useState<BookImport[]>([]);
  const importingRef = useRef<BookImport[]>([]);
  const [imports] = useState(() => createBookImports(items => {
    importingRef.current = items;
    setImporting(items);
  }));
  const [preparations] = useState(createBookPreparationQueue);
  const [scheduleTransfer] = useState(createBookTransferScheduler);
  const pickedHere = useRef(new Set<string>());
  /** Stable callback, destructured so the retry-pass effect can depend on it. */
  const syncLocalOnlyBooks = shelf.syncLocalOnlyBooks;
  const booksFirstEnable = useFirstEnable('books');
  const { setImmersed, registerCloseReader } = useReaderChrome();
  const { tokenizedText } = useSettingsContext();

  // Track the viewport width so the chromeless buttons' right edge follows the
  // reader content column on resize / rotation (see `closeRightMargin`).
  const [windowWidth, setWindowWidth] = useState<number | null>(null);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const update = () => setWindowWidth(window.innerWidth);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  // Right-edge alignment for the chromeless "show toolbars" / "close" buttons:
  // the reader's text column is clamped to CONTENT_CONTAINER_WIDTH and centred
  // with leading margins on both sides, and the per-block action-menu trigger
  // (⋮) sits at the content column's right edge. The close button's right edge
  // must line up with it, so its offset from the screen's right edge equals
  // max(leading, (windowWidth − CONTENT_CONTAINER_WIDTH) / 2) — the leading
  // margin on narrow screens, the centred container margin on wide ones.
  const closeRightMargin = useMemo(() => {
    const leadingPx = readerLeadingPx(
      tokenizedText.zoom,
      tokenizedText.leading ?? READER_DEFAULT_LEADING,
    );
    const width = windowWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 0);
    return Math.max(leadingPx, (width - CONTENT_CONTAINER_WIDTH) / 2);
  }, [tokenizedText.zoom, tokenizedText.leading, windowWidth]);

  const [initialized, setInitialized] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const openingIdRef = useRef<string | null>(null);
  /** Book whose open attempt failed (owned by `useEpub` — a PDF open also
   *  resolves to a null location, so the hook is the only reliable signal).
   *  Drives the shelf's recovery notice: remove the unreadable record and
   *  import the file again. */
  const failedOpenId = epub.openFailureId;
  const [importFailures, setImportFailures] = useState<EpubFileError[]>([]);
  const [importDuplicates, setImportDuplicates] = useState<string[]>([]);
  const [importQuota, setImportQuota] = useState<ShelfQuota | undefined>();
  const [capacitySelection, setCapacitySelection] = useState<{ selection: EpubUploadResult; capacity: BookImportCapacity; l2: string } | null>(null);
  const capacitySelectionRef = useRef(false);
  const cloudCapacity = bookImportCapacity(shelf, l2.code, importing);
  const [location, setLocation] = useState<BookLocation | null>(null);
  /** Active search-match highlight (block + char range), if any. */
  const [highlight, setHighlight] = useState<EpubSearchMatch | null>(null);
  const [jumpNonce, setJumpNonce] = useState(0);
  const pendingStartRef = useRef<BookLocation | null>(null);
  /** Locations to return to via Back — pushed on in-book jumps (TOC clicks,
   *  search results, internal links), never on plain page turns. */
  const historyRef = useRef<BookLocation[]>([]);
  /** The 1-based page each history entry was pushed FROM, parallel to
   *  historyRef — labels the "Back to page {n}" button. */
  const historyPageRef = useRef<number[]>([]);
  /** Current reader page (reported by the panel) for labeling the Back
   *  button and for pushing onto historyPageRef. */
  const [currentPage, setCurrentPage] = useState(1);
  /** Whether the Back-to-page button should show (a jump is undoable). */
  const [canJumpBack, setCanJumpBack] = useState(false);
  /** Immersive reader chrome: hidden by default, toggled by tapping blank space. */
  const [chromeVisible, setChromeVisible] = useState(false);
  /** TOC and Search are modals now (the sidebar is gone). */
  const [tocOpen, setTocOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  /** Reader "Ask AI" summary chat. */
  const [askAiOpen, setAskAiOpen] = useState(false);
  const [currentPageText, setCurrentPageText] = useState('');
  /** Pre-fill + auto-run search (quote chips) — `searchNonce` re-triggers. */
  const [searchQuery, setSearchQuery] = useState('');
  const [searchNonce, setSearchNonce] = useState(0);
  /** Current chapter text + book-so-far text, fetched when the Ask AI opens. */
  const [epubChapterText, setEpubChapterText] = useState('');
  const [epubBookUpToText, setEpubBookUpToText] = useState('');
  /** Entire book text (all spine items), preloaded as the Ask-AI follow-up
   *  context when it opens. */
  const [epubFullBookText, setEpubFullBookText] = useState('');

  // When the Ask AI chat opens, fetch the current chapter, book-so-far text,
  // and the full book so the reader can scope "summarize this chapter" /
  // "book up to this chapter" AND preload the entire book as follow-up context.
  useEffect(() => {
    if (!askAiOpen || !epub.book || !location) return;
    let cancelled = false;
    (async () => {
      try {
        const chapter = await epub.book!.spineTextData(location.spineIndex);
        if (cancelled) return;
        let bookUpTo = '';
        let fullBook = '';
        for (let i = 0; i < epub.book!.spine.length; i++) {
          const c = await epub.book!.spineTextData(i);
          if (cancelled) return;
          fullBook += c.text;
          if (i <= location.spineIndex) bookUpTo += c.text;
        }
        if (cancelled) return;
        setEpubChapterText(chapter.text);
        setEpubBookUpToText(bookUpTo);
        setEpubFullBookText(fullBook);
      } catch {
        /* spine text unavailable — leave the summary buttons empty */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [askAiOpen, epub.book, location]);

  /** Jump the reader to a location (TOC, search, links, restore). */
  const gotoLocation = useCallback((loc: BookLocation | null) => {
    if (!loc) return;
    epubLog(`gotoLocation spine=${loc.spineIndex} block=${loc.blockIndex} offset=${loc.offset}`);
    setLocation(loc);
    setJumpNonce(n => n + 1);
  }, []);

  /** Remember the current page so Back can return to it after a jump. */
  const pushHistory = useCallback((loc: BookLocation | null) => {
    if (!loc) return;
    const stack = historyRef.current;
    const last = stack[stack.length - 1];
    if (last && last.spineIndex === loc.spineIndex &&
        last.blockIndex === loc.blockIndex && last.offset === loc.offset) {
      return; // same page — don't grow the stack
    }
    historyRef.current = [...stack, loc].slice(-50);
    historyPageRef.current = [...historyPageRef.current, currentPage].slice(-50);
    setCanJumpBack(true);
  }, [currentPage]);

  /** Jump from a user action, remembering the page they came from. */
  const navigateTo = useCallback((loc: BookLocation | null) => {
    if (!loc) return;
    pushHistory(location);
    gotoLocation(loc);
  }, [pushHistory, gotoLocation, location]);

  // Which book this device last opened, and whether the user closed it.
  //
  // Auto-open is a convenience for "I was reading this a moment ago", not a
  // replacement for the shelf: once the user closes the book they asked to go
  // back to the shelf, so reopening the reader must not fight them by reopening
  // it. The flag lives per device (it describes what this screen was doing), not
  // in the synced progress row.
  useEffect(() => {
    if (sourceLanding || !epub.openBookId || (!epub.book && !epub.pdfDoc)) return;
    // The dashboard's shelf link is a one-time navigation intent, not a
    // permanent refresh override. Keep other query parameters intact.
    const url = consumeEpubShelfIntent(window.location.href);
    if (url) window.history.replaceState(window.history.state, '', url);
    try {
      window.sessionStorage.setItem(LAST_OPEN_BOOK_KEY, epub.openBookId);
      window.sessionStorage.removeItem(LAST_BOOK_CLOSED_KEY);
    } catch {
      /* private mode: auto-open simply does not happen */
    }
  }, [epub.openBookId, epub.book, epub.pdfDoc, sourceLanding]);

  // Load the bookshelf on mount and auto-open the last-read book in the
  // current L2 (books are tagged with the L2 they were uploaded under — same
  // filter the bookshelf uses) instead of landing on the shelf. Opens
  // straight to the content (skipCover), like a bookshelf card tap. The
  // dashboard widget header explicitly requests the shelf instead.
  //
  // The whole flow is guarded: a storage failure here (e.g. a record whose
  // binary file was deleted from disk) must never leave the page on its
  // loading spinner — `setInitialized` runs in `finally`, and `handleOpenBook`
  // reports the failure on the shelf instead of rejecting.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await epub.refreshBooks();
        if (cancelled || sourceToken || new URLSearchParams(window.location.search).has('sourceIntent') || new URLSearchParams(window.location.search).get('view') === 'shelf') return;
        const l2Primary = normalizeLanguageCode(l2.code);
        const closed = readClosedLatch();
        const lastOpenId = readLastOpenId();
        const candidates = [...list]
          .sort((a, b) => (b.lastReadAt ?? 0) - (a.lastReadAt ?? 0))
          .filter((b) => !b.language || normalizeLanguageCode(b.language) === l2Primary);
        // Resume the book that was open when the reader was last left — but only
        // when the user did not close it. A close means "take me to the shelf",
        // so reopening the reader must leave the shelf alone.
        const last = candidates.find((b) => b.id === lastOpenId) ?? candidates[0];
        if (last && !closed) {
          // Quiet: a failure badges the card and is logged, but does not raise a
          // recovery notice for a book the user did not ask for (that read as
          // "cannot read this file" about nothing in particular).
          await handleOpenBook(last.id, { quiet: true });
        }
      } catch (err) {
        epubStorageErr(`bookshelf load failed — showing an empty shelf: ${errMsg(err)}`);
      } finally {
        if (!cancelled) setInitialized(true);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // SPEC-130 § Import: a book that is on this device but not on the account gets
  // another attempt on open — including books imported before the "Upload
  // failed" state existed. The hook throttles the pass and the server's answer
  // decides the state (shelf copy, refusal message, or a flagged failure with a
  // retry on the card).
  useEffect(() => {
    // An import publishes local metadata before its queued transfer. Don't
    // let the recovery pass race the queue or bypass its progress callback.
    if (epub.books.length === 0 || importing.length || sourceIntent || new URLSearchParams(window.location.search).has('sourceIntent')) return;
    // Failed transfers already have a retry button and a reconnect handler.
    void syncLocalOnlyBooks(epub.books.map(book => book.id).filter(id => !pickedHere.current.has(id)));
  }, [epub.books, importing.length, syncLocalOnlyBooks, sourceIntent]);

  // Chapter label for the header: nearest preceding TOC entry.
  const chapterLabel = useMemo(() => {
    if (!epub.markers || !location) return null;
    return markerForLocation(epub.markers, location)?.node.label ?? null;
  }, [epub.markers, location]);

  /** Display name of the book whose open attempt failed (for the recovery
   *  notice); null when its name is unknown. */
  const failedBookName = useMemo(() => {
    if (!failedOpenId) return null;
    const book = epub.books.find((b) => b.id === failedOpenId);
    if (!book?.fileName) return null;
    return book.fileName.replace(/\.(epub|pdf)$/i, '');
  }, [failedOpenId, epub.books]);

  // Canonical href of the current spine item — base for in-content links.
  const currentSpineHref = useMemo(() => {
    if (!epub.book || !location) return undefined;
    return epub.book.spine[location.spineIndex]?.href;
  }, [epub.book, location]);

  // Prev/next chapter over the flattened TOC (markers in document order).
  const chapterNav = useMemo(() => {
    if (!epub.markers || !location) return { prev: null as TocMarker | null, next: null as TocMarker | null };
    const idx = epub.markers.findIndex(m => {
      const a = m.location;
      const b = location;
      return a.spineIndex === b.spineIndex && a.blockIndex === b.blockIndex && a.offset === b.offset;
    });
    if (idx === -1) {
      const current = markerForLocation(epub.markers, location);
      const ci = current ? epub.markers.indexOf(current) : -1;
      return {
        prev: ci > 0 ? epub.markers[ci - 1] ?? null : null,
        next: ci >= 0 && ci < epub.markers.length - 1 ? epub.markers[ci + 1] ?? null : null,
      };
    }
    return {
      prev: idx > 0 ? epub.markers[idx - 1] ?? null : null,
      next: idx < epub.markers.length - 1 ? epub.markers[idx + 1] ?? null : null,
    };
  }, [epub.markers, location]);

  // Open a stored book; returns the location to resume at.
  const handleOpenBook = useCallback(async (id: string, opts?: { quiet?: boolean }) => {
    // Ref guard (not just state) so rapid double-clicks can't open the same
    // book twice — two EpubBook instances would race and the paginator would
    // drop one fetch, leaving the spinner up forever.
    if (openingIdRef.current !== null) return;
    openingIdRef.current = id;
    setOpeningId(id);
    epub.clearError();
    try {
      // Bookshelf clicks go straight to the content — skip the cover tap.
      const start = await epub.openBook(id, { skipCover: true, quiet: opts?.quiet });
      pendingStartRef.current = start;
      // Resume is applied reactively: immediately when there is no cover,
      // or on cover tap otherwise. `useEpub` records the failure itself.
    } catch (err) {
      // Never let a storage failure strand the page: report it on the shelf
      // (the record can be removed and the file imported again).
      epubStorageErr(`opening book ${id} failed: ${errMsg(err)}`);
      pendingStartRef.current = null;
      if (sourceLanding) setSourceFailed(true);
    } finally {
      openingIdRef.current = null;
      setOpeningId(null);
    }
  }, [epub, sourceLanding]);

  const sourceConsumedRef=useRef(false);
  const sourceCancelledRef=useRef(false);
  const sourceScope = useRef<{ owner: string; language: string; intent: SavedSourceIntent } | null>(null);
  const attemptRef = useRef(0);
  const cancelSource = useCallback(() => {
    sourceCancelledRef.current = true;
    attemptRef.current++;
    sourceScope.current = null;
    setSourceIntent(null);
    setSourceLanding(false);
    setSourceCover(undefined);
    setSourceDownloadTitle(null);
    setSourceFailed(false);
    void epub.close();
  }, [epub]);
  useEffect(() => {
    const scope = sourceScope.current;
    if (sourceLanding && scope && (scope.owner !== owner || scope.language !== l2.code)) cancelSource();
  }, [sourceLanding, owner, l2.code, cancelSource]);
  useEffect(() => {
    const leave = () => { sourceCancelledRef.current = true; attemptRef.current++; };
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      if (sourceConsumedRef.current) leave();
    };
  }, []);
  useEffect(() => {
    if (sessionStatus === 'loading' || sourceConsumedRef.current || sourceCancelledRef.current) return;
    if (!retry && !sourceToken && !sourceIntent) return;
    const intent = sourceScope.current?.intent ?? consumeSourceIntent(sourceToken, owner, ['epub','pdf']);
    if (!intent || intent.owner !== owner || (sourceScope.current && sourceScope.current.language !== l2.code)) {
      setSourceFailed(true);
      return;
    }
    if (!sourceIntent) {
      sourceScope.current = { owner, language: l2.code, intent };
      setSourceIntent(intent);
    }
    if (!initialized) return;
    sourceConsumedRef.current = true;
    setSourceLanding(true);
    setSourceFailed(false);
    const attempt = ++attemptRef.current;
    const current = () => attemptRef.current === attempt && ownerRef.current === owner && !sourceCancelledRef.current;
    void (async () => {
      const target = await resolveWebInternal(intent.context, l2.code, owner);
      if (!current()) return;
      if (!target || target.kind !== intent.kind || (intent.sha256 ? target.sha256 !== intent.sha256 : target.id !== intent.id)) throw new Error('Book changed');
      setSourceDownloadTitle(target.displayTitle || intent.context.source?.title || intent.context.textTitle || t('title.epub_reader'));
      if (target.coverUrl) setSourceCover(target.coverUrl);
      else if (target.coverFileId) {
        bindBookCoverSessionOwner(owner);
        void getBookCover(owner, target.coverFileId).then(url => { if (current()) setSourceCover(url); }, () => {});
      }
      if (target.cloudOnly) {
        setDownloadingSource(true);
        const { listShelf } = await import('@/lib/shelf-sync');
        if (!current()) return;
        const fresh = await listShelf('ebook');
        if (!current()) return;
        const row = fresh.items.find(i => i.sha256 === target.sha256);
        if (!row || !await shelf.makeAvailableOffline(row)) throw new Error('Download failed');
        if (!current()) return;
        setDownloadingSource(false);
        await epub.refreshBooks();
      }
      if (!current()) return;
      await handleOpenBook(target.cloudOnly ? target.sha256! : target.id);
      if (!current()) await epub.close();
    })().catch(() => { if (current()) setSourceFailed(true); });
  }, [initialized, sessionStatus, owner, epub, shelf, handleOpenBook, l2.code, sourceToken, sourceIntent, retry, t]);

  // Prefer the verified stored block; otherwise find the first exact quote
  // in reading order from the known book. Only local embedded text is read.
  const sourceQuoteHandled=useRef(false);
  useEffect(()=>{
    if(!sourceIntent||sourceFailed||!sourceConsumedRef.current||openingId!==null||sourceQuoteHandled.current)return;
    if(epub.openFailureId || epub.error){setSourceFailed(true);return;}
    if(epub.pdfDoc){
      // A one-page provisional shell is published before pdfInfo resolves.
      // Keep navigation pending so the PDF panel never mounts at the resume
      // page due to checking a saved page against that temporary count.
      if(!epub.pdfDoc.pageCountReady)return;
      sourceQuoteHandled.current=true;
      if(sourceIntent.kind==='pdf'&&!epub.pdfDoc.fixedLayout&&savedSourcePdfPage(sourceIntent,epub.pdfDoc.pageCount)===undefined)setSourceNotice(t('msg.saved_source_quote_not_found'));
      return;
    }
    if(!epub.book||!epub.openBookId)return;
    sourceQuoteHandled.current=true;
    const book=epub.book;
    const intent=sourceIntent;
    const openId=epub.openBookId;
    let stopped=false;
    const stillCurrent=()=>!stopped&&!sourceCancelledRef.current&&ownerRef.current===owner&&activeSourceBookRef.current===openId;
    void (async()=>{
      const portable=intent.context.source?.location?.kind==='epub'?intent.context.source.location.portable:null;
      const quote=intent.context.text;
      let hit:{spineIndex:number;blockIndex:number;start:number;end:number}|undefined;
      const matchBlock=async(spineIndex:number,blockIndex:number,offset?:number)=>{
        const block=(await book.getBlocks(spineIndex))[blockIndex];
        if(block?.kind!=='text')return;
        const matches=verifiedQuoteMatches(block.text,quote);
        const match=matches.find(m=>offset!=null&&offset>=m.start&&offset<m.end)??matches[0];
        return match?{spineIndex,blockIndex,...match}:undefined;
      };
      if(portable&&book.spine[portable.spineIndex])hit=await matchBlock(portable.spineIndex,portable.blockIndex,portable.offset);
      for(let i=0;!hit&&i<book.spine.length&&stillCurrent();i++){
        const blocks=await book.getBlocks(i);
        for(let j=0;j<blocks.length&&!hit;j++){
          const block=blocks[j];
          if(block?.kind!=='text')continue;
          const match=verifiedQuoteMatches(block.text,quote)[0];
          if(match)hit={spineIndex:i,blockIndex:j,...match};
        }
      }
      if(!stillCurrent())return;
      if(hit){
        gotoLocation({spineIndex:hit.spineIndex,blockIndex:hit.blockIndex,offset:hit.start});
        setHighlight(hit);
      }else{
        gotoLocation(pendingStartRef.current??{spineIndex:0,blockIndex:0,offset:0});
        setSourceNotice(t('msg.saved_source_quote_not_found'));
      }
    })().catch(()=>{if(stillCurrent()){gotoLocation(pendingStartRef.current??{spineIndex:0,blockIndex:0,offset:0});setSourceNotice(t('msg.saved_source_quote_not_found'));}});
    // Reader close/account changes are guarded separately. The book must stay
    // stable while asynchronous search is underway.
    return()=>{stopped=true;};
  },[sourceFailed,epub.error,sourceIntent,epub.book,epub.openBookId,epub.pdfDoc,epub.openFailureId,openingId,gotoLocation,owner,t]);

  // Resume once the book is open (no cover) or the cover has been dismissed.
  useEffect(() => {
    // The effect must also re-run when opening finishes: pendingStartRef is
    // only set after openBook resolves (past the last coverTapped change),
    // so without openingId in the deps the jump never fires for cover-less
    // books and the reader stays blank.
    if (openingId !== null || sourceLanding) return;
    if (epub.coverTapped && pendingStartRef.current && !location) {
      gotoLocation(pendingStartRef.current);
    }
  }, [epub.coverTapped, location, gotoLocation, openingId, sourceLanding]);

  // Cover tap → enter the reader at the resume location.
  const handleCoverTap = useCallback(() => {
    epub.dismissCover();
    gotoLocation(pendingStartRef.current);
  }, [epub, gotoLocation]);

  // TOC entry click → resolve + jump (closes the TOC modal).
  const handleLoadChapter = useCallback((href: string) => {
    setTocOpen(false);
    setHighlight(null);
    epubLog(`TOC chapter click: href="${href}"`);
    pushHistory(location);
    void epub.resolveHref(href).then(gotoLocation);
  }, [epub, gotoLocation, pushHistory, location]);

  // Search result → jump to its location and close the search modal.
  const handleSearchNavigate = useCallback((result: EpubSearchResult) => {
    setSearchOpen(false);
    navigateTo(result.location);
    if (result.match) {
      setHighlight({
        spineIndex: result.location.spineIndex,
        blockIndex: result.location.blockIndex,
        ...result.match,
      });
    }
  }, [navigateTo]);

  /** Open the search panel pre-filled with a query (quote chip tap). */
  const openSearchFor = useCallback((query: string) => {
    setSearchQuery(query);
    setSearchNonce((n) => n + 1);
    setSearchOpen(true);
  }, []);

  // Internal / external links from the dictionary popup.
  const handleOpenLink = useCallback((href: string) => {
    if (/^https?:\/\//i.test(href)) {
      router.push(`/${l1.code}/${l2.code}/web-reader?url=${encodeURIComponent(href)}`);
      return;
    }
    if (!href || href === '#') return;
    setHighlight(null);
    epubLog(`internal link click: href="${href}" (from "${currentSpineHref}")`);
    pushHistory(location);
    void epub.resolveHref(href, currentSpineHref).then(gotoLocation);
  }, [router, l1.code, l2.code, epub, currentSpineHref, gotoLocation, pushHistory, location]);

  const runBookImport = useCallback(async ({ files, failures }: EpubUploadResult) => {
    const cards = imports.begin(files.map(file => file.fileName), Date.now());
    const failed = [...failures];
    const duplicates = new Map<number, string>();
    let quota: ShelfQuota | undefined;
    const seen = new Map<string, string>();
    await Promise.all(files.map((source, index) => {
      const card = cards[index]!;
      const { fileName, fileSize } = source;
      let startTransfer: (() => Promise<void>) | undefined;
      const prepared = preparations.enqueue(card.id, async () => {
        try {
          const rejectSize = (size: number) => {
            failed.push({ fileName, fileSize: size, reasonKey: 'msg.sync_shelf_reason_size',
              reasonValues: { size: String(EBOOK_SYNC_MAX_BYTES / (1024 * 1024)) } });
            card.finish();
          };
          if (!/\.zip$/i.test(fileName) && fileSize > EBOOK_SYNC_MAX_BYTES) {
            rejectSize(fileSize);
            return null;
          }
          const raw = await source.read();
          if (!raw) {
            failed.push({ fileName, fileSize, reasonKey: 'msg.epub_not_supported' });
            card.finish();
            return null;
          }
          const file = await normalizeBookImport(raw.data, raw.fileName);
          if (file.data.byteLength > EBOOK_SYNC_MAX_BYTES) {
            rejectSize(file.data.byteLength);
            return null;
          }
          const sha256 = await sha256OfBlob(new Blob([file.data]));
          const duplicateId = seen.get(sha256);
          if (duplicateId) {
            duplicates.set(index, fileName);
            card.finish();
            return duplicateId;
          }
          card.update({ sha256, fileName: file.fileName });
          const added = await epub.addBook(file.data, file.fileName, l2.code, card.addedAt);
          if (!added) {
            failed.push({
              fileName, fileSize, reasonKey: 'msg.file_open_failed',
              reasonValues: { format: /\.pdf$/i.test(file.fileName) ? 'PDF' : 'EPUB' },
            });
            card.finish();
            return null;
          }
          seen.set(sha256, added.id);
          if (added.existing) {
            duplicates.set(index, fileName);
            card.finish();
            return added.id;
          }
          pickedHere.current.add(added.id);
          const name = file.fileName;
          card.update({ localId: added.id, title: added.title });
          // Read from storage at the head of the queue so a large selection
          // doesn't retain every ArrayBuffer while the network catches up.
          const original = added.id !== sha256 ? file.data : undefined;
          let failureReason = 'msg.book_upload_failed';
          startTransfer = () => card.upload(async onProgress => {
            const bytes = original ?? (await loadEpub(added.id))?.data;
            if (!bytes) throw new Error('Missing local book');
            const result = await shelf.syncImportedBook({
              newImport: true, sha256, bytes, fileName: name, l2: l2.code, onProgress,
              bookTitle: added.title, author: added.author, publicationYear: added.publicationYear, pdfPageCount: added.pdfPageCount,
              addedAt: card.addedAt,
              mime: /\.pdf$/i.test(name) ? 'application/pdf' : 'application/epub+zip',
            });
            if (!result.ok) {
              if (result.error === 'book_limit_reached') {
                failureReason = 'msg.sync_shelf_reason_limit';
                quota = result.quota ?? quota;
              }
              throw new Error(result.error);
            }
          }, async error => {
            epubLog(`rolling back new book upload: ${errMsg(error)}`);
            clearUploadFailed(sha256);
            await epub.removeBook(added.id, { localOnly: true }).catch(err => {
              epubStorageErr(`book rollback failed: ${errMsg(err)}`);
            });
            failed.push({ fileName, fileSize, reasonKey: failureReason });
          });
          return added.id;
        } catch (err) {
          card.finish();
          epubStorageErr(`book import failed: ${errMsg(err)}`);
          failed.push({ fileName, fileSize, reasonKey: 'msg.epub_file_unreadable' });
          return null;
        }
      });
      // Register immediately, in drop order; preparation may finish out of
      // order when the user selects a later book, but transfers do not.
      let transfer: Promise<void> | undefined;
      return scheduleTransfer(prepared, () => { transfer = startTransfer?.(); })
        .then(() => transfer);
    }));
    epub.clearError();
    if (quota) setImportQuota(quota);
    if (failed.length) setImportFailures(prev => [...prev, ...failed]);
    if (duplicates.size) setImportDuplicates(prev => [...prev, ...[...duplicates.entries()].sort(([a], [b]) => a - b).map(([, name]) => name)]);
  }, [epub, imports, l2.code, preparations, scheduleTransfer, shelf]);

  const handleFilesProcessed = useCallback((selection: EpubUploadResult) => {
    if (capacitySelectionRef.current) return;
    const capacity = bookImportCapacity(shelf, l2.code, importingRef.current);
    if (capacity && selection.files.length > capacity.remaining) {
      // The drop source objects still hold only deferred byte readers. A
      // cancelled selection never reaches the preparation or upload queue.
      capacitySelectionRef.current = true;
      setCapacitySelection({ selection, capacity, l2: l2.code });
      return;
    }
    void runBookImport(selection);
  }, [shelf, l2.code, runBookImport]);

  const cancelCapacitySelection = useCallback(() => {
    capacitySelectionRef.current = false;
    setCapacitySelection(null);
  }, []);

  const confirmCapacitySelection = useCallback((selection: EpubUploadResult) => {
    if (!capacitySelection || capacitySelection.l2 !== l2.code) {
      cancelCapacitySelection();
      return;
    }
    // Pending work can settle while the dialog is open. Re-check against
    // the latest local view before reserving or reading the chosen files.
    const capacity = bookImportCapacity(shelf, l2.code, importingRef.current);
    if (!capacity || selection.files.length > capacity.remaining) return;
    cancelCapacitySelection();
    void runBookImport(selection);
  }, [capacitySelection, l2.code, shelf, cancelCapacitySelection, runBookImport]);

  const handleOpenImport = useCallback(async (item: BookImport) => {
    if (openingIdRef.current !== null) return;
    if (item.localId) {
      await handleOpenBook(item.localId);
      return;
    }
    const preparation = preparations.prioritize(item.id);
    if (!preparation) return;
    // Reuse the usual open guard during preparation. Opening must wait for
    // the local write, not for the independent sequential upload queue.
    const provisionalId = `import-${item.id}`;
    openingIdRef.current = provisionalId;
    setOpeningId(provisionalId);
    try {
      const id = await preparation;
      if (id) {
        openingIdRef.current = null;
        await handleOpenBook(id);
      }
    } finally {
      if (openingIdRef.current === provisionalId) {
        openingIdRef.current = null;
        setOpeningId(null);
      }
    }
  }, [handleOpenBook, preparations]);

  // Close the book and return to the bookshelf (the handle is kept).
  const handleClose = useCallback(async () => {
    sourceCancelledRef.current = true;
    sourceScope.current = null;
    setSourceIntent(null);setSourceLanding(false);setSourceNotice(null);sourceQuoteHandled.current=false;
    markClosedLatch();
    setChromeVisible(false);
    setTocOpen(false);
    setSearchOpen(false);
    await epub.close();
    setLocation(null);
    pendingStartRef.current = null;
    historyRef.current = [];
    historyPageRef.current = [];
    setCanJumpBack(false);
  }, [epub]);

  // Close the book and return to the bookshelf (the handle is kept).
  const handleCloseReader = useCallback(() => {
    void handleClose();
  }, [handleClose]);

  // Keep the current close handler in a ref so the registration effect below
  // can run once. `handleClose` is recreated on every render (it closes over
  // the `useEpub` object, which is returned fresh each render), so depending
  // on it in the effect would re-run it every render and re-register a fresh
  // handler each time. The registered wrapper always calls the latest handler
  // through the ref.
  const closeReaderRef = useRef<() => void>(() => {});
  useEffect(() => {
    closeReaderRef.current = () => { void handleClose(); };
  });

  // Register the book's close handler so the nav menu's "Epub Reader" item can
  // close it (an alternative to the close button) when the reader is already
  // open — the Header calls requestCloseReader on a same-route nav click.
  useEffect(() => {
    registerCloseReader(() => closeReaderRef.current());
    return () => registerCloseReader(null);
  }, [registerCloseReader]);

  // Back (chromeless row button): undo the last in-book jump (TOC, search,
  // internal link) and return to the page it was made from. Falls back to
  // closing the book when the stack is empty (title-row back arrow keeps its
  // original close/shelf behavior).
  const handleBack = useCallback(() => {
    const prev = historyRef.current.pop();
    const prevPage = historyPageRef.current.pop();
    if (prev) {
      setHighlight(null);
      setCanJumpBack(historyRef.current.length > 0);
      gotoLocation(prev);
      if (prevPage) setCurrentPage(prevPage);
    } else {
      setCanJumpBack(false);
      void handleClose();
    }
  }, [gotoLocation, handleClose]);

  // Remove a book from the shelf (also the recovery action for a book whose
  // stored record can no longer be read).
  const handleRemoveBook = useCallback(async (id: string) => {
    try {
      await epub.removeBook(id);
    } catch (err) {
      epubStorageErr(`could not remove book ${id}: ${errMsg(err)}`);
    }
  }, [epub]);

  // Remove every unreadable book on the shelf in one go (one shelf reload).
  const handleRemoveBooks = useCallback(async (ids: string[]) => {
    try {
      await epub.removeBooks(ids);
    } catch (err) {
      epubStorageErr(`could not remove ${ids.length} book(s): ${errMsg(err)}`);
    }
  }, [epub]);

  /**
   * The book lists for the first-enable dialog (SPEC-130 § First enable).
   *
   * Computed from the same rules the upload path applies, so the lists are a
   * promise: per language, the most recently added books that fit the byte cap
   * and the plan limit upload, and everything else is removed with its reason.
   */
  const bookPlan = useMemo<{ upload: ShelfCandidate[]; remove: ShelfRemoval[] }>(() => {
    const pending = epub.books.filter((b) => !shelf.isOffline(b.id));
    const limit = shelf.limit || FREE_SHELF_PER_LANGUAGE;
    const byLanguage = new Map<string, EpubSummary[]>();
    for (const book of pending) {
      const key = normalizeLanguageCode(book.language ?? l2.code) ?? l2.code;
      const list = byLanguage.get(key) ?? [];
      list.push(book);
      byLanguage.set(key, list);
    }
    const upload: ShelfCandidate[] = [];
    const remove: ShelfRemoval[] = [];
    for (const [key, books] of byLanguage) {
      // Most recently added first: the ones a user is most likely to keep.
      const ordered = [...books].sort((a, b) => b.addedAt - a.addedAt);
      let accepted = 0;
      for (const book of ordered) {
        const candidate: ShelfCandidate = {
          id: book.id,
          name: book.fileName ?? book.id.slice(0, 8),
          byteSize: book.fileSize,
          l2: key,
        };
        if (book.fileSize > EBOOK_SYNC_MAX_BYTES) {
          remove.push({ ...candidate, reason: 'size' });
        } else if (accepted >= limit) {
          remove.push({ ...candidate, reason: 'limit' });
        } else {
          accepted += 1;
          upload.push(candidate);
        }
      }
    }
    return { upload, remove };
  }, [epub.books, l2.code, shelf]);

  /** Upload exactly the listed books, then remove exactly the listed ones. */
  const handleFirstSyncUploadAll = useCallback(async () => {
    for (const candidate of bookPlan.upload) {
      try {
        const stored = await loadEpub(candidate.id);
        if (!stored) continue;
        const book = epub.books.find((b) => b.id === candidate.id);
        const result = await shelf.syncImportedBook({
          sha256: candidate.id,
          bytes: stored.data,
          fileName: stored.meta.fileName || candidate.name,
          bookTitle: stored.meta.bookTitle, author: stored.meta.author ?? undefined, publicationYear: stored.meta.publicationYear, pdfPageCount: stored.meta.pdfPageCount,
          l2: candidate.l2,
          mime: book?.format === 'pdf' ? 'application/pdf' : 'application/epub+zip',
        });
        if (!result.ok) {
          // A failed upload keeps the book: it was never in the removal list.
          epubLog(`first sync: "${candidate.name}" stayed local (${result.error ?? 'upload failed'})`);
        }
      } catch (err) {
        epubStorageErr(`first sync of ${candidate.id.slice(0, 12)} failed: ${errMsg(err)}`);
      }
    }
    await handleRemoveBooks(bookPlan.remove.map((item) => item.id));
    await shelf.refresh();
  }, [bookPlan, epub, shelf, handleRemoveBooks]);

  /** Remove every pending local book; nothing is uploaded. */
  const handleFirstSyncRemoveAll = useCallback(async () => {
    await handleRemoveBooks(epub.books.filter((b) => !shelf.isOffline(b.id)).map((b) => b.id));
    await shelf.refresh();
  }, [epub, shelf, handleRemoveBooks]);

  /** Is this book on the account's shelf (i.e. does it have a server copy)? */
  const isOnShelf = useCallback(
    (sha256: string) => shelf.items.some((entry) => entry.sha256 === sha256),
    [shelf.items],
  );

  const { items, accountLoaded, isOffline, uploadFailed } = shelf;
  const { local: localBooks, remote: remoteBooks, missingCovers } = useMemo(
    () => ebookShelf(epub.books, items, accountLoaded, (id) => isOffline(id) && !uploadFailed(id)),
    [epub.books, items, accountLoaded, isOffline, uploadFailed],
  );

  useBookCovers(sourceLanding || sourceIntent ? [] : missingCovers);
  const bibliographyAttempts = useRef(new Set<string>());
  useEffect(() => {
    if (!accountLoaded || sourceLanding || sourceIntent) return;
    let cancelled = false;
    void (async () => {
      for (const book of epub.books) {
        if (cancelled) break;
        const row = items.find(item => item.kind === 'ebook' && item.sha256 === book.id);
        // Until the additive migration is live, do not write to the legacy
        // metadata endpoint on the real cloud shelf.
        if (!row?.fileName) continue;
        const bookTitle = !row.bookTitle ? book.bookTitle : undefined;
        const author = !row.author ? book.author ?? undefined : undefined;
        const publicationYear = row.publicationYear == null ? book.publicationYear : undefined;
        const pdfPageCount = row.pdfPageCount === null && book.format === 'pdf' ? book.pdfPageCount ?? undefined : undefined;
        if (!bookTitle && !author && !publicationYear && !pdfPageCount) continue;
        const key = JSON.stringify([book.id, bookTitle, author, publicationYear, pdfPageCount]);
        if (bibliographyAttempts.current.has(key)) continue;
        bibliographyAttempts.current.add(key);
        await updateShelfMetadata(book.id, 'ebook', { bookTitle, author, publicationYear, pdfPageCount }).catch(() => {
          bibliographyAttempts.current.delete(key);
        });
      }
    })();
    return () => { cancelled = true; };
  }, [epub.books, items, accountLoaded, sourceLanding, sourceIntent]);


  // Remember legacy local copies confirmed by the account so a later
  // removal cannot make them look like new imports.
  useEffect(() => {
    if (!accountLoaded) return;
    for (const book of localBooks) {
      if (isOnShelf(book.id) && !isOffline(book.id)) setAvailableOffline(book.id, true);
    }
  }, [localBooks, isOnShelf, accountLoaded, isOffline]);

  /**
   * Download an online-only book onto this device. The action-menu path stops
   * here (SPEC-130: "runs the same download with no reader open"); opening is
   * the card tap's job, in handleOpenRemote below.
   */
  const handleMakeOffline = useCallback(async (item: ShelfItem) => {
    const ok = await shelf.makeAvailableOffline(item);
    if (!ok) return;
    // The bytes are local now; the bookshelf list must pick them up.
    await epub.refreshBooks?.();
  }, [shelf, epub]);

  /** Card tap on an online-only book: download it, then open the reader. */
  const handleOpenRemote = useCallback(async (item: ShelfItem) => {
    const ok = await shelf.makeAvailableOffline(item);
    if (!ok) return;
    await epub.refreshBooks?.();
    handleOpenBook(item.sha256);
  }, [shelf, epub, handleOpenBook]);

  /** Drop this device's copy. The account's shelf and other devices keep it. */
  const handleMakeOnlineOnly = useCallback((item: ShelfItem) => {
    void epub.removeBook(item.sha256, { localOnly: true }).then(() => {
      shelf.makeOnlineOnly(item);
    }).catch((err) => {
      epubStorageErr(`could not drop the local copy of ${item.sha256.slice(0, 12)}: ${errMsg(err)}`);
    });
  }, [epub, shelf]);

  /** Remove from the shelf on every device, and free the bytes. */
  const handleRemoveShelfItem = useCallback(async (item: ShelfItem) => {
    try {
      await shelf.removeItem(item);
      await handleRemoveBook(item.sha256);
    } catch (err) {
      epubStorageErr(`could not remove shelf book ${item.sha256.slice(0, 12)}: ${errMsg(err)}`);
    }
  }, [shelf, handleRemoveBook]);

  // Dismiss the recovery notice without removing the book.
  const dismissOpenFailure = useCallback(() => {
    epub.clearOpenFailure();
    epub.clearError();
  }, [epub]);

  // Page turns keep the position in sync and persist it.
  const handleLocationChange = useCallback((loc: BookLocation) => {
    if (sourceLanding) return;
    setLocation(loc);
    void epub.saveLocation(loc);
  }, [epub, sourceLanding]);

  const [pdfOriginal, setPdfOriginal] = useState(true);
  const transientActions = !!epub.pdfDoc && pdfOriginal;
  const { shown: overlayShown, reveal: revealOverlay } = useReaderOverlay(transientActions ? epub.pdfDoc?.id : undefined);

  // Blank-space tap in the reader toggles the immersive chrome.
  const toggleChrome = useCallback(() => { revealOverlay(); setChromeVisible(v => !v); }, [revealOverlay]);

  const handleLemmatize = useCallback(async (texts: string[]) => {
    const res = await fetch(`${PYTHON_API_URL}/lemmatize-normalized/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts, l2: l2.code }),
    });
    const data = res.ok ? await res.json() : null;
    return data?.results ?? [];
  }, [l2.code]);

  const translationOwner=useTranslationOwner();
  const handlePageTranslate = useCallback(async (texts: string[],signal?:AbortSignal) => {
    try {
      const { byKey } = await translateTextsKeyed(texts, l1.code, l2.code,translationOwner,signal);
      return byKey;
    } catch {
      return {};
    }
  }, [l1.code, l2.code,translationOwner]);

  const sourceId=epub.pdfDoc?.id??epub.openBookId;
  const sourceBook=epub.books.find(b=>b.id===sourceId);
  const sourceKind=epub.pdfDoc && !epub.pdfDoc.fixedLayout?'pdf':'epub';
  const ctx: Partial<SavedWordContext> = webBookContext({kind:sourceKind,bookTitle:sourceBook?.bookTitle,
    id:sourceId??'',fileName:epub.fileName??sourceBook?.fileName,sha256:sourceId??undefined,
    ownedOnShelf:shelf.items.some(i=>i.sha256===sourceId),owner});


  // The book reader is active (book open, cover dismissed, content located).
  const bookReaderActive =
    epub.openBookId !== null && epub.coverTapped && !!epub.book && !!location;
  // PDF reader active — a format: 'pdf' entry opened. It shares the EPUB
  // reader's immersive chrome (centered muted title, Show toolbars + Close).
  const pdfActive = !!epub.pdfDoc && (!sourceLanding || epub.pdfDoc.pageCountReady);
  const readerActive = bookReaderActive || pdfActive;
  useStudySurface('reading',l2.code,readerActive);

  // Immerse while the book reader is open — the global app header hides so the
  // book fills the screen; the reader renders its own chrome as overlays.
  useEffect(() => {
    setImmersed(readerActive);
    return () => setImmersed(false);
  }, [readerActive, setImmersed]);

  // Reset the overlay chrome whenever the reader is not active.
  useEffect(() => {
    if (!readerActive) {
      setChromeVisible(false);
      setTocOpen(false);
      setSearchOpen(false);
    }
  }, [readerActive]);

  const finishRender = useCallback((failed = false) => {
    if (sourceCancelledRef.current || !sourceLanding || sourceFailed ||
        sourceScope.current?.owner !== ownerRef.current || sourceScope.current.language !== l2.code) return;
    if (failed) setSourceFailed(true);
    else setSourceLanding(false);
  }, [sourceLanding, sourceFailed, l2.code]);
  const label = t(sourceFailed ? 'msg.saved_source_unavailable' : downloadingSource ? 'log.downloading' : 'msg.loading');
  const landing = sourceLanding ? (
    <div key="wait" role="dialog" aria-modal="true" aria-label={label}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-4 bg-background px-6"
      onClick={event => event.stopPropagation()}>
      <button type="button" aria-label={t('action.close')} className="absolute right-4 top-4 rounded-full p-3 hover:bg-muted"
        onClick={() => { cancelSource(); window.close(); }}><X className="size-5" /></button>
      <div className="flex h-44 w-32 items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
        {/* Signed thumbnails and local data URLs must stay in this session. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {sourceCover ? <img alt="" referrerPolicy="no-referrer" className="size-full object-contain" src={sourceCover} onError={() => setSourceCover(undefined)} /> : <BookOpen size={40} />}
      </div>
      <h2 className="max-w-md text-center text-lg font-semibold">{sourceDownloadTitle || sourceIntent?.context.source?.title || sourceIntent?.context.textTitle || t('title.epub_reader')}</h2>
      {!sourceFailed && <progress className="h-2 w-56 accent-primary" aria-label={label} />}
      <p className="text-sm text-muted-foreground" role="status">{label}</p>
      {sourceFailed && sourceIntent && <button type="button" className="underline" onClick={() => {
        sourceConsumedRef.current = false;
        sourceQuoteHandled.current = false;
        setDownloadingSource(false);
        setSourceNotice(null);
        epub.clearError();
        void epub.close();
        setRetry(n => n + 1);
      }}>{t('action.retry')}</button>}
    </div>
  ) : null;
  if (sourceLanding && (!readerActive || sourceFailed || openingId)) return <div>{landing}</div>;
  if (!initialized) return <div className="flex min-h-[60vh] items-center justify-center"><Loader2 className="size-8 animate-spin" /></div>;

  return (
    // The opened book fills the entire viewport (h-screen): the top/bottom
    // chrome strips are reserved as padding inside the reader, so the page
    // area is exactly screen height − top margin − bottom margin and the
    // paginator measures against the true remaining height.
    <div
      className={`relative flex flex-col overflow-hidden ${
        readerActive
          ? 'h-screen w-full'
          : 'mx-auto max-w-7xl px-4 py-6 h-[calc(100vh-57px)]'
      }`}
      onClick={readerActive ? (event) => {
        // Quitting a dialog must never toggle the chrome: the click that
        // dismisses a Radix dialog can fall through to the reader surface
        // after the overlay unmounts (reader-tap-guard).
        if (isReaderTapSuppressed()) return;
        if (window.getSelection()?.toString()) return;
        const target = event.target as HTMLElement | null;
        if (target?.closest?.('a, button, input, textarea, select, [contenteditable="true"]')) return;
        toggleChrome();
      } : undefined}
    >
      {landing}
      {!sourceLanding && sourceNotice&&<div role="status" className="fixed top-16 left-1/2 z-50 max-w-[95vw] -translate-x-1/2 rounded bg-background px-3 py-2 text-xs text-muted-foreground shadow">{sourceNotice} <button onClick={()=>setSourceNotice(null)} aria-label={t('action.close')}>×</button></div>}
      {readerActive ? (
        /* ── Immersive book reader ── */
        <div className="contents" inert={sourceLanding}>
          {/* Top chrome: the app header (logo, cloud, search…) — hidden by
              default, glides down when the chrome is shown. */}
          <div
            className={`absolute inset-x-0 top-0 z-30 transition-transform duration-300 motion-reduce:transition-none ${
              chromeVisible ? 'translate-y-0' : '-translate-y-full'
            }`}
            inert={!chromeVisible}
            style={{ pointerEvents: chromeVisible ? 'auto' : 'none' }}
          >
            <ReaderChromeProvider immersed={false}>
              <Header />
            </ReaderChromeProvider>
          </div>

          {/* Reader actions move with the header and remain available in either state. */}
          <div
            className={`absolute z-40 flex items-center gap-2 transition-[transform,opacity] duration-300 motion-reduce:transition-none ${overlayShown || chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100'}`}
            onFocusCapture={revealOverlay}
            style={{ top: (HEADER_HEIGHT - 36) / 2, right: closeRightMargin, transform: chromeVisible ? 'translateY(57px)' : undefined }}
          >
            {canJumpBack && (
              <Button
                variant="outline"
              className={transientActions ? 'border-input/30 bg-background/30 text-foreground hover:bg-muted/30 hover:text-foreground' : undefined}
                size="sm"
                onClick={handleBack}
                aria-label={t('action.back_to_page', { n: currentPage })}
                title={t('action.back_to_page', { n: currentPage })}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span className="hidden md:inline">{t('action.back_to_page', { n: currentPage })}</span>
              </Button>
            )}
            <Button
              variant="outline"
              className={transientActions ? 'border-input/30 bg-background/30 text-foreground hover:bg-muted/30 hover:text-foreground' : undefined}
              size="sm"
              onClick={toggleChrome}
              aria-expanded={chromeVisible}
              aria-label={t(chromeVisible ? 'action.hide_toolbars' : 'action.show_toolbars')}
              title={t(chromeVisible ? 'action.hide_toolbars' : 'action.show_toolbars')}
            >
              <PanelTopOpen className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{t(chromeVisible ? 'action.hide_toolbars' : 'action.show_toolbars')}</span>
            </Button>
            <Button
              variant="outline"
              className={transientActions ? 'border-input/30 bg-background/30 text-foreground hover:bg-muted/30 hover:text-foreground' : undefined}
              size="sm"
              onClick={handleCloseReader}
              aria-label={t('action.close')}
              title={t('action.close')}
            >
              <X className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{t('action.close')}</span>
            </Button>
          </div>

          {/* The reader — top/bottom strips are reserved for the chrome and
              the muted chapter title / page count, so toggling the chrome
              never reflows the book. */}
          <div className="flex min-h-0 flex-1 flex-col">
            {pdfActive ? (
              <PdfReaderPanel
                onSourceRender={sourceLanding ? finishRender : undefined}
                key={epub.pdfDoc!.id}
                onToggleChrome={toggleChrome}
                data={epub.pdfDoc!.data}
                fixedLayout={epub.pdfDoc!.fixedLayout}
                pageCount={epub.pdfDoc!.pageCount}
                outline={epub.pdfDoc!.outline}
                fileName={epub.fileName ?? 'book.pdf'}
                sourceId={epub.pdfDoc!.id}
                initialPage={sourceIntent?.kind==='pdf'&&!epub.pdfDoc!.fixedLayout
                  ? (savedSourcePdfPage(sourceIntent,epub.pdfDoc!.pageCount)??epub.pdfDoc!.page)
                  : sourceIntent?.context.source?.location?.kind==='page'
                    ? Math.max(1,Math.min(epub.pdfDoc!.pageCount,sourceIntent.context.source.location.page))
                    : sourceIntent?.pageHint ? Math.max(1,Math.min(epub.pdfDoc!.pageCount,sourceIntent.pageHint)) : epub.pdfDoc!.page}
                savedSourceQuote={sourceIntent?.kind==='pdf'&&!epub.pdfDoc!.fixedLayout?undefined:sourceIntent?.context.text}
                onPageChange={(page) => { revealOverlay(); if (!sourceLanding) void epub.savePdfPage(page); }}
                onOriginalChange={setPdfOriginal}
                revealOverlay={revealOverlay}
                overlayShown={overlayShown || chromeVisible}
                l1={l1}
                l2={l2}
                ctx={ctx}
                onLemmatize={handleLemmatize}
                onPageTranslate={handlePageTranslate}
                chromeVisible={chromeVisible}
                chromeInset={closeRightMargin}
                immersiveReserve={{ top: TOP_CHROME_RESERVE, bottom: BOTTOM_CHROME_RESERVE }}
              />
            ) : (
              <EpubReaderPanel
                onSourceRender={sourceLanding ? finishRender : undefined}
                key={epub.openBookId}
                book={epub.book!}
                chapterLabel={chapterLabel??undefined}
                location={location!}
                jumpNonce={jumpNonce}
                l2={l2} l1={l1}
                ctx={ctx}
                highlight={highlight}
                onHighlightDismiss={() => setHighlight(null)}
                onLemmatize={handleLemmatize}
                onPageTranslate={handlePageTranslate}
                onLocationChange={handleLocationChange}
                onOpenLink={handleOpenLink}
                immersive
                immersiveReserve={{ top: TOP_CHROME_RESERVE, bottom: BOTTOM_CHROME_RESERVE }}
                chromeVisible={chromeVisible}
                onOpenToc={epub.toc.length > 0 ? () => setTocOpen(true) : undefined}
                onOpenSearch={() => setSearchOpen(true)}
                onOpenAskAi={() => setAskAiOpen(true)}
                onPageTextChange={setCurrentPageText}
                topOverlay={
                  <span className="max-w-[85%] truncate text-xs text-muted-foreground">
                    {chapterLabel || epub.fileName || t('title.epub_reader')}
                  </span>
                }
                pageInfoOverlay={(page, total, isEstimate) => (
                  <span className="text-xs text-muted-foreground">
                    {page}
                    {total > 0 ? ` / ${isEstimate ? '~' : ''}${total}` : ''}
                  </span>
                )}
                onPageChange={(page) => setCurrentPage(page)}
              />
            )}
          </div>
        </div>
      ) : (
        /* ── Bookshelf / cover / error (regular app chrome) ── */
        <>
          {/* Only the opened-book non-immersive loading/cover states need
              this title row. The shelf owns its empty-state heading and
              populated filter/sort row, including the quota. */}
          {epub.openBookId && (
            <div className="mb-4 flex items-center gap-3 flex-shrink-0">
              <button
                onClick={handleBack}
                aria-label={t('action.back')}
                title={t('action.back')}
                className="flex-shrink-0 rounded-md p-1 text-foreground transition-colors hover:bg-muted"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <h1 className="min-w-0 flex-1 text-xl font-bold truncate">
                {chapterLabel || epub.fileName || t('title.epub_reader')}
              </h1>
            </div>
          )}

          <div className="flex min-h-0 flex-1 flex-col">
            {/* Recovery notice: a stored book could not be read (its binary
                file is gone, or the read failed). Shown above the shelf so the
                user keeps their library while being offered the fix. */}
            {failedOpenId && (
              <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3">
                <TriangleAlert className="h-5 w-5 flex-shrink-0 text-destructive" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-destructive">
                    {t('msg.epub_unreadable_book')}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t('msg.epub_file_unreadable')}
                  </p>
                  {failedBookName && (
                    <p className="truncate text-xs font-medium text-foreground">{failedBookName}</p>
                  )}
                </div>
                <Button variant="outline" size="sm" onClick={() => handleRemoveBook(failedOpenId)}>
                  <Trash2 className="h-3.5 w-3.5" />
                  {t('action.remove')}
                </Button>
                <Button variant="ghost" size="sm" onClick={dismissOpenFailure}>
                  {t('action.close')}
                </Button>
              </div>
            )}

            {!epub.openBookId ? (
              <>
              {booksFirstEnable[0] && (
                <FirstEnablePrompt
                  subject="books"
                  uploading={bookPlan.upload}
                  removing={bookPlan.remove}
                  ready
                  isPro={shelf.isPro}
                  limit={shelf.limit || FREE_SHELF_PER_LANGUAGE}
                  proLimit={PRO_SHELF_PER_LANGUAGE}
                  maxMb={Math.round(EBOOK_SYNC_MAX_BYTES / (1024 * 1024))}
                  onUploadAll={handleFirstSyncUploadAll}
                  onRemoveAll={handleFirstSyncRemoveAll}
                  onAnswered={booksFirstEnable[1]}
                />
              )}
              {/* SPEC-133 A4 — the bookshelf, not the immersive reader: the
                  reader is a full-screen surface, so a card there would fight
                  it. Reading is the session a pocket device wins. */}
              <PromoBanner
                promo={PROMO_IDS.webReadOnPhone}
                messageKey="promo.read_continue_mobile"
                linkHref="/get-apps"
                linkTag="app"
              />
              <EpubBookshelf
                books={localBooks}
                cloudCapacity={cloudCapacity}
                importing={importing}
                l2Code={l2.code}
                onOpenBook={handleOpenBook}
                onOpenImport={handleOpenImport}
                onRemoveBook={handleRemoveBook}
                onRemoveBooks={handleRemoveBooks}
                onFilesProcessed={handleFilesProcessed}
                openingId={openingId}
                unreadable={epub.unreadable}
                error={failedOpenId ? null : epub.error ? t(epub.error) : null}
                remoteBooks={remoteBooks}
                isOffline={isOnShelf}
                onMakeOffline={(item) => { void handleMakeOffline(item); }}
                onOpenRemote={(item) => { void handleOpenRemote(item); }}
                onRemoveRemote={(item) => { void handleRemoveShelfItem(item); }}
                isOnShelf={isOnShelf}
                onMakeOnlineOnly={(item) => handleMakeOnlineOnly(item)}
                downloadProgress={shelf.downloadProgress}
                downloadingSha={shelf.downloadingSha}
                uploadFailed={shelf.uploadFailed}
                retryingUploads={shelf.retryingUploads}
                onRetryUpload={(sha256) => { void shelf.retryUpload(sha256); }}
              />
              </>
            ) : openingId ? (
              <div className="flex min-h-[40vh] items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              </div>
            ) : epub.error ? (
              /* An open failed *after* the book id was set (e.g. the model
                 could not be re-parsed) — report it instead of spinning. */
              <div className="flex flex-col items-center justify-center min-h-[40vh] gap-3">
                <p className="text-sm text-destructive">{t(epub.error)}</p>
                <div className="flex items-center gap-2">
                  {failedOpenId && (
                    <Button variant="outline" size="sm" onClick={() => handleRemoveBook(failedOpenId)}>
                      <Trash2 className="h-3.5 w-3.5" />
                      {t('action.remove')}
                    </Button>
                  )}
                  <button
                    onClick={handleClose}
                    className="rounded px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                  >
                    {t('action.close')}
                  </button>
                </div>
              </div>
            ) : !epub.coverTapped && epub.coverUrl && epub.book ? (
              /* ── Cover ── */
              <div className="flex items-center justify-center min-h-[60vh]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={epub.coverUrl}
                  alt={t('label.cover')}
                  className="max-h-[70vh] max-w-full cursor-pointer rounded-lg shadow-xl transition-transform hover:scale-[1.02]"
                  onClick={handleCoverTap}
                />
              </div>
            ) : epub.book && !location ? (
              /* Book open but the resume jump hasn't landed yet — never a
                 blank page. */
              <div className="flex min-h-[40vh] items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              </div>
            ) : null}
          </div>

          {/* Preflight never starts reads or uploads, and the previous batch's
              outcome dialog waits rather than competing for modal focus. */}
          {capacitySelection && <EpubImportCapacityDialog
            selection={capacitySelection.selection}
            capacity={bookImportCapacity(shelf, l2.code, importing) ?? capacitySelection.capacity}
            onCancel={cancelCapacitySelection}
            onConfirm={confirmCapacitySelection}
          />}
          {!capacitySelection && <EpubImportDialog
            failures={importFailures}
            duplicates={importDuplicates}
            quota={importQuota}
            onClose={() => { setImportFailures([]); setImportDuplicates([]); setImportQuota(undefined); }}
          />}
        </>
      )}

      {/* ── TOC modal (replaces the sidebar) ── */}
      {epub.toc.length > 0 && (
        <Dialog open={tocOpen} onOpenChange={(o) => {
          if (!o) suppressReaderTap(); // the dismissing click must not toggle the chrome
          setTocOpen(o);
        }}>
          <DialogContent className="flex max-h-[80vh] flex-col sm:max-w-lg z-[70]" overlayClassName="z-[70]">
            <DialogHeader className="flex-row items-center justify-between pr-10">
              <DialogTitle>{t('title.chapters')}</DialogTitle>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => navigateTo(chapterNav.prev?.location ?? null)}
                  disabled={!chapterNav.prev}
                  className="flex items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 transition-colors"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  {t('action.previous_chapter')}
                </button>
                <button
                  onClick={() => navigateTo(chapterNav.next?.location ?? null)}
                  disabled={!chapterNav.next}
                  className="flex items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 transition-colors"
                >
                  {t('action.next_chapter')}
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <EpubChapterSidebar
                toc={epub.toc}
                markers={epub.markers}
                activeLocation={location}
                onLoadChapter={handleLoadChapter}
              />
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* ── Search modal (replaces the sidebar) ── */}
      {/* Fixed height, independent of the result count (SPEC-085 §9): the
          search bar stays pinned at the top and the results area reserves
          its space even when empty, so the bar sits well above the software
          keyboard. */}
      <Dialog open={searchOpen} onOpenChange={(o) => {
        if (!o) suppressReaderTap(); // the dismissing click must not toggle the chrome
        setSearchOpen(o);
      }}>
        <DialogContent className="flex h-[min(70vh,560px)] flex-col sm:max-w-lg z-[70]" overlayClassName="z-[70]">
          <DialogHeader>
            <DialogTitle>{t('action.search')}</DialogTitle>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col">
            <EpubSearchPanel
              onSearch={epub.searchBook}
              onNavigate={handleSearchNavigate}
              initialQuery={searchQuery}
              queryNonce={searchNonce}
            />
          </div>
        </DialogContent>
      </Dialog>

      {/* ── "Ask AI" summary chat — auto-summarizes the current page on open and
          preloads the chapter / book-so-far summary buttons. ── */}
      <Dialog open={askAiOpen} onOpenChange={(o) => {
        if (!o) suppressReaderTap();
        setAskAiOpen(o);
      }}>
        <DialogContent className="flex h-[min(70vh,560px)] flex-col sm:max-w-lg z-[70]" overlayClassName="z-[70]">
          <DialogHeader>
            <DialogTitle>{t('action.ask_ai')}</DialogTitle>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <AiExplanation
              word={epub.fileName ?? t('title.epub_reader')}
              contextText={undefined}
              contextForm={undefined}
              entryFound={true}
              demandMode
              storageKey={epub.openBookId ? `lp-ask-ai:epub:${epub.openBookId}` : undefined}
              followUpPresets={READER_ASK_AI_EPUB_PRESETS}
              quoteChips
              onQuotePress={openSearchFor}
              readerContent={
                {
                  text: epubFullBookText,
                  page: currentPageText,
                  chapter: epubChapterText,
                  bookUpToChapter: epubBookUpToText,
                } satisfies ReaderAiContent
              }
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
