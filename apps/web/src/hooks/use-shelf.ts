'use client';

/**
 * The reader shelf for the web reader (SPEC-130).
 *
 * Owns the account's shelf list and the per-device availability map, and keeps
 * the two consistent: an item is "available offline" only while this device
 * holds its bytes and the book is still on the shelf.
 *
 * The shelf is additive to the local library. A book can be:
 *   local only (imported here, upload failed or over the limit),
 *   available offline (server + local copy — the green check),
 *   online only (server, no local copy — listed, downloaded on tap).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import type { ShelfItem } from '@langplayer/shared';
import { log, logerr } from '@/lib/logger';
import { loadEpub, saveEpub } from '@/lib/epub-store';
import {
  bookUploadCandidates,
  clearUploadFailed,
  downloadShelfFile,
  getUploadFailure,
  initShelfUpload,
  isAvailableOffline,
  listFailedUploads,
  listShelf,
  markUploadFailed,
  removeShelfItem,
  setAvailableOffline,
  sha256OfBlob,
  ShelfError,
  uploadShelfFile,
  updateShelfMetadata,
  type UploadFailure,
  type ShelfQuota,
} from '@/lib/shelf-sync';

/** Automatic upload retries are throttled to one pass a minute (images match). */
const AUTO_RETRY_THROTTLE_MS = 60_000;

/** One pass uploads at most this many books (each read is a whole book). */
const BOOK_SYNC_PASS_LIMIT = 5;

export interface UseShelfResult {
  /** Items on the account's shelf, as the server reports them. */
  items: ShelfItem[];
  accountLoaded: boolean;
  /** The latest completed list request failed for this account. */
  listError?: boolean;
  /** Items this device does not hold, for the shelf's remote cards. */
  remote: ShelfItem[];
  limit: number;
  isPro: boolean;
  loading: boolean;
  /** True once the shelf list has been read successfully at least once. */
  loaded: boolean;
  /** Set when an import was refused because the language is at its limit. */
  limitHit: { kind: string; limit: number } | null;
  clearLimitHit: () => void;
  /** sha256 → 0–1 while a download is in flight. */
  downloadProgress: Record<string, number>;
  downloadingSha: string | null;
  /** Re-read the shelf (after an import, a delete, or a plan change).
   *  Resolves true when the list was read. */
  refresh: () => Promise<boolean>;
  /** True when this device holds the bytes for a sha256. */
  isOffline: (sha256: string) => boolean;
  /**
   * Upload one imported book. Called from the import path, inside the import
   * progress bar. Return the reconciled outcome so new imports can roll back.
   */
  syncImportedBook: (input: {
    newImport?: boolean;
    sha256: string;
    bytes: ArrayBuffer;
    fileName: string;
    l2: string;
    mime: string;
    title?: string;
    bookTitle?: string | null;
    author?: string;
    publicationYear?: number | null;
    pdfPageCount?: number | null;
    addedAt?: number;
    onProgress?: (fraction: number) => void;
  }) => Promise<{ ok: boolean; error?: string; quota?: ShelfQuota }>;
  /**
   * Upload one image after its OCR. The bytes are the downscaled copy the
   * reader displays (SPEC-130 / ADR-0058 decision 8), and the OCR text rides
   * the shelf row so another device does not pay for /vision again.
   */
  syncImage: (input: {
    payloadDataUrl: string;
    l2: string;
    title?: string;
    ocrMarkdown: string;
    /**
     * The shelf key this image already has (it was downloaded from the shelf, or
     * uploaded earlier). The row exists, so only its metadata is refreshed: the
     * payload is NOT re-hashed or re-uploaded, because re-encoding the picture
     * yields different bytes, hence a different sha256, hence a second shelf row
     * for the same image (SPEC-090 § Online-only images).
     */
    knownSha256?: string;
    onProgress?: (fraction: number) => void;
  }) => Promise<{ ok: boolean; sha256?: string; error?: string }>;
  /** Download an online-only item onto this device (does not open it). */
  makeAvailableOffline: (item: ShelfItem) => Promise<boolean>;
  /**
   * The book's last failed upload, or null (SPEC-130 § States "Upload failed":
   * the item is kept locally, marked, and retried — it is never removed, and it
   * must never look synced).
   */
  uploadFailed: (sha256: string) => UploadFailure | null;
  /** Books on this device whose upload stopped, newest first. */
  failedUploads: Array<{ sha256: string } & UploadFailure>;
  /** Books with a retry in flight, for the card's "Syncing…" state. */
  retryingUploads: Set<string>;
  /** Retry one book's upload now. Resolves true once it is on the shelf. */
  retryUpload: (sha256: string) => Promise<boolean>;
  /**
   * Give local books that are **not** on the account's shelf another chance —
   * including ones imported before the "Upload failed" state existed. Throttled
   * (one pass a minute), signed-in only, at most `BOOK_SYNC_PASS_LIMIT` requests.
   */
  syncLocalOnlyBooks: (localIds: string[]) => Promise<void>;
  /** Drop this device's copy. The server copy and other devices are untouched. */
  makeOnlineOnly: (item: ShelfItem) => void;
  /** Remove from every device (server + bytes). */
  removeItem: (item: ShelfItem) => Promise<void>;
}

/** A data URL (the downscaled OCR payload) as the bytes the store receives. */
function dataUrlToBlob(dataUrl: string): Blob {
  const [header = '', base64 = ''] = dataUrl.split(',');
  const mime = /data:([^;]+)/.exec(header)?.[1] ?? 'image/jpeg';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function keyOf(item: Pick<ShelfItem, 'sha256'>): string {
  return item.sha256;
}

export function useShelf(watchBooks = false): UseShelfResult {
  const [items, setItems] = useState<ShelfItem[]>([]);
  const [limit, setLimit] = useState(0);
  const [isPro, setIsPro] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [listFailedFor, setListFailedFor] = useState<string | null>(null);
  const revision = useRef(0);
  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});
  const [downloadingSha, setDownloadingSha] = useState<string | null>(null);
  const [limitHit, setLimitHit] = useState<{ kind: string; limit: number } | null>(null);
  /** Bumped whenever the local library changes, so availability re-renders. */
  const [localVersion, setLocalVersion] = useState(0);
  /** Books whose upload is being retried right now (the card shows "Syncing…"). */
  const [retryingUploads, setRetryingUploads] = useState<Set<string>>(new Set());
  const inFlight = useRef<Set<string>>(new Set());
  /** Uploads in flight per book, so a second caller joins instead of duplicating. */
  const uploadsInFlight = useRef<Map<string, Promise<{ ok: boolean; error?: string; quota?: ShelfQuota }>>>(new Map());
  /** The signed-in identity, for callbacks that must not upload while signed out. */
  const shelfIdentityRef = useRef<string | null>(null);

  const refresh = useCallback(async (): Promise<boolean> => {
    const identity = shelfIdentityRef.current;
    if (!identity || identity === 'anonymous' || !navigator.onLine) return false;
    const request = ++revision.current;
    setLoading(true);
    try {
      const list = await listShelf(watchBooks ? 'ebook' : undefined);
      if (request !== revision.current || identity !== shelfIdentityRef.current) return false;
      if (watchBooks) {
        const live = new Set(list.items.map(item => item.sha256));
        // Another device may have completed an upload that failed here.
        for (const failure of listFailedUploads()) {
          if (live.has(failure.sha256)) {
            clearUploadFailed(failure.sha256);
            setLocalVersion(n => n + 1);
          }
        }
      }
      setItems(list.items);
      setLimit(list.limit);
      setIsPro(list.isPro);
      setLoadedFor(identity);
      setListFailedFor(null);
      return true;
    } catch (err) {
      // non-info-level: a failed shelf read is what makes the account's images
      // disappear from the reader, and the failure is the only record of why.

      // Offline, or the house said no: the local library still works.
      logerr('[LP Web] Shelf: list failed (local library unaffected)', { err: String(err) });
      if (request === revision.current && identity === shelfIdentityRef.current) setListFailedFor(identity);
      return false;
    } finally {
      if (request === revision.current) setLoading(false);
    }
  }, [watchBooks]);

  /**
   * Read the shelf once the session has resolved, and again whenever the
   * signed-in identity changes.
   *
   * This used to be a plain mount effect. It fired while NextAuth was still
   * resolving the session, so the request went out with no bearer token, Flask
   * answered `401 UNAUTHORIZED`, and nothing asked again — the account's shelf
   * stayed empty for the whole session and every online-only image was missing
   * from the reader (observed on the dev server; SPEC-090 § Shelf list).
   */
  const { data: session, status: sessionStatus } = useSession();
  const sessionUser = (session?.user as { id?: string; accessToken?: string } | undefined) ?? null;
  const userId = sessionUser?.id ?? null;
  const hasToken = Boolean(sessionUser?.accessToken);
  // `null` while the session is still resolving: any call now would 401.
  const shelfIdentity = sessionStatus === 'loading' ? null : (userId ?? 'anonymous');
  shelfIdentityRef.current = shelfIdentity;
  const loaded = shelfIdentity !== null && loadedFor === shelfIdentity;
  const identityRef = useRef<string | null>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (shelfIdentity === null) {
      log('[LP Web] Shelf: waiting for the session before listing');
      return;
    }
    if (identityRef.current === shelfIdentity) return;
    identityRef.current = shelfIdentity;
    revision.current++;
    setItems([]);
    setLoadedFor(null);
    setListFailedFor(null);
    setLoading(false);
    log('[LP Web] Shelf: listing for identity', { hasToken });
    if (shelfIdentity === 'anonymous') {
      // Nothing to read: a signed-out request would only earn a 401.
      setLimit(0);
      setIsPro(false);
      setLoadedFor(shelfIdentity);
      return;
    }
    void refresh().then((ok) => {
      // One retry: the token can land a moment after the session does (the
      // refresh path repersists it), and a silent permanent failure is exactly
      // what hid the shelf before.
      if (ok || identityRef.current !== shelfIdentity) return;
      if (retryTimer.current) return;
      retryTimer.current = setTimeout(() => {
        retryTimer.current = null;
        if (identityRef.current === shelfIdentity) void refresh();
      }, 2500);
    });
  }, [shelfIdentity, hasToken, refresh]);

  useEffect(() => () => {
    if (retryTimer.current) clearTimeout(retryTimer.current);
  }, []);

  // Private windows and other devices share no browser storage. Read the
  // live list again even if the signed-in account has not changed.
  useEffect(() => {
    if (!watchBooks || !shelfIdentity || shelfIdentity === 'anonymous') return;
    const check = () => {
      if (!document.hidden && navigator.onLine) void refresh();
    };
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', check);
    const timer = window.setInterval(check, 30_000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [watchBooks, shelfIdentity, refresh]);

  /**
   * Availability is device state, so it is re-read from the local store rather
   * than from the server. `localVersion` forces a re-render after a change.
   */
  const isOffline = useCallback(
    (sha256: string) => isAvailableOffline(sha256),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [localVersion],
  );

  const remote = useMemo(
    () => items.filter((item) => !isAvailableOffline(item.sha256)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, localVersion],
  );

  /** Does the account hold this book right now? (Used to reconcile a failure.) */
  const landedOnShelf = useCallback(async (sha256: string): Promise<boolean> => {
    try {
      const shelfNow = await listShelf();
      return shelfNow.items.some((item) => item.kind === 'ebook' && item.sha256 === sha256);
    } catch {
      return false;
    }
  }, []);

  const uploadImportedBook = useCallback(
    async (input: {
      newImport?: boolean;
      sha256: string;
      bytes: ArrayBuffer;
      fileName: string;
      l2: string;
      mime: string;
      title?: string;
      bookTitle?: string | null;
      author?: string;
      publicationYear?: number | null;
      pdfPageCount?: number | null;
      addedAt?: number;
      onProgress?: (fraction: number) => void;
    }): Promise<{ ok: boolean; error?: string; quota?: ShelfQuota }> => {
      const { sha256, bytes, fileName, l2: bookL2, mime, title, bookTitle, author, publicationYear, pdfPageCount, addedAt, onProgress } = input;
      let serverLimit: number | undefined;
      try {
        onProgress?.(0);
        const init = await initShelfUpload({
          kind: 'ebook',
          sha256,
          l2: bookL2,
          byteSize: bytes.byteLength,
          title: title ?? fileName.replace(/\.[^.]+$/, ''),
          addedAt,
        });
        serverLimit = init.limit;
        if (init.duplicate) {
          // The same book is already on the shelf: nothing to upload, and the
          // local copy makes it available offline on this device.
          setAvailableOffline(sha256, true);
          clearUploadFailed(sha256);
          setLocalVersion((n) => n + 1);
          log('[LP Web] Shelf: import reconciled with an existing item', {
            sha256: sha256.slice(0, 12),
          });
          if (bookTitle || author || publicationYear || pdfPageCount) {
            await updateShelfMetadata(sha256, 'ebook', { fileName, bookTitle, author, publicationYear, pdfPageCount }).catch(() => undefined);
          }
          await refresh();
          onProgress?.(1);
          return { ok: true };
        }
        await uploadShelfFile({
          kind: 'ebook',
          sha256,
          mime,
          bytes: new Blob([bytes], { type: mime }),
          l2: bookL2,
          title: title ?? fileName.replace(/\.[^.]+$/, ''),
          fileName, bookTitle, author, publicationYear, pdfPageCount,
          addedAt,
          onProgress,
        });
        setAvailableOffline(sha256, true);
        clearUploadFailed(sha256);
        setLocalVersion((n) => n + 1);
        await refresh();
        return { ok: true };
      } catch (err) {
        const code = err instanceof ShelfError ? err.code : null;
        log('[LP Web] Shelf: book upload failed', {
          sha256: sha256.slice(0, 12),
          code,
          err: String(err),
        });
        if (code === 'book_limit_reached') {
          // A refusal, not a failure: the bar explains the plan limit, and the
          // book is not badged as failed (SPEC-130 § States).
          clearUploadFailed(sha256);
          const reportedQuota = err instanceof ShelfError ? err.quota : undefined;
          const actualLimit = reportedQuota?.limit ?? serverLimit ?? (limit > 0 ? limit : undefined);
          const quota = actualLimit && actualLimit > 0 ? {
            ...reportedQuota, limit: actualLimit,
            isPro: reportedQuota?.isPro ?? (limit > 0 ? isPro : undefined),
          } : undefined;
          // An init refusal happens before `serverLimit` is assigned. Never
          // invent a zero when the error response lacked quota metadata.
          setLimitHit(actualLimit && actualLimit > 0 ? { kind: 'ebook', limit: actualLimit } : null);
          setLocalVersion((n) => n + 1);
          return { ok: false, error: code, quota };
        }
        // The upload may have landed anyway — a second attempt for the same book
        // loses the race for the parts and answers 422, and a retry can beat the
        // original. Confirm against the shelf before telling the user it failed.
        if (await landedOnShelf(sha256)) {
          log('[LP Web] Shelf: upload reported a failure but the book is on the shelf', {
            sha256: sha256.slice(0, 12),
            code,
          });
          setAvailableOffline(sha256, true);
          clearUploadFailed(sha256);
          setLocalVersion((n) => n + 1);
          await refresh();
          return { ok: true };
        }
        // A provisional book is rolled back by the importer. Never put it
        // in the retry list, even briefly during a reconnect.
        if (input.newImport) return { ok: false, error: code ?? 'msg.book_upload_failed' };
        markUploadFailed(sha256, code ?? 'msg.sync_failed');
        setLocalVersion((n) => n + 1);
        return { ok: false, error: code ?? 'msg.sync_failed' };
      }
    },
    [refresh, landedOnShelf, limit, isPro],
  );

  const syncImportedBook = useCallback(
    (input: {
      newImport?: boolean;
      sha256: string;
      bytes: ArrayBuffer;
      fileName: string;
      l2: string;
      mime: string;
      title?: string;
      bookTitle?: string | null;
      author?: string;
      publicationYear?: number | null;
      pdfPageCount?: number | null;
      addedAt?: number;
      onProgress?: (fraction: number) => void;
    }): Promise<{ ok: boolean; error?: string; quota?: ShelfQuota }> => {
      // Join the upload already running for this book instead of starting a
      // second one. Two concurrent uploads race for the stored parts (measured:
      // init+init, then 201+422 for one sha), and the loser's failure used to be
      // reported for a book that had in fact landed.
      const existing = uploadsInFlight.current.get(input.sha256);
      if (existing) {
        log('[LP Web] Shelf: joining the upload already running for this book', {
          sha256: input.sha256.slice(0, 12),
        });
        return existing;
      }
      const run = uploadImportedBook(input);
      uploadsInFlight.current.set(input.sha256, run);
      void run.then(
        () => uploadsInFlight.current.delete(input.sha256),
        () => uploadsInFlight.current.delete(input.sha256),
      );
      return run;
    },
    [uploadImportedBook],
  );

  /**
   * Retry one book's upload from the copy on this device (SPEC-130 § Import:
   * "the item is kept locally, marked *Upload failed*, and retried automatically
   * on next open and when the connection returns"). Never throws; the failure
   * state is what the card reads.
   */
  const retryUpload = useCallback(
    async (sha256: string): Promise<boolean> => {
      if (inFlight.current.has(sha256)) return false;
      inFlight.current.add(sha256);
      setRetryingUploads((prev) => new Set(prev).add(sha256));
      try {
        const stored = await loadEpub(sha256).catch(() => null);
        if (!stored) {
          // The bytes are gone, so there is nothing to upload and nothing left
          // to badge: the shelf's own listing reports a missing record.
          clearUploadFailed(sha256);
          return false;
        }
        const meta = stored.meta;
        const result = await syncImportedBook({
          sha256,
          bytes: stored.data,
          fileName: meta.fileName,
          bookTitle: meta.bookTitle, author: meta.author ?? undefined, publicationYear: meta.publicationYear, pdfPageCount: meta.pdfPageCount,
          l2: meta.language ?? '',
          mime: meta.format === 'pdf' ? 'application/pdf' : 'application/epub+zip',
          addedAt: meta.addedAt,
        });
        return result.ok;
      } finally {
        inFlight.current.delete(sha256);
        setRetryingUploads((prev) => {
          const next = new Set(prev);
          next.delete(sha256);
          return next;
        });
        setLocalVersion((n) => n + 1);
      }
    },
    [syncImportedBook],
  );

  /** The failed uploads this device holds, recomputed when the library changes. */
  const failedUploads = useMemo(
    () => listFailedUploads(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [localVersion],
  );
  const uploadFailed = useCallback(
    (sha256: string) => getUploadFailure(sha256),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [localVersion],
  );

  /** Retry every failed upload — once per session, throttled (images do the same). */
  const lastAutoRetryRef = useRef(0);
  /** Separate throttle for the "not on the shelf yet" pass below. */
  const lastLocalOnlyPassRef = useRef(0);
  const retryFailedUploads = useCallback(async () => {
    const identity = shelfIdentityRef.current;
    if (identity === null || identity === 'anonymous') return; // no token yet / signed out
    if (Date.now() - lastAutoRetryRef.current < AUTO_RETRY_THROTTLE_MS) return;
    const failures = listFailedUploads();
    // Nothing to do must NOT arm the throttle: the "not on the shelf" pass has
    // its own, and a book left local-only before this state existed has no
    // failure entry to find.
    if (failures.length === 0) return;
    lastAutoRetryRef.current = Date.now();
    for (const failure of failures) {
      // Sequential: a retry reads the whole book out of IndexedDB.
      await retryUpload(failure.sha256);
    }
  }, [retryUpload]);

  // Retry on open (once the shelf and the session are known) and on reconnect.
  useEffect(() => {
    if (!loaded) return;
    void retryFailedUploads();
  }, [loaded, shelfIdentity, retryFailedUploads]);

  useEffect(() => {
    const onOnline = () => {
      lastAutoRetryRef.current = 0; // a real reconnect deserves a fresh attempt
      void retryFailedUploads();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [retryFailedUploads]);

  /**
   * Upload the local books the account does not have yet. Covers the books that
   * were left local-only before the "Upload failed" state existed: the pass
   * re-uploads them, and the server's answer decides what they are (on the shelf,
   * a refusal with its upgrade message, or a flagged failure with a retry).
   */
  // A periodic read must not restart the upload pass.
  const latestItems = useRef(items);
  latestItems.current = items;
  const syncLocalOnlyBooks = useCallback(
    async (localIds: string[]): Promise<void> => {
      const identity = shelfIdentityRef.current;
      if (!loaded || identity === null || identity === 'anonymous') return;
      if (Date.now() - lastLocalOnlyPassRef.current < AUTO_RETRY_THROTTLE_MS) return;
      const candidates = bookUploadCandidates(
        localIds,
        latestItems.current.map((item) => item.sha256),
        [...inFlight.current, ...uploadsInFlight.current.keys()],
      );
      if (candidates.length === 0) return;
      lastLocalOnlyPassRef.current = Date.now();
      log('[LP Web] Shelf: re-uploading books missing from the shelf', {
        count: Math.min(candidates.length, BOOK_SYNC_PASS_LIMIT),
        of: candidates.length,
      });
      for (const sha256 of candidates.slice(0, BOOK_SYNC_PASS_LIMIT)) {
        await retryUpload(sha256);
      }
    },
    [loaded, retryUpload],
  );

  const syncImage = useCallback(
    async (input: {
      payloadDataUrl: string;
      l2: string;
      title?: string;
      ocrMarkdown: string;
      knownSha256?: string;
      onProgress?: (fraction: number) => void;
    }): Promise<{ ok: boolean; sha256?: string; error?: string }> => {
      try {
        if (input.knownSha256) {
          log('[LP Web] Shelf: image already keyed, refreshing metadata only', {
            sha256: input.knownSha256.slice(0, 12),
          });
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
            // succeed, and treating it as a failed sync leaves the image marked
            // "not synced" for good: upload its bytes instead (SPEC-090
            // § Online-only images). Mobile does the same.
            if (!(err instanceof ShelfError) || err.status !== 404) throw err;
            log('[LP Web] Shelf: image row is gone, uploading the bytes instead', {
              sha256: input.knownSha256.slice(0, 12),
            });
          }
        }
        const blob = dataUrlToBlob(input.payloadDataUrl);
        const sha256 = await sha256OfBlob(blob);
        log('[LP Web] Shelf: image keyed for upload', { sha256: sha256.slice(0, 12), bytes: blob.size });
        const init = await initShelfUpload({
          kind: 'image',
          sha256,
          l2: input.l2,
          byteSize: blob.size,
          title: input.title ?? '',
        });
        if (init.duplicate) {
          // Already on the shelf: keep the OCR text current on the existing row.
          await updateShelfMetadata(sha256, 'image', {
            title: input.title ?? '',
            ocrMarkdown: input.ocrMarkdown,
          }).catch(() => undefined);
          setLocalVersion((n) => n + 1);
          await refresh();
          return { ok: true, sha256 };
        }
        await uploadShelfFile({
          kind: 'image',
          sha256,
          mime: blob.type || 'image/jpeg',
          bytes: blob,
          l2: input.l2,
          title: input.title ?? '',
          ocrMarkdown: input.ocrMarkdown,
          onProgress: input.onProgress,
        });
        setLocalVersion((n) => n + 1);
        await refresh();
        return { ok: true, sha256 };
      } catch (err) {
        const code = err instanceof ShelfError ? err.code : null;
        log('[LP Web] Shelf: image upload failed (image stays local)', {
          code,
          err: String(err),
        });
        return { ok: false, error: code ?? 'msg.sync_failed' };
      }
    },
    [refresh],
  );

  const makeAvailableOffline = useCallback(
    async (item: ShelfItem): Promise<boolean> => {
      const forOwner=shelfIdentityRef.current;
      if (inFlight.current.has(item.sha256)) return false;
      // Already on this device: nothing to fetch.
      if (await loadEpub(item.sha256).catch(() => null)) {
        setAvailableOffline(item.sha256, true);
        setLocalVersion((n) => n + 1);
        return true;
      }
      inFlight.current.add(item.sha256);
      setDownloadingSha(item.sha256);
      setDownloadProgress((prev) => ({ ...prev, [item.sha256]: 0 }));
      try {
        const { bytes } = await downloadShelfFile(item.sha256, item.kind);
        if(forOwner!==shelfIdentityRef.current || await sha256OfBlob(new Blob([bytes]))!==item.sha256) throw new Error('Shelf download identity mismatch');
        setDownloadProgress((prev) => ({ ...prev, [item.sha256]: 0.8 }));
        await saveEpub(item.sha256, bytes, {
          id: item.sha256,
          bookTitle: item.bookTitle, author: item.author, publicationYear: item.publicationYear, pdfPageCount: item.pdfPageCount ?? undefined,
          fileName: item.fileName || item.title || `${item.sha256.slice(0, 8)}.${item.mime === 'application/pdf' ? 'pdf' : 'epub'}`,
          format: item.mime === 'application/pdf' ? 'pdf' : 'epub',
          ...(item.mime === 'application/pdf' ? { lastReadAt: 0 } : {}),
          language: item.l2 || null,
        });
        setAvailableOffline(item.sha256, true);
        setLocalVersion((n) => n + 1);
        log('[LP Web] Shelf: downloaded to this device', { sha256: item.sha256.slice(0, 12) });
        return true;
      } catch (err) {
        log('[LP Web] Shelf: download failed', {
          sha256: item.sha256.slice(0, 12),
          err: String(err),
        });
        return false;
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
    [],
  );

  const makeOnlineOnly = useCallback((item: ShelfItem) => {
    // Only the local copy is dropped: unmarking is what the reader and the
    // green check key off, and the local record is removed by the caller where
    // it owns that record (the reader's own delete path).
    setAvailableOffline(item.sha256, false);
    setLocalVersion((n) => n + 1);
    log('[LP Web] Shelf: made online-only on this device', {
      sha256: item.sha256.slice(0, 12),
    });
  }, []);

  const removeItem = useCallback(
    async (item: ShelfItem) => {
      await removeShelfItem(item.sha256, item.kind);
      revision.current++;
      setLoading(false);
      setItems((prev) => prev.filter((entry) => keyOf(entry) !== item.sha256));
      setLocalVersion((n) => n + 1);
    },
    [],
  );

  const clearLimitHit = useCallback(() => setLimitHit(null), []);

  return {
    items,
    accountLoaded: loaded && shelfIdentity !== 'anonymous',
    listError: shelfIdentity !== null && listFailedFor === shelfIdentity,
    remote,
    limitHit,
    clearLimitHit,
    limit,
    isPro,
    loading,
    loaded,
    downloadProgress,
    downloadingSha,
    refresh,
    isOffline,
    syncImportedBook,
    syncImage,
    makeAvailableOffline,
    uploadFailed,
    failedUploads,
    retryingUploads,
    retryUpload,
    syncLocalOnlyBooks,
    makeOnlineOnly,
    removeItem,
  };
}
