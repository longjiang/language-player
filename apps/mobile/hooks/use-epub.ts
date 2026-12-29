import { initialPdfSourcePage } from '@/lib/pdf-saved-source';
import { findSavedQuote, type SourceIntent } from '@/lib/saved-source-navigation';
import type { PortableEpubLocation } from '@langplayer/utils';
import { Alert } from 'react-native';
import { EBOOK_SYNC_MAX_BYTES, createBookImports, type BookImport } from '@langplayer/shared';
import { useState, useCallback, useRef, useEffect } from 'react';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { File } from 'expo-file-system';
import { isAltBookFileName, md5, normalizeBookImport, parseFixedLayoutArchive, type FixedLayoutArchive } from '@langplayer/utils';
import {
  openEpubBook,
  loadEpubArchive,
  inspectEpubBook,
  sanitizeEpubId,
  unwrapEpubZipFile,
  type EpubBookModel,
  type BookLocation,
  type TocMarker,
} from '@/lib/epub-book';
import {
  saveEpub,
  listEpubs,
  updateEpubMeta,
  deleteEpub,
  getEpub,
  readLegacyState,
  clearLegacyState,
  ensureLibraryDir,
  libraryFileUri,
  setReaderClosed,
  clearReaderClosed,
  isReaderClosed,
  setLastOpenBook,
  clearLastOpenBook,
  getLastOpenBook,
  type EpubMeta,
  type EpubSummary,
} from '@/lib/epub-store';
import { listShelf, updateShelfMetadata } from '@/lib/shelf-sync';
import { persistBookCover } from '@/lib/book-cover';
import { sha256FileHex } from '@/lib/book-hash';
import {
  enqueueEpubBookDelete,
  enqueueEpubBookUpsert,
  migrateEpubBookIds,
  reconcileImportedBook,
} from '@/lib/epub-sync';
import { EPUB_SYNC_ENTITY } from '@/lib/epub-sync-merge';
import { subscribeEntity } from '@/lib/sync-engine';
import type { TocItem } from '@/lib/epub-parser';
import type { ContentBlock } from '@/lib/parse-markdown';
import { log, logerr } from '@/lib/logger';
import {
  closePdf,
  isPdfFile,
  isPdfFileName,
  openPdf,
  type PdfOutlineNode,
} from '@/lib/pdf-reader';
import { fixedLayoutResume } from '@/lib/fixed-layout-epub';
import { useT } from '@/hooks/use-t';
import { isOfflineModeError } from '@/lib/offline-mode';

/** One SHA-256 backfill per app session, however often the shelf reloads. */
let bookIdMigrationStarted = false;

function bibliographicPatch(meta: EpubMeta, declared: { title?: string | null; author?: string | null; publicationYear?: number | null }): Partial<EpubMeta> {
  return {
    ...(!meta.bookTitle && declared.title?.trim() ? { bookTitle: declared.title.trim(), title: declared.title.trim() } : {}),
    ...(!meta.author && declared.author?.trim() ? { author: declared.author.trim() } : {}),
    ...(!meta.publicationYear && declared.publicationYear ? { publicationYear: declared.publicationYear } : {}),
  };
}

// Backfill only declared fields still missing on the account shelf, not the
// legacy filename or reading state. An offline or absent shelf is harmless.
async function backfillShelfBibliography(meta: EpubMeta, patch: Partial<EpubMeta>) {
  if (!meta.bookId || !Object.keys(patch).length) return;
  try {
    const { items } = await listShelf('ebook');
    const row = items.find(item => item.sha256 === meta.bookId);
    // Pre-migration servers cannot safely accept metadata-only updates.
    if (!row?.fileName) return;
    const fields = {
      ...(!row.bookTitle && patch.bookTitle ? { bookTitle: patch.bookTitle } : {}),
      ...(!row.author && patch.author ? { author: patch.author } : {}),
      ...(!row.publicationYear && patch.publicationYear ? { publicationYear: patch.publicationYear } : {}),
    };
    if (Object.keys(fields).length) await updateShelfMetadata(meta.bookId, 'ebook', fields);
  } catch (error) {
    log('[LP Mobile] Shelf: bibliography backfill skipped', String(error));
  }
}

/**
 * An open PDF shelf entry (SPEC-089 / ADR-0061).
 *
 * PDFs are not parsed into a whole-book block stream: each page becomes
 * markdown on demand through `/vision`, so the session carries only what the
 * native renderer reported (page count, outline) plus the file handle's URI.
 * `PdfReaderPanel` owns everything else (current page, its converted markdown).
 */
export interface PdfBookSession {
  /** Local shelf handle (`EpubMeta.id`). */
  id: string;
  /** Cross-device content key (`EpubMeta.bookId`) — the stable key for the
   *  local Re-recognize budget; falls back to the local handle when absent. */
  bookId?: string;
  /** `file://` URI of the stored PDF. */
  uri: string;
  fixedLayout?: FixedLayoutArchive;
  fileName: string;
  pageCount: number;
  outline: PdfOutlineNode[];
  /** PDF metadata title, when the document carries one. */
  title: string | null;
  /** Page to open (1-based) — the stored resume point (SPEC-089). */
  initialPage: number;
}

/**
 * Local shelf handle for a picked file. `sanitizeEpubId` always appends
 * `.epub`; a PDF handle must keep the right extension because
 * `libraryFileUri(id)` reuses it as the stored file's name (SPEC-089).
 */
function bookHandleFor(displayName: string): string {
  const handle = sanitizeEpubId(displayName);
  return /\.pdf$/i.test(displayName) ? handle.replace(/\.epub$/i, '.pdf') : handle;
}

export interface ImportedBookUpload {
  /** SHA-256 of the stored bytes (`meta.bookId`); null when it could not be
   *  computed (the book then stays local-only). */
  sha256: string | null;
  /** `file://` URI of the stored book. */
  fileUri: string;
  fileName: string;
  /** `application/pdf` for PDFs; the shelf defaults to `application/epub+zip`. */
  mime?: string;
  /** Language the book counts against on the shelf. */
  l2: string;
  title: string;
  bookTitle?: string;
  author?: string;
  publicationYear?: number;
  pdfPageCount?: number;
  /** 0–1 fraction of the upload stage. */
  onProgress: (fraction: number) => void;
}

export interface ImportedBookUploadResult {
  ok: boolean;
  error?: string;
}

export type ImportedBookUploader = (
  input: ImportedBookUpload,
) => Promise<ImportedBookUploadResult>;

export interface UseEpubOptions {
  /** New imports roll back on upload failure. Existing copies retain retry (SPEC-130). */
  uploadBook?: ImportedBookUploader;
}

/** Reuse the persisted cover only while its file still exists; otherwise
 *  return null so openEpubBook re-extracts the cover from the EPUB. */
async function coverUriIfExists(coverUri: string | null): Promise<string | null> {
  if (!coverUri?.startsWith('file://')) return coverUri;
  const info = await FileSystem.getInfoAsync(coverUri);
  return info.exists ? coverUri : null;
}

/**
 * Content keys for a stored book file.
 *
 * `digest` is the local-only MD5 content id used to dedupe imports (the value
 * `bookId` used to hold); `sha256` is the cross-device book key SPEC-065/SPEC-130
 * settled on. Both are over the bytes that will actually be stored, so the same
 * file always produces the same keys regardless of its name.
 */
async function hashBookContent(uri: string): Promise<{ digest: string | null; sha256: string | null }> {
  const sha256 = await sha256FileHex(uri);
  try {
    const b64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return { digest: `md5-${md5(b64)}`, sha256 };
  } catch {
    return { digest: null, sha256 };
  }
}

/**
 * Where to resume a book: the portable (cross-device) position first — that is
 * what a pull from another device updates — then the native position, then the
 * first TOC marker (SPEC-065 § Portable location § resolution order).
 *
 * `fromSync` tells the caller the portable position won, so the native
 * location/char progress can be brought in line before the first page turn.
 */
function resolveResumeLocation(
  meta: EpubMeta,
  m: EpubBookModel,
): { location: BookLocation | null; fromSync: boolean } {
  if (meta.syncLocation) {
    const progress = meta.totalChars > 0 ? meta.readChars / meta.totalChars : null;
    const portable = m.resolvePortableLocation(meta.syncLocation, progress);
    if (portable && portable.blockIndex < m.blocks.length) {
      return { location: portable, fromSync: true };
    }
    log(`[LP Mobile] 📖 portable location for "${meta.fileName}" did not resolve — using the local position`);
  }
  if (meta.lastLocation && meta.lastLocation.blockIndex < m.blocks.length) {
    return { location: meta.lastLocation, fromSync: false };
  }
  return {
    location: m.markers[0]?.location ?? (m.blocks.length > 0 ? { blockIndex: 0, offset: 0 } : null),
    fromSync: false,
  };
}

/** Recursively copy a directory (used for unzipped EPUB folder packages). */
async function copyDirectoryContents(srcDir: string, destDir: string): Promise<void> {
  const entries = await FileSystem.readDirectoryAsync(srcDir);
  for (const name of entries) {
    const src = `${srcDir}${name}`;
    const dst = `${destDir}${name}`;
    const info = await FileSystem.getInfoAsync(src);
    if (info.isDirectory) {
      await FileSystem.makeDirectoryAsync(dst, { intermediates: true });
      await copyDirectoryContents(`${src}/`, `${dst}/`);
    } else {
      await FileSystem.copyAsync({ from: src, to: dst });
    }
  }
}

export interface UseEpubReturn {
  /** Bookshelf entries (metadata only), sorted by last read. */
  books: EpubSummary[];
  /** Id of the currently open book, or null when showing the bookshelf. */
  openBookId: string | null;
  /** The open PDF session (SPEC-089), or null for an EPUB / the bookshelf.
   *  When set, the reader screen renders `PdfReaderPanel` instead of the EPUB
   *  paginated reader — PDFs have no whole-book block stream. */
  pdfDoc: PdfBookSession | null;
  loading: boolean;
  /** Provisional cards, from picker selection through server confirmation. */
  importing: BookImport[];
  failedUploads: ReadonlySet<string>;
  retryUpload: (id: string) => void;
  /** Error message (a translation key, or null). */
  error: string | null;
  /** Value for the `{format}` placeholder of `msg.file_open_failed`, if any. */
  errorFormat: 'PDF' | 'EPUB' | null;
  /** True when the reader was explicitly closed for this L2 (persisted) —
   *  the bookshelf must NOT auto-open the last book until a book is opened
   *  again (user request: closed stays closed across nav + relaunch). */
  readerClosed: boolean;
  /** The book the user left open in this L2, persisted when a book is opened and
   *  cleared by an explicit close. The mount-time auto-open runs only when this
   *  is set, so the reader never snaps into a book the user never had open. */
  lastOpenBookId: string | null;
  /** True once the persisted record above has been READ for this L2. The
   *  auto-open must wait for it: `null` is a valid "closed" answer, so a decision
   *  taken before the read resolves would latch the shelf for the whole mount. */
  lastOpenBookLoaded: boolean;
  /** Nested TOC items of the open book. */
  toc: TocItem[];
  /** Flattened TOC entries resolved to whole-book locations. */
  markers: TocMarker[];
  /** Whole-book block stream (all linear spine items in order). */
  blocks: ContentBlock[] | null;
  chapterLabels: { blockIndex: number; label: string }[];
  totalChars: number;
  fileName: string | null;
  epubTitle: string;
  epubAuthor: string;
  coverUrl: string | null;
  /** Whether the reader has entered content (cover dismissed / skipped). */
  coverTapped: boolean;
  /** Location to resume at once the cover is dismissed. */
  initialLocation: BookLocation | null;
  /** Canonical zip paths of the spine items (for internal link resolution). */
  spineHrefs: string[];
  /** True once the bookshelf has been loaded (and legacy state migrated). */
  ready: boolean;
  /** Reload the bookshelf from storage (runs legacy migration once). */
  refreshBooks: () => Promise<void>;
  /** Import one EPUB from the document picker and open it at its cover. */
  pickFile: (importLanguage?: string) => Promise<void>;
  /** Open a stored book; returns the location to resume at.
   *
   *  `quiet` reports a failure through the book's shelf badge only — no error
   *  banner. The mount-time auto-open uses it: the user did not ask for that
   *  book, so a banner about it (naming nothing, when its metadata is gone) is
   *  noise on top of the badges. */
  openBook: (id: string, opts?: { skipCover?: boolean; quiet?: boolean; sourceIntent?: SourceIntent; sourceOpenCurrent?: () => boolean }) => Promise<BookLocation | null>;
  /** Close the book and return to the bookshelf (the handle is kept). */
  close: () => Promise<void>;
  /** Enter the reader after the cover has been tapped. */
  dismissCover: () => void;
  /** Persist the current reading location + progress. */
  saveLocation: (loc: BookLocation) => Promise<void>;
  /** Remember the PDF page being read (SPEC-089 § Reading position). */
  savePdfPage: (page: number) => Promise<void>;
  toPortableLocation: (loc: BookLocation) => PortableEpubLocation | undefined;
  resolvePortableLocation: (location: PortableEpubLocation) => BookLocation | null;
  /** Resolve a TOC/internal link href to a location in the open book. */
  resolveHref: (href: string, fromHref?: string) => Promise<BookLocation | null>;
  /** Remove a book from the shelf (deletes its stored handle + files). */
  removeBook: (id: string, options?: { localOnly?: boolean }) => Promise<void>;
  /** Remove several books with ONE shelf reload (the "remove all unreadable"
   *  recovery; N single removals would re-list the shelf N times). */
  removeBooks: (ids: string[]) => Promise<void>;
  /** Id of the book whose most recent open attempt failed, or null. Drives the
   *  recovery notice + one-click Remove on the reader's error state. */
  openFailureId: string | null;
  /** Dismiss the open-failure notice (the book stays on the shelf, badged). */
  clearOpenFailure: () => void;
}

export function useEpub(l2Code?: string, options?: UseEpubOptions): UseEpubReturn {
  const t = useT();
  const [books, setBooks] = useState<EpubSummary[]>([]);

  // SPEC-130: repair older local downloads without delaying the shelf or
  // fetching online-only books. Check coverless books once per mount.
  const checkedCovers = useRef(new Set<string>());
  useEffect(() => {
    let cancelled = false;
    async function repairCovers() {
      for (const entry of books) {
        if (cancelled) return;
        if (entry.unavailable || checkedCovers.current.has(entry.id)) continue;
        try {
          if (await coverUriIfExists(entry.coverUrl)) continue;
          const uri = libraryFileUri(entry.id);
          const pdf = entry.format === 'pdf' || await isPdfFile(uri);
          const info = pdf ? null : await inspectEpubBook(uri, `repair_${entry.id}`);
          let coverUrl: string | null;
          try {
            coverUrl = await persistBookCover(entry.id, uri, pdf, info?.coverUrl);
          } finally {
            await info?.cleanup();
            if (pdf && pdfDocRef.current?.uri !== uri && !openLoadingRef.current) {
              await closePdf(uri).catch(() => undefined);
            }
          }
          if (!coverUrl || cancelled) continue;
          await updateEpubMeta(entry.id, { coverUrl });
          if (!cancelled) setBooks(prev => prev.map(item =>
            item.id === entry.id ? { ...item, coverUrl } : item));
        } catch (error) {
          log('[LP Mobile] Shelf: cover recovery failed', String(error));
        } finally {
          if (!cancelled) checkedCovers.current.add(entry.id);
        }
      }
    }
    void repairCovers();
    return () => { cancelled = true; };
  }, [books]);
  const [openBookId, setOpenBookId] = useState<string | null>(null);
  /** Open PDF session (SPEC-089). Mutually exclusive with `model`. */
  const [pdfDoc, setPdfDoc] = useState<PdfBookSession | null>(null);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState<BookImport[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** Format named by `msg.file_open_failed` ("Could not open this PDF file."),
   *  or null for messages that take no placeholder. */
  const [errorFormat, setErrorFormat] = useState<'PDF' | 'EPUB' | null>(null);
  /** Set when an open attempt failed — a null `openBook` result alone is not a
   *  failure signal (a re-open of the already-open book also returns null). */
  const [openFailureId, setOpenFailureId] = useState<string | null>(null);
  const [model, setModel] = useState<EpubBookModel | null>(null);
  const [coverTapped, setCoverTapped] = useState(false);
  const [initialLocation, setInitialLocation] = useState<BookLocation | null>(null);
  const [ready, setReady] = useState(false);
  /** Persisted "reader closed" latch for this L2 — true after an explicit
   *  close, blocks the mount-time auto-open until a book is opened again. */
  const [readerClosed, setReaderClosedState] = useState(false);
  /** Book left open in this L2 (see `lastOpenBookId`). */
  const [lastOpenBookId, setLastOpenBookState] = useState<string | null>(null);
  /** Whether the persisted open-book record for this L2 has been read yet. */
  const [lastOpenBookLoaded, setLastOpenBookLoaded] = useState(false);
  /** Keep the latest L2 available to close()/openBook() without re-creating
   *  them (their identities must stay stable). */
  const l2Ref = useRef('');
  useEffect(() => {
    l2Ref.current = l2Code ?? '';
  }, [l2Code]);
  // Load the latch (and re-check when the L2 changes).
  useEffect(() => {
    let cancelled = false;
    if (!l2Code) { setReaderClosedState(false); return; }
    void isReaderClosed(l2Code).then((closed) => {
      if (!cancelled) setReaderClosedState(closed);
    });
    return () => { cancelled = true; };
  }, [l2Code]);
  // Load the "which book is open" record the mount-time auto-open gates on.
  useEffect(() => {
    let cancelled = false;
    setLastOpenBookLoaded(false);
    if (!l2Code) { setLastOpenBookState(null); setLastOpenBookLoaded(true); return; }
    void getLastOpenBook(l2Code).then((id) => {
      if (cancelled) return;
      setLastOpenBookState(id);
      setLastOpenBookLoaded(true);
    });
    return () => { cancelled = true; };
  }, [l2Code]);

  const modelRef = useRef<EpubBookModel | null>(null);
  /** Latest PDF session, for close() (which must not re-create on state change). */
  const pdfDocRef = useRef<PdfBookSession | null>(null);
  const openBookIdRef = useRef<string | null>(null);
  useEffect(() => {
    pdfDocRef.current = pdfDoc;
  }, [pdfDoc]);
  const openLoadingRef = useRef(false);
  const migratedRef = useRef(false);
  /** Latest uploader, kept in a ref so `pickFile`'s identity (and therefore the
   *  screen's handlers) do not change on every render of the shelf hook. */
  const uploadBookRef = useRef<ImportedBookUploader | undefined>(options?.uploadBook);
  useEffect(() => {
    uploadBookRef.current = options?.uploadBook;
  }, [options?.uploadBook]);

  const setCurrentModel = useCallback((m: EpubBookModel, id: string, skipCover: boolean, resume: BookLocation | null) => {
    log('[epub] setCurrentModel', { id, skipCover, hadModel: Boolean(modelRef.current), prevId: openBookIdRef.current });
    modelRef.current?.close().catch(() => {});
    modelRef.current = m;
    const formerSource = pdfDocRef.current;
    if (formerSource && !formerSource.fixedLayout) void closePdf(formerSource.uri).catch(() => undefined);
    pdfDocRef.current = null;
    setPdfDoc(null);
    openBookIdRef.current = id;
    setModel(m);
    setOpenBookId(id);
    setCoverTapped(skipCover);
    setInitialLocation(resume);
    setError(null);
      setErrorFormat(null);
    setOpenFailureId(null);
  }, []);

  /**
   * List the shelf, flagging the books whose library file is gone.
   *
   * A metadata read failure is *reported*, never rendered as an empty library
   * (and the stat pass is skipped: with the list unknown there is nothing to
   * flag).
   */
  const loadBooks = useCallback(async () => {
    let list: EpubSummary[];
    try {
      list = await listEpubs();
    } catch (err) {
      // non-info-level: caught storage exception — the stack trace is what
      // identifies why the library could not be read.
      logerr(`[LP Mobile] 📚 could not read the book library: ${(err as Error)?.message ?? err}`);
      setError('msg.epub_file_unreadable');
      setBooks([]);
      return;
    }
    const flagged: EpubSummary[] = [];
    for (const book of list) {
      try {
        const info = await FileSystem.getInfoAsync(libraryFileUri(book.id));
        flagged.push(info.exists ? book : { ...book, unavailable: 'unreadable' as const });
      } catch (err) {
        // The file system could not answer — do not claim the book is broken.
        log(`[LP Mobile] 📚 could not stat "${book.fileName}": ${(err as Error)?.message ?? err}`);
        flagged.push(book);
      }
    }
    setBooks(flagged);
  }, []);

  /** Badge a book whose stored file/record cannot be read. */
  const markUnavailable = useCallback((id: string, kind: 'unreadable' | 'error') => {
    setBooks((prev) => prev.map((b) => (
      b.id === id && b.unavailable !== kind ? { ...b, unavailable: kind } : b
    )));
  }, []);

  /** Clear a book's badge (a successful open, a re-import, or a removal). */
  const clearUnavailable = useCallback((id: string) => {
    setBooks((prev) => {
      const idx = prev.findIndex((b) => b.id === id);
      if (idx === -1 || !prev[idx]!.unavailable) return prev;
      const next = [...prev];
      const { unavailable: _dropped, ...rest } = next[idx]!;
      next[idx] = rest;
      return next;
    });
  }, []);

  /** Reload the bookshelf list + migrate the pre-bookshelf single-book state. */
  const refreshBooks = useCallback(async () => {
    if (!migratedRef.current) {
      migratedRef.current = true;
      try {
        const legacy = await readLegacyState();
        if (legacy) {
          log(`[LP Mobile] 📖 migrating legacy EPUB state: ${legacy.fileName}`);
          await ensureLibraryDir();
          const id = sanitizeEpubId(legacy.fileName);
          const dest = libraryFileUri(id);
          const destInfo = await FileSystem.getInfoAsync(dest);
          if (!destInfo.exists) {
            await FileSystem.copyAsync({ from: legacy.fileUri, to: dest });
          }
          const sizeInfo = await FileSystem.getInfoAsync(dest);
          const m = await openEpubBook(dest, legacy.fileName);
          // Resolve the legacy chapter + text anchor to a whole-book location.
          let lastLocation: BookLocation | null = null;
          if (legacy.chapterHref) {
            lastLocation = await m.resolveHref(legacy.chapterHref);
            if (lastLocation && legacy.lastAnchor) {
              const anchor = legacy.lastAnchor;
              const found = m.blocks.findIndex(
                (b, i) => i >= lastLocation!.blockIndex && b.kind === 'text' && b.text.includes(anchor),
              );
              if (found !== -1) lastLocation = { blockIndex: found, offset: 0 };
            }
          }
          const meta: EpubMeta = {
            id,
            fileName: legacy.fileName,
            fileSize: sizeInfo.exists ? (sizeInfo as { size: number }).size : 0,
            // Legacy single-book state has no L2 context — leave untagged
            // (visible everywhere) until the user re-imports it.
            language: null,
            coverUrl: null,
            title: m.title,
            author: m.author,
            bookTitle: m.title || null,
            publicationYear: m.publicationYear,
            lastLocation,
            totalChars: m.totalChars,
            readChars: lastLocation ? m.prefixChars[lastLocation.blockIndex] ?? 0 : 0,
            lastReadAt: Date.now(),
            addedAt: Date.now(),
          };
          await m.close();
          await saveEpub(meta);
          // Remove the old single-book copy now that the library owns a handle.
          try { await FileSystem.deleteAsync(legacy.fileUri); } catch { /* already gone */ }
          await clearLegacyState();
        }
      } catch (e: any) {
        log(`[LP Mobile] EPUB legacy migration failed: ${e?.message ?? e}`);
        await clearLegacyState();
      }
    }
    await loadBooks();
    setReady(true);
    // Give pre-SHA-256 shelf books the cross-device key (SPEC-130 § Migration).
    // Runs in the background: hashing a library must never delay the shelf, and
    // it is a no-op once every book has one.
    if (!bookIdMigrationStarted) {
      bookIdMigrationStarted = true;
      void migrateEpubBookIds().then((count) => {
        if (count > 0) void loadBooks();
      });
    }
  }, [loadBooks]);

  useEffect(() => {
    void refreshBooks();
  }, [refreshBooks]);

  // Apply pulled `epub_book` rows to the shelf (SPEC-065 § Pull/merge): the sync
  // engine mirrors the winning row into the library metadata, so re-read it
  // whenever one lands. Signed out, no rows ever arrive and nothing changes.
  useEffect(() => {
    return subscribeEntity(EPUB_SYNC_ENTITY, () => {
      void loadBooks();
    });
  }, [loadBooks]);

  const [imports] = useState(() => createBookImports(setImporting));
  const [failedUploads, setFailedUploads] = useState<Set<string>>(new Set());
  // AsyncStorage uses a read-modify-write list. Serialize import saves and
  // rollbacks so a failed transfer cannot undo the next book's save.
  const libraryWrite = useRef(Promise.resolve());
  const writeImport = useCallback((task: () => Promise<void>) => {
    const run = libraryWrite.current.then(task);
    libraryWrite.current = run.catch(() => {});
    return run;
  }, []);

  const enqueueUpload = useCallback((card: ReturnType<typeof imports.begin>[number], book: EpubMeta, retry = false) => {
    const upload = uploadBookRef.current;
    const publishProgress = () => {
      if (book.format !== 'pdf' || book.pdfPage) void enqueueEpubBookUpsert(book);
    };
    if (!upload) { publishProgress(); card.finish(); return; }
    const { id, fileName, bookId, title, language } = book;
    const l2 = language ?? l2Ref.current;
    card.update({ localId: id, fileName, sha256: bookId, title, coverUrl: book.coverUrl });
    void card.upload(async onProgress => {
      const result = await upload({
        sha256: bookId ?? null, fileUri: libraryFileUri(id), fileName, l2,
        mime: book.format === 'pdf' ? 'application/pdf' : undefined,
        title: fileName.replace(/\.[^.]+$/, ''), bookTitle: book.bookTitle || undefined,
        author: book.author || undefined, publicationYear: book.publicationYear ?? undefined, pdfPageCount: book.pdfPageCount ?? undefined, onProgress,
      });
      if (!result.ok) throw new Error(result.error);
      if (!retry) publishProgress();
      setFailedUploads(prev => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }, async error => {
      log('[LP Mobile] Book upload failed', String(error));
      if (retry) {
        setFailedUploads(prev => new Set(prev).add(id));
        return;
      }
      await writeImport(() => deleteEpub(book))
        .catch(err => log('[LP Mobile] Book rollback failed', String(err)));
      setBooks(prev => prev.filter(entry => entry.id !== id));
      Alert.alert(t('msg.book_upload_failed'), fileName);
    });
  }, [t, writeImport]);

  const retryUpload = useCallback((id: string) => {
    const book = books.find(entry => entry.id === id);
    if (!book || importing.some(item => item.localId === id)) return;
    enqueueUpload(imports.begin([book.fileName])[0]!, book, true);
  }, [books, importing, imports, enqueueUpload]);

  const pickFile = useCallback(async (importLanguage?: string) => {
    let result: DocumentPicker.DocumentPickerResult;
    try {
      result = await DocumentPicker.getDocumentAsync({
        // Some EPUBs (especially older ones like 鲁迅's 呐喊) are reported with
        // nonstandard MIME types; accept any file so they can be selected.
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: true,
      });
    } catch (e) {
      // Presenting the picker itself failed (no rejection may escape to the
      // screen's onPress): report it like any other import failure.
      // non-info-level: caught exception from a native module — stack needed.
      logerr(`[LP Mobile] 📚 document picker failed: ${(e as Error)?.message ?? e}`);
      setError('msg.epub_file_unreadable');
      return;
    }
    if (result.canceled || !result.assets?.length) return;
    const assets = result.assets;
    setError(null);
    setErrorFormat(null);

    const oversized: string[] = [];
    let failedCount = 0;
    // Content digests already seen in this batch, so two identical files picked
    // together only import once (same as re-importing a shelf book).
    const importedBookIds = new Set<string>();

    // Skeleton cards for every picked file, in pick order. The display name
    // matches what the import will store (zip files are unwrapped later — the
    // skeleton shows the picked name until then, which is immediate).
    const cards = imports.begin(assets.map(asset => asset.name));
    const reserved = new Set(importing.map(item => item.localId));
    try {
      await ensureLibraryDir();
      for (const [index, asset] of assets.entries()) {
        const card = cards[index]!;
        const assetStart = Date.now();
        log(`[LP Mobile] 📚 import start "${asset.name}" t=${assetStart}`);
        /** Staged copy for this asset, removed if the import fails (the
         *  destination file is only touched once the copy is verified). */
        let stagingPath: string | null = null;
        try {
          const isZipName = /\.(epub\.)?zip$/i.test(asset.name);
          const isAlt = isAltBookFileName(asset.name);
          let displayName = isZipName
            ? `${asset.name.replace(/\.epub\.zip$/i, '').replace(/\.zip$/i, '')}.epub`
            : isAlt ? asset.name.replace(/\.[^.]+$/, '.epub') : asset.name;
          // Reserve a fresh path even for same-named books. Dedupe by
          // content below, without overwriting a pre-existing library copy.
          let id = bookHandleFor(displayName);
          for (let n = 2; reserved.has(id) || books.some(book => book.id === id)
            || (await FileSystem.getInfoAsync(libraryFileUri(id))).exists; n++) {
            id = bookHandleFor(`${n}-${displayName}`);
          }
          const dest = libraryFileUri(id);
          const assetInfo = await FileSystem.getInfoAsync(asset.uri);
          if (!isZipName && assetInfo.exists && !assetInfo.isDirectory && assetInfo.size > EBOOK_SYNC_MAX_BYTES) {
            oversized.push(asset.name);
            card.finish();
            continue;
          }
          // Verify staged bytes before making the new library copy visible.
          const staging = `${dest}.importing`;
          stagingPath = staging;
          await FileSystem.deleteAsync(staging, { idempotent: true }).catch(() => {});
          if (assetInfo.isDirectory) {
            await FileSystem.makeDirectoryAsync(staging, { intermediates: true });
            await copyDirectoryContents(
              asset.uri.endsWith('/') ? asset.uri : `${asset.uri}/`,
              staging.endsWith('/') ? staging : `${staging}/`,
            );
          } else {
            await FileSystem.copyAsync({ from: asset.uri, to: staging });
          }

          if (isAlt) {
            if (assetInfo.isDirectory) throw new Error('Unsupported ebook directory');
            const file = new File(staging);
            const converted = await normalizeBookImport(await file.arrayBuffer(), asset.name);
            if (converted.data.byteLength > EBOOK_SYNC_MAX_BYTES) {
              oversized.push(asset.name);
              card.finish();
              await FileSystem.deleteAsync(staging, { idempotent: true }).catch(() => {});
              continue;
            }
            file.write(new Uint8Array(converted.data));
          } else if (isZipName) {
            const unwrappedName = await unwrapEpubZipFile(staging, asset.name, staging);
            if (!unwrappedName) {
              throw new Error('Not an EPUB zip');
            }
            // Use the unwrapped file's name (e.g. "X.epub", or the inner
            // .epub's own name when the zip wraps a single book file).
            displayName = unwrappedName;
          }

          // Content dedupe (SPEC-065 § Book Identity): skip files whose bytes
          // already match a shelf book, so a renamed copy never creates a
          // duplicate handle. The keys are computed after copy/unwrap so they are
          // over the content that will actually be stored. `sha256` is the
          // cross-device book key; `digest` is the older local-only MD5 id (still
          // stored on pre-migration books, and still the dedupe key there). On a
          // duplicate the just-written file is removed and we move on — no
          // re-parse, no new shelf entry.
          const staged = await FileSystem.getInfoAsync(staging);
          if (staged.exists && staged.size > EBOOK_SYNC_MAX_BYTES) {
            oversized.push(displayName);
            card.finish();
            await FileSystem.deleteAsync(staging, { idempotent: true });
            continue;
          }
          const { digest: contentDigest, sha256: bookId } = await hashBookContent(staging);
          const duplicate = books.some(
            (b) => (contentDigest && (b.contentDigest === contentDigest || b.bookId === contentDigest))
              || (bookId && b.bookId === bookId),
          ) || importedBookIds.has(contentDigest ?? '') || importedBookIds.has(bookId ?? '');
          if (duplicate) {
            log(`[LP Mobile] ⏭️ skipping "${asset.name}" — already in library (sha256=${bookId ?? '(none)'}, md5=${contentDigest ?? '(none)'})`);
            // Drop the staged copy only: `dest` is the previously imported file
            // (the same path when this is the same book), and deleting it left
            // the shelf entry without its file.
            await FileSystem.deleteAsync(staging, { idempotent: true }).catch(() => {});
            card.finish();
            continue;
          }

          // Promote the staged copy over the destination (now that the bytes are
          // verified and the file is known not to be a duplicate).
          await FileSystem.moveAsync({ from: staging, to: dest });
          stagingPath = null;
          if (contentDigest) importedBookIds.add(contentDigest);
          if (bookId) importedBookIds.add(bookId);

          // Diagnostic (import perf): attribute copy+unwrap vs parse. The
          // parse itself logs unzip/images/blocks/cover sub-phases separately.
          log(`[LP Mobile] ⏱️ import "${asset.name}": copy+unwrap ${Date.now() - assetStart}ms (isDir=${!!assetInfo.isDirectory} isZip=${isZipName})`);
          // Web parity (SPEC-049 §7): importing only parses the package
          // (title/author/TOC) + the cover — the heavy spine→blocks
          // conversion is deferred until the book is opened (openEpubBook).
          // This is why web import feels instant.
          // PDFs have no package to inspect: the title is the file name and the
          // cover is page 1 rendered by the native module (SPEC-089/ADR-0061).
          reserved.add(id);
          const isPdf = isPdfFileName(displayName);
          const m = isPdf ? null : await inspectEpubBook(dest, displayName);
          const pdfMeta = isPdf ? await openPdf(dest).catch(() => null) : null;
          if (pdfMeta) await closePdf(dest).catch(() => {});
          const coverUrl = await persistBookCover(id, dest, isPdf, m?.coverUrl);
          const info = await FileSystem.getInfoAsync(dest);
          const fallbackLanguage = importLanguage
            ? importLanguage.trim().split(/[-_]/)[0]?.toLowerCase() || null
            : null;
          const meta: EpubMeta = {
            id,
            // Cross-device key (SPEC-065 § Book Identity): SHA-256 of the bytes.
            // Null when the file could not be hashed, in which case the book
            // stays local-only until it is hashed again.
            bookId: bookId ?? undefined,
            // Local-only MD5 dedupe id (the value `bookId` used to hold).
            contentDigest: contentDigest ?? undefined,
            fileName: displayName,
            fileSize: info.exists ? (info as { size: number }).size : 0,
            // Books are scoped to the L2 they were uploaded under — no OPF
            // language sniffing.
            language: fallbackLanguage,
            coverUrl,
            // 'epub' is the implicit default for legacy entries, so only PDFs
            // write the field (web does the same).
            ...(isPdf ? { format: 'pdf' as const } : {}),
            title: m?.title || pdfMeta?.title || displayName.replace(/\.[^.]+$/, ''),
            bookTitle: m?.title || pdfMeta?.title || null,
            author: m?.author || pdfMeta?.author || '',
            publicationYear: m?.publicationYear,
            pdfPageCount: pdfMeta?.pageCount,
            lastLocation: null,
            // totalChars is only known after the full openEpubBook conversion;
            // it is filled in when the book is opened (openBook). Until then the
            // shelf shows no progress % (totalChars === 0 → pct null).
            totalChars: 0,
            readChars: 0,
            lastReadAt: Date.now(),
            addedAt: Date.now(),
            syncUpdatedAt: isPdf ? 0 : Date.now(),
          };
          // A book another device read already has a cached progress row: adopt
          // it before the first open (SPEC-065 § Import-time reconciliation).
          const reconciled = await reconcileImportedBook(meta);
          card.update({ localId: id, sha256: bookId ?? undefined, title: meta.title, coverUrl });
          await writeImport(async () => {
            await saveEpub(reconciled);
            await loadBooks();
          });
          // The parser's temp files are no longer needed — free them before the
          // upload so a large book is not held twice while it uploads.
          await m?.cleanup();
          enqueueUpload(card, reconciled);
        } catch (e: any) {
          failedCount++;
          // Log the real reason; the user-facing string is a translation key.
          log(`[LP Mobile] 📚 import FAILED "${asset.name}" elapsed=${Date.now() - assetStart}ms err=${e?.message ?? e}`);
          // Never leave a half-copied staging file behind (the destination file,
          // if any, is untouched until the promote step).
          if (stagingPath) {
            await FileSystem.deleteAsync(stagingPath, { idempotent: true }).catch(() => {});
          }
          card.finish();
        }
      }

      // Importing only adds to the bookshelf (web parity) — it never opens the
      // book. The user taps a card (or the mount auto-open) to open it.
      if (oversized.length) {
        Alert.alert(t('msg.sync_shelf_reason_size', { size: EBOOK_SYNC_MAX_BYTES / (1024 * 1024) }), oversized.join('\n'));
      }
      if (failedCount > 0) {
        // `error` holds a translation KEY (the screen renders `t(epub.error)`);
        // the raw failure is logged above per asset.
        setError('msg.epub_file_unreadable');
      }
    } catch (error) {
      cards.forEach(card => card.finish());
      log('[LP Mobile] Library preparation failed', String(error));
      setError('msg.epub_file_unreadable');
    }
  }, [books, importing, imports, enqueueUpload, t, writeImport]);

  /** Open a stored book; returns the location to resume at. */
  const openBook = useCallback(async (id: string, opts?: { skipCover?: boolean; quiet?: boolean; sourceIntent?: SourceIntent; sourceOpenCurrent?: () => boolean }): Promise<BookLocation | null> => {
    const skipCover = opts?.skipCover ?? false;
    const sourceCurrent = () => !opts?.sourceOpenCurrent || opts.sourceOpenCurrent();
    if (!sourceCurrent()) return null;
    /**
     * Report an open failure. Always badges the book; shows the message and the
     * recovery notice unless this open was quiet (the mount auto-open).
     */
    const failOpen = (kind: 'unreadable' | 'error') => {
      if (!sourceCurrent()) return;
      markUnavailable(id, kind);
      if (!opts?.quiet) {
        setOpenFailureId(id);
        // A translation key: the screen renders `t(epub.error)`.
        setError('msg.epub_file_unreadable');
      }
    };
    // Opening a book clears the persisted "reader closed" latch — from here
    // on, leaving and returning resumes normally (until the next explicit
    // close).
    const markReaderOpen = () => { void clearReaderClosed(l2Ref.current).then(() => setReaderClosedState(false)); };
    // Explicit source landing may be cancelled while opening. Its persisted
    // resume latch must not change until a verified book really lands.
    if (!opts?.sourceOpenCurrent) markReaderOpen();
    if (!opts?.sourceIntent && openBookIdRef.current === id && modelRef.current) {
      setCoverTapped(skipCover);
      return initialLocation;
    }
    // In-flight guard (a ref, not state): a concurrent openBook for another id
    // (e.g. the mount-time auto-open racing a manual tap) would run two
    // openEpubBook passes and the losing one's error path kicks the reader
    // back to the bookshelf. Reject the second while one is loading.
    if (openLoadingRef.current) {
      log('[epub] openBook rejected — another open in flight', { id, openBookIdRef: openBookIdRef.current });
      return null;
    }
    openLoadingRef.current = true;
    setLoading(true);
    /** Format for an open-failure message ("Could not open this PDF file."). */
    let openErrorFormat: 'PDF' | 'EPUB' | null = null;
    setError(null);
      setErrorFormat(null);
    log('[epub] openBook start', { id });
    try {
      let meta = books.find((b) => b.id === id) ?? null;
      if (!meta) {
        try {
          meta = (await listEpubs()).find((b) => b.id === id) ?? null;
        } catch (err) {
          // The library metadata itself could not be read — there is nothing to
          // open, and the shelf must say so rather than look empty.
          // non-info-level: caught storage exception — stack trace needed.
          logerr(`[LP Mobile] 📚 could not read the book library while opening ${id}: ${(err as Error)?.message ?? err}`);
          failOpen('error');
          return null;
        }
      }
      if (!meta) {
        // Metadata for a book that is no longer in the library (e.g. removed on
        // another screen): report it instead of silently doing nothing.
        failOpen('unreadable');
        return null;
      }
      openErrorFormat = isPdfFileName(meta.fileName) ? 'PDF' : 'EPUB';
      const fileUri = libraryFileUri(id);
      const info = await FileSystem.getInfoAsync(fileUri);
      if (!sourceCurrent()) return null;
      if (!info.exists) {
        // The sandbox file is gone (user deleted it, or the OS reclaimed it):
        // report + badge it, and offer the recovery (remove, then re-import).
        // The interactive case is a real error the user just hit; a quiet
        // (auto-open) attempt only needs the detail, next to the card badge.
        const detail = `[LP Mobile] 📚 book file missing for "${meta.fileName}": ${fileUri}`;
        if (opts?.quiet) log(detail);
        else logerr(detail); // non-info-level: real error with no stack of its own
        failOpen('unreadable');
        return null;
      }
      // ── PDF (SPEC-089 / ADR-0061) ──
      // No EPUB parse and no whole-book block stream: open the native document
      // once, remember its page count + outline, and let PdfReaderPanel convert
      // pages on demand through /vision.
      //
      // The bytes decide, not the name: a PDF uploaded to the account shelf
      // under the ebook mime comes back as `<sha>.epub`, and an extension-only
      // check sent it through JSZip ("Can't find end of central directory").
      const looksLikePdf =
        meta.format === 'pdf'
        || isPdfFileName(meta.fileName)
        || (meta.format !== 'epub' && await isPdfFile(fileUri));
      if (looksLikePdf) {
        try {
          const info = await openPdf(fileUri);
          if (!sourceCurrent()) { if (pdfDocRef.current?.uri !== fileUri) await closePdf(fileUri).catch(() => undefined); return null; }
          if (meta.format !== 'pdf') {
            // Repair the record once, so the next open is cheap and the shelf
            // agrees about what this entry is.
            await updateEpubMeta(id, { format: 'pdf' });
            setBooks(prev => prev.map((b) => (b.id === id ? { ...b, format: 'pdf' as const } : b)));
          }
          // Replacing an open book: release its handle first (a PDF session and
          // an EPUB model are mutually exclusive).
          if (!sourceCurrent()) { if (pdfDocRef.current?.uri !== fileUri) await closePdf(fileUri).catch(() => undefined); return null; }
          await modelRef.current?.close().catch(() => undefined);
          if (!sourceCurrent()) { if (pdfDocRef.current?.uri !== fileUri) await closePdf(fileUri).catch(() => undefined); return null; }
          modelRef.current = null;
          if (opts?.sourceOpenCurrent) markReaderOpen();
          openBookIdRef.current = id;
          setModel(null);
          setPdfDoc({
            id,
            bookId: meta.bookId,
            uri: fileUri,
            fileName: meta.fileName,
            pageCount: info.pageCount,
            outline: info.outline,
            title: info.title,
            // Resume where the reader left off (SPEC-089 § Reading position).
            initialPage: initialPdfSourcePage(info.pageCount,meta.pdfPage,opts?.sourceIntent?.destination.pageHint),
          });
          setOpenBookId(id);
          setCoverTapped(true);
          setInitialLocation(null);
          setError(null);
      setErrorFormat(null);
          setErrorFormat(null);
          setOpenFailureId(null);
          clearUnavailable(id);
          const openedAt = Date.now();
          const bibliography = bibliographicPatch(meta, info);
          const patch = { ...bibliography, ...(!meta.pdfPageCount ? { pdfPageCount: info.pageCount } : {}) };
          await updateEpubMeta(id, { ...patch, lastReadAt: openedAt });
          setBooks(prev => prev.map((b) => (b.id === id ? { ...b, ...patch, lastReadAt: openedAt } : b)));
          void backfillShelfBibliography(meta, bibliography);
          if (l2Ref.current) {
            void setLastOpenBook(l2Ref.current, id).then(() => setLastOpenBookState(id));
          }
          log(`[pdf] opened "${meta.fileName}" pages=${info.pageCount} outline=${info.outline.length}`);
          return null;
        } catch (err) {
          if (!sourceCurrent()) return null;
          // Locked, damaged, or missing module: badge it and say which format
          // could not be opened (not "this EPUB file").
          log(`[pdf] open failed for "${meta.fileName}": ${(err as Error)?.message ?? err}`);
          setErrorFormat('PDF');
          setError('msg.file_open_failed');
          setOpenFailureId(id);
          markUnavailable(id, 'unreadable');
          return null;
        }
      }

      const archive = await loadEpubArchive(fileUri);
      const fixedLayout = await parseFixedLayoutArchive(archive);
      if (!sourceCurrent()) return null;
      if (fixedLayout) {
        let legacySpine = meta.syncLocation?.spineIndex;
        if (!meta.pdfPage && legacySpine == null && meta.lastLocation) {
          // A device-only legacy block position needs the old model's actual
          // spine mapping rather than guessing from the block number.
          const legacy = await openEpubBook(fileUri, meta.fileName, {archive, coverUri: await coverUriIfExists(meta.coverUrl)}).catch(() => null);
          if (legacy) {
            legacySpine = legacy.blockSpine[meta.lastLocation.blockIndex];
            await legacy.close().catch(() => undefined);
          }
        }
        if (!sourceCurrent()) return null;
        await modelRef.current?.close().catch(() => undefined);
        if (!sourceCurrent()) return null;
        modelRef.current = null;
        if (opts?.sourceOpenCurrent) markReaderOpen();
        openBookIdRef.current = id;
        setModel(null);
        const session: PdfBookSession = {
          id, bookId: meta.bookId, uri: fileUri, fileName: meta.fileName, fixedLayout,
          title: meta.bookTitle ?? meta.title, pageCount: fixedLayout.pages.length, outline: [],
          initialPage: opts?.sourceIntent ? Math.min(fixedLayout.pages.length,Math.max(1,opts.sourceIntent.destination.pageHint ?? 1)) : fixedLayoutResume(fixedLayout.pages, meta.pdfPage, legacySpine),
        };
        pdfDocRef.current = session;
        setPdfDoc(session); setOpenBookId(id); setCoverTapped(true); setInitialLocation(null);
        setError(null); setErrorFormat(null); setOpenFailureId(null); clearUnavailable(id);
        const openedAt = Date.now();
        await updateEpubMeta(id, { lastReadAt: openedAt });
        setBooks(prev => prev.map(b => b.id === id ? {...b,lastReadAt:openedAt} : b));
        if (l2Ref.current) void setLastOpenBook(l2Ref.current, id).then(() => setLastOpenBookState(id));
        return null;
      }
      const m = await openEpubBook(fileUri, meta.fileName, { archive, coverUri: await coverUriIfExists(meta.coverUrl) });
      if (!sourceCurrent()) { await m.close().catch(() => undefined); return null; }
      // Resume from the portable (cross-device) position when it resolves; it is
      // the only position a pull from another device updates. Falls back to the
      // native location, then the first TOC marker.
      const sourceIntent=opts?.sourceIntent;
      const sourceLocation=sourceIntent?.context.source?.location;
      const candidate=sourceLocation?.kind==='epub' ? m.resolvePortableLocation(sourceLocation.portable) : null;
      const located=sourceIntent ? findSavedQuote(m.blocks,sourceIntent.context.text,candidate?.blockIndex) : null;
      const { location: resume, fromSync } = sourceIntent
        ? {location:located ? {blockIndex:located.blockIndex,offset:located.start} : {blockIndex:0,offset:0},fromSync:false}
        : resolveResumeLocation(meta, m);
      if (!sourceCurrent()) { await m.close().catch(() => undefined); return null; }
      if (opts?.sourceOpenCurrent) markReaderOpen();
      setCurrentModel(m, id, skipCover, resume);
      clearUnavailable(id);
      // Remember WHICH book is open, now that it really opened: the mount-time
      // auto-open only runs while this is set, and `close()` clears it
      // (SPEC-065 § Resume behaviour). A failed open never records it, so a
      // broken book does not retry on every launch.
      if (l2Ref.current) {
        void setLastOpenBook(l2Ref.current, id).then(() => setLastOpenBookState(id));
      }
      // totalChars is only known here (full openEpubBook conversion); the lazy
      // import set it to 0, so persist it now so the shelf's progress bar works.
      const openedAt = Date.now();
      const bibliography = bibliographicPatch(meta, m);
      const patch: Partial<EpubMeta> = { ...bibliography, lastReadAt: openedAt, totalChars: m.totalChars };
      void backfillShelfBibliography(meta, bibliography);
      if (fromSync && resume) {
        // The portable position won: bring the native location and the character
        // progress in line with it, so the shelf percentage and the next save are
        // consistent before the first page turn.
        patch.lastLocation = resume;
        patch.readChars = Math.min(
          m.totalChars,
          (m.prefixChars[resume.blockIndex] ?? 0) + resume.offset,
        );
        log(`[LP Mobile] 📖 resumed "${meta.fileName}" from the synced location: block ${resume.blockIndex} (readChars=${patch.readChars}/${m.totalChars})`);
      }
      await updateEpubMeta(id, patch);
      setBooks(prev => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
      log('[epub] openBook finish', { id, openBookIdRef: openBookIdRef.current, skipCover });
      return resume;
    } catch (e: any) {
      if (!sourceCurrent()) return null;
      log('[epub] openBook error', { id, message: e?.message ?? String(e) });
      // Keys only: the screen renders `t(epub.error)`.
      if (opts?.quiet) {
        markUnavailable(id, 'error');
      } else {
        if (isOfflineModeError(e)) {
          setError('error.offline_mode_blocked');
          setErrorFormat(null);
        } else {
          // "Could not open this {format} file." — the message must name the
          // format the user actually picked (SPEC-089 fix; "EPUB" was hardcoded).
          setError('msg.file_open_failed');
          setErrorFormat(openErrorFormat);
        }
        setOpenFailureId(id);
      }
      return null;
    } finally {
      openLoadingRef.current = false;
      setLoading(false);
    }
  }, [books, initialLocation, setCurrentModel, markUnavailable, clearUnavailable]);

  const close = useCallback(async () => {
    const closingId = openBookIdRef.current;
    log('[epub] close() — reset open book', { openBookIdRef: closingId });
    // Latch the reader closed for this L2 — persisted, so the bookshelf stays
    // put across tab navigation AND app relaunch (no auto-open on return)
    // until the user opens a book again (user request).
    void setReaderClosed(l2Ref.current).then(() => setReaderClosedState(true));
    // Forget which book was open: an explicit close means the next launch shows
    // the bookshelf, not the book (SPEC-065 § Resume behaviour).
    if (l2Ref.current) {
      void clearLastOpenBook(l2Ref.current).then(() => setLastOpenBookState(null));
    }
    // Queue the final progress row for the closed book. The screen flushes its
    // debounced location before calling close(), so this row is up to date; the
    // outbox coalesces it with any pending one.
    if (closingId) {
      try {
        const meta = await getEpub(closingId);
        if (meta) await enqueueEpubBookUpsert(meta);
      } catch (err) {
        log(`[LP Mobile] 📚 could not queue the closing position: ${(err as Error)?.message ?? err}`);
      }
    }
    await modelRef.current?.close().catch(() => {});
    modelRef.current = null;
    // Release the native PDF document (frees the parsed file + page cache).
    const closingPdf = pdfDocRef.current;
    if (closingPdf && !closingPdf.fixedLayout) void closePdf(closingPdf.uri).catch(() => undefined);
    pdfDocRef.current = null;
    setPdfDoc(null);
    openBookIdRef.current = null;
    setModel(null);
    setOpenBookId(null);
    setCoverTapped(false);
    setInitialLocation(null);
    setError(null);
      setErrorFormat(null);
    setOpenFailureId(null);
  }, []);

  const dismissCover = useCallback(() => setCoverTapped(true), []);

  /** Dismiss the open-failure notice (the book stays on the shelf, badged). */
  const clearOpenFailure = useCallback(() => {
    setOpenFailureId(null);
  }, []);

  /** Persist the current reading location + progress (chars before block). */
  const saveLocation = useCallback(async (loc: BookLocation) => {
    const m = modelRef.current;
    const id = openBookIdRef.current;
    if (!m || !id) return;
    const readChars = Math.min(
      m.totalChars,
      (m.prefixChars[loc.blockIndex] ?? 0) + loc.offset,
    );
    const savedAt = Date.now();
    // The portable position is the cross-device payload (SPEC-065): computed from
    // the open model's spine↔block mapping, so another parser can resolve it.
    const syncLocation = m.toPortableLocation(loc);
    try {
      await updateEpubMeta(id, {
        lastLocation: loc,
        readChars,
        lastReadAt: savedAt,
        syncLocation,
        syncUpdatedAt: savedAt,
      });
    } catch (err) {
      // Called fire-and-forget on every page turn: a failed progress write must
      // not become an unhandled rejection (the reader keeps working).
      logerr(`[LP Mobile] 📚 could not save the reading position: ${(err as Error)?.message ?? err}`); // non-info-level: caught storage exception — stack needed
      return;
    }
    setBooks(prev => prev.map((b) =>
      b.id === id
        ? { ...b, lastLocation: loc, readChars, lastReadAt: savedAt, syncLocation, syncUpdatedAt: savedAt }
        : b,
    ));
    // Queue the whole row for the other devices. Coalesced in the outbox (one
    // row per book), so a page turn is cheap and offline is invisible.
    try {
      const meta = await getEpub(id);
      if (meta) await enqueueEpubBookUpsert(meta);
    } catch (err) {
      log(`[LP Mobile] 📚 could not queue the reading progress: ${(err as Error)?.message ?? err}`);
    }
  }, []);

  /**
   * Remember the PDF page being read (SPEC-089 § Reading position).
   *
   * A PDF has no block location, so `pdfPage` is its resume point. Called on
   * every page change from the panel; opening a page is deliberate (thumbnail /
   * TOC), not a scroll, so no debounce is needed.
   */
  const savePdfPage = useCallback(async (page: number) => {
    const id = openBookIdRef.current;
    if (!id || !Number.isInteger(page) || page < 1) return;
    const at = Date.now();
    try {
      await updateEpubMeta(id, { pdfPage: page, lastReadAt: at, syncUpdatedAt: at });
      setBooks(prev => prev.map((b) => (b.id === id ? { ...b, pdfPage: page, lastReadAt: at, syncUpdatedAt: at } : b)));
    } catch (err) {
      log(`[pdf] could not save the page: ${(err as Error)?.message ?? err}`);
      return;
    }
    // Queue the row so the page follows the book to another device (SPEC-065).
    try {
      const meta = await getEpub(id);
      if (meta) await enqueueEpubBookUpsert(meta);
    } catch (err) {
      log(`[pdf] could not queue the page: ${(err as Error)?.message ?? err}`);
    }
  }, []);

  const resolveHref = useCallback(async (href: string, fromHref?: string) => {
    return modelRef.current?.resolveHref(href, fromHref) ?? null;
  }, []);

  const removeBooks = useCallback(async (ids: string[], options?: { localOnly?: boolean }) => {
    if (ids.length === 0) return;
    for (const id of ids) {
      const meta = books.find((b) => b.id === id);
      try {
        if (meta) await deleteEpub(meta);
      } catch (err) {
        // Log, but still drop the card locally: leaving a card the user asked to
        // remove is worse than a stale record the next load prunes.
        logerr(`[LP Mobile] 📚 could not delete "${meta?.fileName ?? id}": ${(err as Error)?.message ?? err}`); // non-info-level: caught storage exception — stack needed
      }
      // Tombstone the server row so the book does not come back on another
      // device (SPEC-065 § Write path § removeBook).
      if (meta && !options?.localOnly) void enqueueEpubBookDelete(meta);
      if (openBookIdRef.current === id) await close();
      clearUnavailable(id);
    }
    // Drop the failure state with the books: keeping `error` set made the shelf's
    // banner keep showing a removed book's message.
    setOpenFailureId(null);
    setError(null);
      setErrorFormat(null);
    await loadBooks();
  }, [books, close, loadBooks, clearUnavailable]);

  const removeBook = useCallback(async (id: string, options?: { localOnly?: boolean }) => {
    await removeBooks([id], options);
  }, [removeBooks]);

  return {
    books,
    openBookId,
    pdfDoc,
    loading,
    error,
    errorFormat,
    /** Persisted explicit-close latch for this L2 (blocks auto-open). */
    readerClosed,
    /** Book left open in this L2 (the auto-open gate), or null. */
    lastOpenBookId,
    /** Whether that record has been read yet (the auto-open waits for it). */
    lastOpenBookLoaded,
    importing,
    failedUploads,
    retryUpload,
    toc: model?.toc ?? [],
    markers: model?.markers ?? [],
    blocks: model?.blocks ?? null,
    chapterLabels: model?.chapterLabels ?? [],
    totalChars: model?.totalChars ?? 0,
    fileName: pdfDoc?.fileName ?? model?.fileName ?? null,
    epubTitle: pdfDoc?.title ?? model?.title ?? '',
    epubAuthor: model?.author ?? '',
    coverUrl: model?.coverUrl ?? null,
    coverTapped,
    initialLocation,
    spineHrefs: model?.spineHrefs ?? [],
    ready,
    refreshBooks,
    pickFile,
    openBook,
    close,
    dismissCover,
    saveLocation,
    savePdfPage,
    resolveHref,
    toPortableLocation: loc => modelRef.current?.toPortableLocation(loc),
    resolvePortableLocation: location => modelRef.current?.resolvePortableLocation(location) ?? null,
    removeBook,
    removeBooks,
    openFailureId,
    clearOpenFailure,
  };
}
