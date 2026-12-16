/**
 * SPEC-065 — the write side of EPUB reading-progress sync.
 *
 * Mobile mutates its shelf locally and never waits for the network: every
 * syncable change (import, page turn, delete) is turned into an `epub_book`
 * whole-row upsert on the SPEC-053 durable outbox. The engine coalesces rapid
 * page turns into one row per book, retries with backoff, and syncs on
 * reconnect — so signed-out and offline reading behave exactly as before (all
 * calls here are fire-and-forget and never throw into the reader).
 *
 * Pulled rows are applied by `sync-engine.ts` through the pure helpers in
 * `lib/epub-sync-merge.ts`; this module owns the outbound direction plus the two
 * reconciliation points:
 *
 * - **import time**: a book that already has a newer cached row (another device
 *   read it) gets that progress before its first open;
 * - **migration**: pre-SHA-256 books (whose `bookId` was a local MD5 digest) get
 *   the SHA-256 key the server keys rows by (SPEC-130 § Migration).
 */

import { getSyncEntityDef } from '@langplayer/utils';
import { enqueueSyncOp } from '@/lib/sync-engine';
import { getEntityCacheRow } from '@/lib/sync-db';
import { sha256FileHex } from '@/lib/book-hash';
import {
  libraryFileUri,
  listEpubs,
  updateEpubMeta,
  type EpubMeta,
} from '@/lib/epub-store';
import {
  EMPTY_PORTABLE_LOCATION,
  EPUB_SYNC_ENTITY,
  progressFieldsFromPayload,
  type EpubBookSyncPayload,
} from '@/lib/epub-sync-merge';
import { baseCode, pdfLocation, pdfResumePage, progressFraction } from '@langplayer/utils';
import { log, logwarn } from '@/lib/logger';

/** Report an outbox failure without flooding the log: progress is queued on
 *  every page turn, so only the first failure gets the full message. */
let enqueueFailureLogged = false;
function reportEnqueueFailure(action: string, meta: EpubMeta, err: unknown): void {
  const message = `[LP Mobile] 📚 could not queue ${action} for "${meta.fileName}": ${(err as Error)?.message ?? err}`;
  if (!enqueueFailureLogged) {
    enqueueFailureLogged = true;
    // non-info-level: a caught outbox/DB exception — the stack trace identifies
    // whether the queue, the payload schema, or the DB is at fault. Logged once
    // per session (a page turn retries continuously).
    logwarn(message);
  } else {
    log(message);
  }
}

/** SHA-256 hex digest (the SPEC-065/SPEC-130 book key). */
function isSha256BookId(value: string | undefined | null): boolean {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

/** Warn once when the entity is not registered in this build (the registry entry
 *  is added in `packages/utils`, which is a separate change): progress then
 *  stays local instead of throwing on every page turn. */
let warnedUnregistered = false;
function entityAvailable(): boolean {
  const def = getSyncEntityDef(EPUB_SYNC_ENTITY);
  if (def) return true;
  if (!warnedUnregistered) {
    warnedUnregistered = true;
    log(`[LP Mobile] 📚 sync entity "${EPUB_SYNC_ENTITY}" is not registered in this build — EPUB progress stays local`);
  }
  return false;
}

/** Build the whole-row payload for a book, or null when it has no sync key yet
 *  (a book whose file could not be hashed keeps its progress locally only). */
export function epubBookPayload(meta: EpubMeta): EpubBookSyncPayload | null {
  if (!meta.bookId || !isSha256BookId(meta.bookId)) return null;
  const readChars = meta.readChars > 0 ? meta.readChars : 0;
  return {
    bookId: meta.bookId,
    // Legacy untagged books send '' so the row schema stays non-nullable.
    l2: meta.language ? baseCode(meta.language) : '',
    title: meta.title,
    author: meta.author,
    fileName: meta.fileName,
    fileSize: meta.fileSize ?? 0,
    location: meta.pdfPage ? pdfLocation(meta.pdfPage) : meta.syncLocation ?? EMPTY_PORTABLE_LOCATION,
    totalChars: meta.totalChars,
    readChars,
    progress: progressFraction(readChars, meta.totalChars),
    lastReadAt: meta.lastReadAt,
    addedAt: meta.addedAt,
  };
}

/**
 * Queue one book's progress row (SPEC-065 § Write path).
 *
 * Coalesced by the outbox (one row per book), so calling this on every page turn
 * is the intended usage. Never throws: a queued-op failure must not interrupt
 * reading.
 */
export async function enqueueEpubBookUpsert(meta: EpubMeta): Promise<void> {
  try {
    if (!entityAvailable()) return;
    const payload = epubBookPayload(meta);
    if (!payload) {
      log(`[LP Mobile] 📚 not syncing "${meta.fileName}" — no SHA-256 bookId yet`);
      return;
    }
    await enqueueSyncOp({
      entity: EPUB_SYNC_ENTITY,
      entityId: payload.bookId,
      op: 'upsert',
      payload: payload as unknown as Record<string, unknown>,
      updatedAt: meta.syncUpdatedAt ?? Date.now(),
    });
    log(`[LP Mobile] 📚 queued progress for ${payload.bookId.slice(0, 12)}… progress=${payload.progress.toFixed(3)} page=${payload.location.pdfPage ?? "-"} loc=${payload.location.spineIndex}/${payload.location.blockIndex}`);
  } catch (err) {
    reportEnqueueFailure('EPUB progress', meta, err);
  }
}

/** Queue the removal of a book's row (tombstone on the server). */
export async function enqueueEpubBookDelete(meta: EpubMeta): Promise<void> {
  try {
    if (!entityAvailable()) return;
    if (!meta.bookId || !isSha256BookId(meta.bookId)) return;
    await enqueueSyncOp({
      entity: EPUB_SYNC_ENTITY,
      entityId: meta.bookId,
      op: 'delete',
      payload: {
        bookId: meta.bookId,
        l2: meta.language ? baseCode(meta.language) : '',
      },
      updatedAt: Date.now(),
    });
    log(`[LP Mobile] 📚 queued delete for ${meta.bookId.slice(0, 12)}…`);
  } catch (err) {
    reportEnqueueFailure('the EPUB delete', meta, err);
  }
}

/**
 * Import-time reconciliation (SPEC-065 § Import-time reconciliation).
 *
 * A device that pulled a row for a book it does not have keeps it only in
 * `entity_cache`. When the user imports that file, the cached row is newer than
 * the fresh import's blank progress, so apply it before the first open — that is
 * how a device picks up another device's position the moment the book arrives.
 *
 * Returns the metadata to save (unchanged when there is nothing newer).
 */
export async function reconcileImportedBook(meta: EpubMeta): Promise<EpubMeta> {
  if (!meta.bookId || !isSha256BookId(meta.bookId)) return meta;
  try {
    const row = await getEntityCacheRow(EPUB_SYNC_ENTITY, meta.bookId);
    if (!row || row.deleted_at != null) return meta;
    if (row.updated_at <= (meta.syncUpdatedAt ?? 0)) return meta;
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(row.payload) as Record<string, unknown>;
    } catch {
      return meta;
    }
    const { readChars, location } = progressFieldsFromPayload(payload, meta.totalChars);
    const pdfPage = pdfResumePage(location);
    const synced: EpubMeta = {
      ...meta,
      ...(pdfPage ? { pdfPage } : location ? { syncLocation: location } : {}),
      syncUpdatedAt: row.updated_at,
      // totalChars is 0 until the book is opened, so a progress-derived count is
      // recomputed on open; the cached absolute value still beats a blank import.
      readChars: readChars > 0 ? readChars : meta.readChars,
    };
    log(`[LP Mobile] 📚 import reconciliation adopted remote progress for ${meta.bookId.slice(0, 12)}… (readChars=${synced.readChars}, updated_at=${row.updated_at})`);
    return synced;
  } catch (err) {
    log(`[LP Mobile] 📚 import reconciliation skipped for "${meta.fileName}": ${(err as Error)?.message ?? err}`);
    return meta;
  }
}

/**
 * Give every pre-SHA-256 book its SHA-256 `bookId` (SPEC-130 § Migration).
 *
 * Books imported before this change carry `bookId: 'md5-…'` — a local dedupe
 * digest, not the cross-device key. The old value moves to `contentDigest` (so
 * import dedupe keeps working) and the SHA-256 of the stored file becomes
 * `bookId`. A book whose file cannot be read keeps its progress but is not
 * synced, exactly as the spec requires.
 *
 * Runs in the background after the shelf is shown: hashing a library is I/O
 * heavy and must never delay the bookshelf. Idempotent — a migrated book is
 * skipped on every later launch.
 */
export async function migrateEpubBookIds(): Promise<number> {
  let migrated = 0;
  try {
    const books = await listEpubs();
    const pending = books.filter((b) => !isSha256BookId(b.bookId));
    if (pending.length === 0) return 0;
    log(`[LP Mobile] 📚 migrating ${pending.length} book(s) to SHA-256 bookId`);
    for (const book of pending) {
      const digest = await sha256FileHex(libraryFileUri(book.id));
      if (!digest) {
        logwarn(`[LP Mobile] 📚 no SHA-256 for "${book.fileName}" — its file could not be read; keeping it local-only`); // non-info-level: the book will silently never sync, and the file/OS error is only diagnosable with a stack trace
        continue;
      }
      const patch: Partial<EpubMeta> = { bookId: digest };
      // The old `bookId` was the local MD5 digest: keep it as the dedupe key.
      if (book.bookId && !isSha256BookId(book.bookId) && !book.contentDigest) {
        patch.contentDigest = book.bookId;
      }
      try {
        await updateEpubMeta(book.id, patch);
        migrated++;
      } catch (err) {
        logwarn(`[LP Mobile] 📚 could not persist the SHA-256 bookId for "${book.fileName}": ${(err as Error)?.message ?? err}`); // non-info-level: caught storage exception — stack trace needed
      }
    }
    log(`[LP Mobile] 📚 SHA-256 migration done: ${migrated}/${pending.length} book(s)`);
  } catch (err) {
    logwarn(`[LP Mobile] 📚 SHA-256 bookId migration failed: ${(err as Error)?.message ?? err}`); // non-info-level: caught exception — stack trace needed to identify the failing step
  }
  return migrated;
}
