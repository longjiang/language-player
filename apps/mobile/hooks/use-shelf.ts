import { shelfEbookKind } from '@/lib/shelf-book-source';
import { sha256FileHex } from '@/lib/book-hash';
/**
 * The reader shelf for the mobile reader (SPEC-130).
 *
 * Ported from `apps/web/src/hooks/use-shelf.ts`. Owns the account's shelf list
 * and the per-device availability map, and keeps the two consistent: an item is
 * "available offline" only while this device holds its bytes and the book is
 * still on the shelf.
 *
 * The shelf is additive to the local library. A book can be:
 *   local only (imported here, upload failed or over the limit),
 *   available offline (server + local copy — the green check),
 *   online only (server, no local copy — listed, downloaded on tap).
 *
 * Platform difference from web, and the one place this module cannot be a
 * literal port: a mobile book's local id is derived from its file name
 * (`sanitizeEpubId`), while the shelf key is the SHA-256 of its bytes, which
 * the book carries as `bookId`. Web's local id *is* the SHA-256, so it can look
 * a shelf item up by id. Here every lookup that web does by id is done by
 * `bookId`, and the calls that produce a local copy **return that local id** so
 * the caller can open the book it just downloaded.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as FileSystem from 'expo-file-system/legacy';
import type { ShelfItem } from '@langplayer/shared';
import { useAuth } from '@/contexts/AuthContext';
import { log, logerr } from '@/lib/logger';
import {
  ensureLibraryDir,
  libraryFileUri,
  listEpubs,
  saveEpub,
  type EpubMeta,
} from '@/lib/epub-store';
import { reconcileImportedBook } from '@/lib/epub-sync';
import {
  loadAvailability,
  setAvailableOffline,
  type AvailabilityMap,
} from '@/lib/shelf-availability';
import {
  downloadShelfFile,
  initShelfUpload,
  listShelf,
  removeShelfItem,
  sha256Bytes,
  readFileBytes,
  uploadShelfFile,
  updateShelfMetadata,
  ShelfError,
} from '@/lib/shelf-sync';
import { dataUrlMime, dataUrlToBytes } from '@/lib/shelf-plan';
import { persistBookCover } from '@/lib/book-cover';
import { pruneBookCovers, revokeBookCover } from '@/lib/book-cover-cache';
import { pruneGalleryPreviews, revokeGalleryPreview } from '@/lib/image-gallery-preview-cache';
import { inspectEpubBook } from '@/lib/epub-book';
import { isPdfFile } from '@/lib/pdf-reader';

/** The mime the ebook shelf stores/expects for each local book. */
export const EBOOK_MIME = 'application/epub+zip';

export interface SyncResult {
  ok: boolean;
  /** A translation KEY (`msg.sync_failed`) or a server error code. */
  error?: string;
  /** Untranslated reason the upload failed — the HTTP status and the server's
   *  code, plus the stage it died at, or the caught error. Rendered under
   *  `msg.sync_failed` and logged on the error channel: a Release build has no
   *  console, so a screenshot of the notice is the only evidence a report can
   *  carry (SPEC-090 § Logging). */
  detail?: string;
  /** The shelf key, when it could be computed. */
  sha256?: string;
}

export interface UseShelfResult {
  /** Items on the account's shelf, as the server reports them. */
  items: ShelfItem[];
  /** Items this device does not hold, for the shelf's remote cards. */
  remote: ShelfItem[];
  limit: number;
  isPro: boolean;
  loading: boolean;
  accountLoaded: boolean;
  /** Set when an import was refused because the language is at its limit. */
  limitHit: { kind: string; limit: number } | null;
  clearLimitHit: () => void;
  /** sha256 → 0–1 while a download is in flight. */
  downloadProgress: Record<string, number>;
  downloadingSha: string | null;
  /** Re-read the shelf (after an import, a delete, or a plan change). */
  refresh: () => Promise<void>;
  /** True when this device holds the bytes for a sha256. */
  isOffline: (sha256: string) => boolean;
  /** True when the sha256 is on the account's shelf (so it has a server copy). */
  isOnShelf: (sha256: string) => boolean;
  /**
   * Upload one imported book. Called from the import path, inside the import
   * progress bar. Never throws: a failure leaves the book local-only, because a
   * failed sync must not lose the book.
   */
  syncImportedBook: (input: {
    sha256?: string | null;
    fileUri: string;
    fileName: string;
    l2: string;
    mime?: string;
    title?: string;
    bookTitle?: string;
    author?: string;
    publicationYear?: number;
    pdfPageCount?: number;
    onProgress?: (fraction: number) => void;
  }) => Promise<SyncResult>;
  /**
   * Upload one image after its OCR. The bytes are the downscaled copy the
   * reader displays (SPEC-130 / ADR-0058 decision 8), and the OCR text rides
   * the shelf row so another device does not pay for `/vision` again.
   */
  syncImage: (input: {
    payloadDataUrl: string;
    l2: string;
    title?: string;
    ocrMarkdown: string;
    /**
     * The shelf key this image already has (downloaded from the shelf, or
     * uploaded earlier). Only the row's metadata is refreshed: re-encoding the
     * picture gives different bytes, hence a different sha256, hence a second
     * shelf row for the same image (SPEC-090 § Online-only images).
     */
    knownSha256?: string;
    onProgress?: (fraction: number) => void;
  }) => Promise<SyncResult>;
  /**
   * Download an online-only item onto this device (does not open it).
   * Resolves with the LOCAL book id (or null on failure) — the caller opens it
   * by that id, because a mobile local id is not the sha256.
   */
  makeAvailableOffline: (item: ShelfItem) => Promise<string | null>;
  /** Drop this device's copy (the server copy and other devices are untouched). */
  makeOnlineOnly: (sha256: string) => void;
  /** Remove from every device (server + bytes). */
  removeItem: (item: ShelfItem) => Promise<void>;
}

/** A stable local handle for a book downloaded from the shelf. The sha256 is
 *  hex, so it is a safe file name on every platform, and a re-download of the
 *  same item reuses it instead of leaving a second copy behind. */
/**
 * Store extension for a downloaded ebook, from the row's MIME.
 *
 * Both helpers used to hardcode `.epub` (they predate mobile PDF support,
 * SPEC-130 shipped while PDFs were web-only), so a PDF uploaded from web landed
 * on the phone as `<sha>.epub` with a `.epub` display name and no way to tell
 * what it was. The bytes are still the authority — the caller sniffs them and
 * records `format` — but the name should not lie.
 */
function ebookExtForShelfItem(item: ShelfItem): 'pdf' | 'epub' {
  return shelfEbookKind(item.mime,item.fileName);
}

function localIdForShelfItem(item: ShelfItem): string {
  return `${item.sha256}.${ebookExtForShelfItem(item)}`;
}

/** The name a downloaded book shows on the shelf. */
function fileNameForShelfItem(item: ShelfItem): string {
  if (item.fileName) return item.fileName;
  const ext = ebookExtForShelfItem(item);
  const title = item.title.trim();
  return title ? (/\.(epub|pdf)$/i.test(title)?title:`${title}.${ext}`) : `${item.sha256.slice(0, 8)}.${ext}`;
}

export function useShelf(booksOnly = false): UseShelfResult {
  const [accountLoaded, setAccountLoaded] = useState(false);
  const revision = useRef(0);
  const identityRef = useRef<string | null | undefined>(undefined);
  const [items, setItems] = useState<ShelfItem[]>([]);
  const [limit, setLimit] = useState(0);
  const [isPro, setIsPro] = useState(false);
  const [loading, setLoading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});
  const [downloadingSha, setDownloadingSha] = useState<string | null>(null);
  const [limitHit, setLimitHit] = useState<{ kind: string; limit: number } | null>(null);
  /** This device's availability map, mirrored into state so the shelf
   *  re-renders when it changes (the store keeps the synchronous cache). */
  const [availability, setAvailability] = useState<AvailabilityMap>({});
  const inFlight = useRef<Set<string>>(new Set());

  // Load the device map once. Until it lands, everything reads as online only,
  // which is the worst case (an extra cloud card) and never hides a local book.
  useEffect(() => {
    let cancelled = false;
    void loadAvailability().then((map) => {
      if (!cancelled) setAvailability(map);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const refresh = useCallback(async () => {
    const owner = identityRef.current;
    if (!owner) return;
    const request = ++revision.current;
    setLoading(true);
    try {
      const list = await listShelf(booksOnly ? 'ebook' : undefined);
      if (request !== revision.current || identityRef.current !== owner) return;
      setAccountLoaded(true);
      const bookRows = list.items.filter(row => row.kind === 'ebook');
      // Only the complete dedicated ebook inventory may prune. Old server omits coverFileId.
      if (booksOnly && bookRows.every(row => row.coverFileId !== undefined)) {
        void pruneBookCovers(owner, bookRows.flatMap(row => row.coverFileId ? [row.coverFileId] : []));
      }
      if (!booksOnly) void pruneGalleryPreviews(owner,list.items.filter(row=>row.kind==='image').map(row=>row.sha256));
      if (booksOnly) {
        const supported = list.items.filter(row => row.coverFileId !== undefined).length;
        const covers = list.items.filter(row => row.coverFileId).length;
        log(`[LP Mobile] Shelf: ebook previews supported=${supported} covers=${covers}`);
      }
      setItems(list.items);
      setLimit(list.limit);
      setIsPro(list.isPro);
    } catch (err) {
      // Signed out, offline, or the house said no: the local library still works.
      log(`[LP Mobile] Shelf: list failed (local library unaffected) ${String(err)}`);
    } finally {
      if (request === revision.current) setLoading(false);
    }
  }, [booksOnly]);

  /**
   * Read the shelf once the session has resolved, and again whenever the
   * signed-in identity changes. A mount-time effect raced sign-in and left the
   * account's images missing for the whole session on web (SPEC-090 § Shelf
   * list); mobile keeps the same shape so the two cannot drift.
   */
  const { user } = useAuth();
  useEffect(() => {
    const identity = user?.id ?? null;
    if (identityRef.current === identity) return;
    identityRef.current = identity;
    revision.current++;
    setAccountLoaded(false);
    setItems([]);
    setLoading(false);
    log('[LP Mobile] Shelf: listing after account change', Boolean(identity));
    if (!identity) {
      // Nothing to read: a signed-out request would only earn a 401.
      setLimit(0);
      setIsPro(false);
      return;
    }
    void refresh();
  }, [user?.id, refresh]);

  const isOffline = useCallback((sha256: string) => availability[sha256] === true, [availability]);

  const isOnShelf = useCallback(
    (sha256: string) => Boolean(sha256) && items.some((entry) => entry.sha256 === sha256),
    [items],
  );

  const remote = useMemo(
    () => items.filter((item) => availability[item.sha256] !== true),
    [items, availability],
  );

  /** Mark one sha256 available offline, updating storage and the render state. */
  const markAvailable = useCallback((sha256: string, available: boolean) => {
    void setAvailableOffline(sha256, available);
    setAvailability((prev) => {
      if (available) return prev[sha256] ? prev : { ...prev, [sha256]: true };
      if (!prev[sha256]) return prev;
      const next = { ...prev };
      delete next[sha256];
      return next;
    });
  }, []);

  const syncImportedBook = useCallback(
    async (input: {
      sha256?: string | null;
      fileUri: string;
      fileName: string;
      l2: string;
      mime?: string;
      title?: string;
      bookTitle?: string;
      author?: string;
      publicationYear?: number;
      pdfPageCount?: number;
      onProgress?: (fraction: number) => void;
    }): Promise<SyncResult> => {
      const { fileUri, fileName, l2: bookL2, mime = EBOOK_MIME, title, onProgress } = input;
      let serverLimit: number | undefined;
      let sha256: string | null = input.sha256 ?? null;
      try {
        onProgress?.(0);
        // The book's SHA-256 is its shelf key. The import path already computed
        // it (it is `meta.bookId`), so it is passed in; it is only hashed here
        // when a caller does not have it (a book stored before the SHA-256
        // migration, or one whose hash failed during import).
        const bytes = await readFileBytes(fileUri);
        if (!sha256) sha256 = await sha256Bytes(bytes);
        const init = await initShelfUpload({
          kind: 'ebook',
          sha256,
          l2: bookL2,
          byteSize: bytes.byteLength,
          title: title ?? fileName.replace(/\.[^.]+$/, ''),
        });
        serverLimit = init.limit;
        if (init.duplicate) {
          if (init.item?.pdfPageCount === null && input.pdfPageCount) {
            await updateShelfMetadata(sha256, "ebook", { pdfPageCount: input.pdfPageCount }).catch(() => undefined);
          }
          // The same book is already on the shelf: nothing to upload, and the
          // local copy makes it available offline on this device.
          markAvailable(sha256, true);
          log(`[LP Mobile] Shelf: import reconciled with an existing item sha=${sha256.slice(0, 12)}`);
          await refresh();
          onProgress?.(1);
          return { ok: true, sha256 };
        }
        await uploadShelfFile({
          kind: 'ebook',
          sha256,
          mime,
          bytes,
          l2: bookL2,
          title: fileName.replace(/\.[^.]+$/, ''),
          fileName, bookTitle: input.bookTitle, author: input.author, publicationYear: input.publicationYear, pdfPageCount: input.pdfPageCount,
          onProgress,
        });
        markAvailable(sha256, true);
        await refresh();
        return { ok: true, sha256 };
      } catch (err) {
        const code = err instanceof ShelfError ? err.code : null;
        log(
          `[LP Mobile] Shelf: book upload failed `
          + `sha=${(sha256 ?? '').slice(0, 12)} code=${code ?? '-'} err=${String(err)}`,
        );
        // A lost completion response can hide a successful upload.
        if (sha256 && code !== 'book_limit_reached' && code !== 'file_too_large') {
          const list = await listShelf('ebook').catch(() => null);
          if (list?.items.some(row => row.sha256 === sha256)) {
            markAvailable(sha256, true);
            await refresh();
            return { ok: true, sha256 };
          }
        }
        if (code === 'book_limit_reached') {
          setLimitHit({ kind: 'ebook', limit: serverLimit ?? 0 });
        }
        return { ok: false, error: code ?? 'msg.sync_failed', sha256: sha256 ?? undefined };
      }
    },
    [markAvailable, refresh],
  );

  const syncImage = useCallback(
    async (input: {
      payloadDataUrl: string;
      l2: string;
      title?: string;
      ocrMarkdown: string;
      knownSha256?: string;
      onProgress?: (fraction: number) => void;
    }): Promise<SyncResult> => {
      let sha256: string | null = null;
      let serverLimit: number | undefined;
      /** Where the attempt is, so a failure names the step that died. */
      let stage = 'reading the image';
      try {
        if (input.knownSha256) {
          log(`[LP Mobile] Shelf: image already keyed, refreshing metadata only sha=${input.knownSha256.slice(0, 12)}`);
          stage = 'refreshing the row';
          try {
            await updateShelfMetadata(input.knownSha256, 'image', {
              title: input.title ?? '',
              ocrMarkdown: input.ocrMarkdown,
            });
            await refresh();
            return { ok: true, sha256: input.knownSha256 };
          } catch (err) {
            // 404 means the row is gone (deleted on another device, or an
            // upload that never completed). Refreshing metadata can never
            // succeed, and treating it as a failed sync is what left such an
            // image marked "not synced" for good, with no way back: the bytes
            // have to be uploaded instead (SPEC-090 § Online-only images).
            if (!(err instanceof ShelfError) || err.status !== 404) throw err;
            log(`[LP Mobile] Shelf: image row is gone, uploading the bytes instead sha=${input.knownSha256.slice(0, 12)}`);
          }
        }
        stage = 'keying the image';
        const bytes = dataUrlToBytes(input.payloadDataUrl);
        const mime = dataUrlMime(input.payloadDataUrl) || 'image/jpeg';
        sha256 = await sha256Bytes(bytes);
        log(`[LP Mobile] Shelf: image keyed for upload sha=${sha256.slice(0, 12)} bytes=${bytes.byteLength}`);
        stage = 'asking whether to upload';
        const init = await initShelfUpload({
          kind: 'image',
          sha256,
          l2: input.l2,
          byteSize: bytes.byteLength,
          title: input.title ?? '',
        });
        serverLimit = init.limit;
        if (init.duplicate) {
          // Already on the shelf: keep the OCR text current on the existing row.
          await updateShelfMetadata(sha256, 'image', {
            title: input.title ?? '',
            ocrMarkdown: input.ocrMarkdown,
          }).catch(() => undefined);
          await refresh();
          return { ok: true, sha256 };
        }
        stage = 'uploading the bytes';
        await uploadShelfFile({
          kind: 'image',
          sha256,
          mime,
          bytes,
          l2: input.l2,
          title: input.title ?? '',
          ocrMarkdown: input.ocrMarkdown,
          onProgress: input.onProgress,
        });
        stage = 'refreshing the shelf';
        await refresh();
        return { ok: true, sha256 };
      } catch (err) {
        const code = err instanceof ShelfError ? err.code : null;
        const status = err instanceof ShelfError ? err.status : null;
        // Untranslated: the width of this line is fixed by the notice it sits
        // under, so it names the status, the server's code and the stage only.
        const detail = status
          ? `HTTP ${status}${code ? ` — ${code}` : ''} · ${stage}`
          : `${String((err as Error)?.message ?? err).slice(0, 160)} · ${stage}`;
        // non-info-level: the upload failed and the only copy of the image is on
        // this device; this line is the sole record of why, and it has to print
        // in a Release build, where the log level defaults to errors only.
        logerr(`[LP Mobile] Shelf: image sync failed at ${stage} code=${code ?? '-'} err=${String(err)}`);
        if (code === 'book_limit_reached') {
          setLimitHit({ kind: 'image', limit: serverLimit ?? 0 });
        }
        return { ok: false, error: code ?? 'msg.sync_failed', sha256: sha256 ?? undefined, detail };
      }
    },
    [refresh],
  );

  const makeAvailableOffline = useCallback(
    async (item: ShelfItem): Promise<string | null> => {
      // Only books are downloaded onto the shelf; the image reader's gallery is
      // local and has no online-only cards.
      if (item.kind !== 'ebook') return null;
      if (inFlight.current.has(item.sha256)) return null;
      // Already on this device (imported here, or downloaded earlier under a
      // name-derived id): just mark it. This is web's `loadEpub(id)` check,
      // adapted to mobile's ids, and it is what stops a second copy of the same
      // book appearing under a different local id.
      try {
        const existing = (await listEpubs()).find((book) => book.bookId === item.sha256);
        if (existing) {
          markAvailable(item.sha256, true);
          log(`[LP Mobile] Shelf: already local as "${existing.fileName}" sha=${item.sha256.slice(0, 12)}`);
          return existing.id;
        }
      } catch (err) {
        // A library read failure must not stop the download — the book is not
        // on this device, which is exactly what we are about to fix.
        log(`[LP Mobile] Shelf: could not check the library before downloading (${String(err)})`);
      }

      inFlight.current.add(item.sha256);
      setDownloadingSha(item.sha256);
      setDownloadProgress((prev) => ({ ...prev, [item.sha256]: 0 }));
      const localId = localIdForShelfItem(item);
      const target = libraryFileUri(localId);
      try {
        await ensureLibraryDir();
        setDownloadProgress((prev) => ({ ...prev, [item.sha256]: 0.2 }));
        const { mime } = await downloadShelfFile(item.sha256, item.kind, target);
        if (await sha256FileHex(target)!==item.sha256) { await FileSystem.deleteAsync(target,{idempotent:true}).catch(()=>{}); throw new Error('Shelf download identity mismatch'); }
        setDownloadProgress((prev) => ({ ...prev, [item.sha256]: 0.8 }));
        // The bytes decide the format, not the row's mime: a PDF uploaded under
        // the ebook mime (older web builds, or a `.epub`-named PDF) still
        // downloads with an ebook mime, and an extension/mime-only check sent
        // it through the EPUB parser ("Can't find end of central directory").
        const format: EpubMeta['format'] = await isPdfFile(target) ? 'pdf' : 'epub';
        // A legacy row may have no preview. Extract it only once the user
        // has requested the book itself. No progress or reader state changes.
        let coverUrl: string | null = null;
        let declared: { title: string; author: string; publicationYear?: number | null } | null = null;
        try {
          const info = format === 'pdf' ? null : await inspectEpubBook(target, localId);
          declared = info;
          try {
            coverUrl = await persistBookCover(localId, target, format === 'pdf', info?.coverUrl);
          } finally {
            await info?.cleanup();
          }
        } catch {
          log('[LP Mobile] Shelf: no local preview for download', item.sha256.slice(0, 12));
        }
        const meta: EpubMeta = {
          // The downloaded book is a first-class library entry: same record
          // shape as an imported one, so it opens, resumes and re-renders
          // exactly like a local book.
          id: localId,
          bookId: item.sha256,
          fileName: fileNameForShelfItem(item),
          format,
          fileSize: item.byteSize,
          language: item.l2 || null,
          coverUrl,
          title: item.bookTitle || declared?.title || item.title,
          bookTitle: item.bookTitle || declared?.title || null,
          author: item.author || declared?.author || "",
          publicationYear: item.publicationYear ?? declared?.publicationYear,
          pdfPageCount: item.pdfPageCount ?? undefined,
          lastLocation: null,
          totalChars: 0,
          readChars: 0,
          lastReadAt: Date.now(),
          addedAt: item.addedAt || Date.now(),
          syncUpdatedAt: format === 'pdf' ? 0 : Date.now(),
        };
        await saveEpub(format === 'pdf' ? await reconcileImportedBook(meta) : meta);
        markAvailable(item.sha256, true);
        log(
          `[LP Mobile] Shelf: downloaded to this device sha=${item.sha256.slice(0, 12)} `
          + `mime=${mime} id=${localId}`,
        );
        return localId;
      } catch (err) {
        log(`[LP Mobile] Shelf: download failed sha=${item.sha256.slice(0, 12)} err=${String(err)}`);
        // No partial file is left behind: the download writes to `<target>.part`
        // and only moves it into place once complete (see downloadShelfFile).
        // The final path is cleared too, in case the failure came after the move
        // (a library-write failure would otherwise orphan the bytes).
        await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {});
        return null;
      } finally {
        inFlight.current.delete(item.sha256);
        setDownloadingSha(null);
        setDownloadProgress((prev) => {
          const next = { ...prev };
          delete next[item.sha256];
          return next;
        });
      }
    },
    [markAvailable],
  );

  const makeOnlineOnly = useCallback(
    (sha256: string) => {
      // Only the local copy is dropped: unmarking is what the reader and the
      // green check key off, and the local record is removed by the caller where
      // it owns that record (the shelf's own delete path).
      markAvailable(sha256, false);
      log(`[LP Mobile] Shelf: made online-only on this device sha=${sha256.slice(0, 12)}`);
    },
    [markAvailable],
  );

  const removeItem = useCallback(
    async (item: ShelfItem) => {
      const owner = identityRef.current;
      await removeShelfItem(item.sha256, item.kind);
      if (owner && item.coverFileId) void revokeBookCover(owner, item.coverFileId);
      if (owner && item.kind==='image') void revokeGalleryPreview(owner,item.sha256);
      if (identityRef.current !== owner) return;
      revision.current++;
      setLoading(false);
      setItems((prev) => prev.filter((entry) => entry.sha256 !== item.sha256));
    },
    [],
  );

  const clearLimitHit = useCallback(() => setLimitHit(null), []);

  return {
    items,
    remote,
    limit,
    isPro,
    loading,
    accountLoaded,
    limitHit,
    clearLimitHit,
    downloadProgress,
    downloadingSha,
    refresh,
    isOffline,
    isOnShelf,
    syncImportedBook,
    syncImage,
    makeAvailableOffline,
    makeOnlineOnly,
    removeItem,
  };
}
