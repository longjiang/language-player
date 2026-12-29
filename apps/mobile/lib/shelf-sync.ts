/**
 * The reader shelf, client side (SPEC-130, mobile).
 *
 * Ported from `apps/web/src/lib/shelf-sync.ts`. Three concerns, deliberately
 * separate:
 *
 * - **The server shelf** (this file) — the list of items the user has on every
 *   device, plus dedupe, the per-language limit and the OCR text.
 * - **The local library** (`epub-store.ts`, `image-reader-store.ts`) — the
 *   bytes on this device. A book is in it because it was imported here or
 *   downloaded from the shelf; that is what "available offline" means.
 * - **Availability** (`shelf-availability.ts`) — the per-device map from
 *   sha256 to whether this device holds the bytes. It is never synced.
 *
 * Upload happens at import (ADR-0058 decision 4), inside the import progress
 * bar, so a book is on the server by the time it appears on the shelf. A failed
 * upload leaves the local copy usable (local-only) and retries on the next
 * import of the same bytes — the store keys objects by the sha256 itself, so a
 * retry writes the same object rather than a second copy.
 *
 * Platform difference from web: web holds the bytes in memory as a `Blob` and
 * slices them. Mobile has the file on disk (`expo-file-system`), so the caller
 * reads it into a `Uint8Array` once (`readFileBytes`) and the same part slicing
 * happens over that buffer. Each part is written to one cache file and sent as
 * a multipart `file` part (SPEC-113): the production gate refuses raw bodies
 * that contain a NUL byte with `418` before Flask runs (2026-12-09), and React
 * Native's FormData takes a file descriptor rather than in-memory bytes.
 */

import { EBOOK_SYNC_MAX_BYTES } from '@langplayer/shared';
import { File } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import type { ShelfItem, ShelfKind } from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { log } from '@/lib/logger';
import { filePart } from './form-data-part';
import { sha256Hex } from '@/lib/sha256';
import {
  SHELF_CHUNK_BYTES,
  buildShelfCompletePayload,
  buildShelfInitPayload,
  buildShelfMetadataPayload,
  shelfChunkCount,
  shelfChunkQuery,
  shelfChunkRange,
  shelfKindQuery,
} from '@/lib/shelf-plan';

export { SHELF_CHUNK_BYTES };

/** A shelf call that the server answered with an error status. */
export class ShelfError extends Error {
  status: number;
  /** The server's machine-readable code, when it sent one (`book_limit_reached`). */
  code: string | null;
  constructor(message: string, status: number, code: string | null = null) {
    super(message);
    this.name = 'ShelfError';
    this.status = status;
    this.code = code;
  }
}

/** Machine-readable code from a failed response body (`{ code, error }`), when
 *  the server sent one. A gate/proxy error answers HTML, so this is best-effort:
 *  the status is still what the caller reports. */
async function errorCode(res: Response): Promise<string | null> {
  try {
    const body = (await res.json()) as Record<string, unknown> | null;
    return typeof body?.code === 'string' ? body.code : null;
  } catch {
    return null;
  }
}

async function shelfJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await authenticatedFetch(`${PYTHON_API_URL}${path}`, init);
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ShelfError(
      typeof body.error === 'string' ? body.error : `HTTP ${res.status}`,
      res.status,
      typeof body.code === 'string' ? body.code : null,
    );
  }
  return body as T;
}

export interface ShelfList {
  items: ShelfItem[];
  limit: number;
  isPro: boolean;
  counts: Record<string, number>;
}

export async function listShelf(kind?: ShelfKind): Promise<ShelfList> {
  const query = kind ? shelfKindQuery(kind) : '';
  const body = await shelfJson<ShelfList>(`/books${query}`);
  log(
    `[LP Mobile] Shelf: list kind=${kind ?? 'all'} items=${body.items.length} `
    + `limit=${body.limit} isPro=${body.isPro}`,
  );
  return body;
}

export interface ShelfInit {
  duplicate: boolean;
  upload: boolean;
  item?: ShelfItem;
  count?: number;
  limit?: number;
  isPro?: boolean;
}

export async function initShelfUpload(input: {
  kind: ShelfKind;
  sha256: string;
  l2: string;
  byteSize: number;
  title?: string;
  author?: string;
  addedAt?: number;
}): Promise<ShelfInit> {
  if (input.kind === 'ebook' && input.byteSize > EBOOK_SYNC_MAX_BYTES) {
    throw new ShelfError('Book exceeds size limit', 413, 'file_too_large');
  }
  const body = await shelfJson<ShelfInit>('/books/init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(buildShelfInitPayload(input)),
  });
  log(
    `[LP Mobile] Shelf: init kind=${input.kind} sha=${input.sha256.slice(0, 12)} `
    + `duplicate=${body.duplicate} upload=${body.upload} count=${body.count} limit=${body.limit}`,
  );
  return body;
}

/**
 * Upload one file to the SPEC-113 store, then write the shelf row.
 *
 * The store keys objects by `file_id`; here that is the sha256 itself, so a
 * retry writes the same object rather than a second copy. Returns the shelf
 * item. `onProgress` is a 0–1 fraction across the parts + complete.
 */
export async function uploadShelfFile(input: {
  fileName?: string;
  bookTitle?: string;
  publicationYear?: number;
  pdfPageCount?: number;
  kind: ShelfKind;
  sha256: string;
  mime: string;
  bytes: Uint8Array;
  l2: string;
  title?: string;
  author?: string;
  ocrMarkdown?: string | null;
  addedAt?: number;
  onProgress?: (fraction: number) => void;
}): Promise<ShelfItem> {
  const { kind, sha256, mime, bytes, onProgress } = input;
  const total = shelfChunkCount(bytes.byteLength);

  for (let index = 0; index < total; index++) {
    const { start, end } = shelfChunkRange(index, bytes.byteLength);
    const params = shelfChunkQuery({ index, total, kind, mime });
    // A subarray view, not a copy: only one part is in flight at a time.
    const part = bytes.subarray(start, end);
    // SPEC-113: the part is a multipart `file` part, never a raw body. The gate
    // in front of the production API answers `418` to a raw body containing a
    // NUL byte (every image/EPUB part does) before Flask runs (verified
    // 2026-12-09), so the raw body is only ever usable in local development.
    //
    // The part shape matters too: the app's global `fetch` is Expo's, which
    // rejects React Native's `{ uri, name, type }` descriptor with
    // "Unsupported FormDataPart implementation" (`filePart`). It takes the bytes
    // through `bytes()`, so the slice never needs a temp file.
    const form = new FormData();
    form.append('file', filePart({
      name: `${sha256.slice(0, 12)}.part${index}`,
      type: 'application/octet-stream',
      bytes: () => part,
    }));
    const res = await authenticatedFetch(
      `${PYTHON_API_URL}/files/${sha256}/chunk?${params}`,
      {
        method: 'POST',
        // No Content-Type: the platform must set the multipart boundary.
        body: form,
      },
    );
    if (!res.ok) {
      // The part is where an image upload usually dies (the gate in front of
      // the API answers 413/418, Flask answers 415 for a mime/magic mismatch),
      // and the body carries the code that says which. Without it the caller
      // could only report "couldn't sync".
      const code = await errorCode(res);
      throw new ShelfError(
        `part ${index} failed with HTTP ${res.status}${code ? ` ${code}` : ''}`,
        res.status,
        code,
      );
    }
    onProgress?.(kind === 'ebook'
      ? Math.min(0.99, end / bytes.byteLength)
      : ((index + 1) / total) * 0.8);
  }

  const completed = await shelfJson<{ item: ShelfItem }>(`/books/${sha256}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(
      buildShelfCompletePayload({
        kind,
        mime,
        total,
        byteSize: bytes.byteLength,
        l2: input.l2,
        title: input.title,
        fileName: input.fileName,
        bookTitle: input.bookTitle,
        publicationYear: input.publicationYear, pdfPageCount: input.pdfPageCount,
        author: input.author,
        ocrMarkdown: input.ocrMarkdown,
        addedAt: input.addedAt,
      }),
    ),
  });
  onProgress?.(1);
  log(
    `[LP Mobile] Shelf: uploaded kind=${kind} sha=${sha256.slice(0, 12)} `
    + `bytes=${bytes.byteLength} parts=${total}`,
  );
  return completed.item;
}

/** Read a `file://` URI into the bytes the upload path slices. Throws when the
 *  file cannot be read (the caller reports it and keeps the item local-only). */
export async function readFileBytes(uri: string): Promise<Uint8Array> {
  const buffer = await new File(uri).arrayBuffer();
  return new Uint8Array(buffer);
}

/** SHA-256 hex of raw bytes (images are only ever in memory, never a file). */
export async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  return sha256Hex(bytes);
}

/**
 * Create the directory a download is written into.
 *
 * `FileSystem.downloadAsync` (expo-file-system legacy) writes into an existing
 * directory only: iOS `ensureFileDirectoryExists` throws
 * `DirectoryNotExistsException` for a destination whose parent is missing, and
 * nothing creates it. A book's directory is made at import (`ensureLibraryDir`),
 * but an image shelf download can be the first thing this device ever writes —
 * a device whose gallery for that L2 is empty has no `image_reader/<l2>/`
 * directory at all — so the parent is made here, where every shelf download
 * goes through. Without this, opening an online-only image on a fresh device
 * failed before the request was even sent ("Couldn't sync this item", 2026-12-12).
 */
async function ensureDownloadDirectory(targetUri: string): Promise<void> {
  const slash = targetUri.lastIndexOf('/');
  if (slash <= 0) return;
  try {
    await FileSystem.makeDirectoryAsync(targetUri.slice(0, slash + 1), { intermediates: true });
  } catch {
    // Already exists (or cannot be created — the download below reports that).
  }
}

/**
 * Download one shelf file onto this device.
 *
 * The URL from `/books/<sha>/url` is a Flask path carrying a short-lived signed
 * token, so the byte fetch needs no auth header and is streamed straight to
 * disk by `expo-file-system` (a 32 MiB book must not be base64'd through the
 * JS bridge). It is written to `<targetUri>.part` and only moved into place
 * once the whole file has landed, so a failed download never leaves a partial
 * file that the reader could treat as readable.
 */
export async function downloadShelfFile(
  sha256: string,
  kind: ShelfKind,
  targetUri: string,
): Promise<{ uri: string; mime: string; byteSize: number }> {
  const { url, mime, byteSize } = await shelfJson<{
    url: string;
    mime: string;
    byteSize: number;
  }>(`/books/${sha256}/url${shelfKindQuery(kind)}`);

  await ensureDownloadDirectory(targetUri);
  const partialUri = `${targetUri}.part`;
  await FileSystem.deleteAsync(partialUri, { idempotent: true }).catch(() => {});
  try {
    const res = await FileSystem.downloadAsync(`${PYTHON_API_URL}${url}`, partialUri);
    if (res.status < 200 || res.status >= 300) {
      throw new ShelfError(`download failed`, res.status);
    }
    // A re-download of the same item reuses its local path, so clear the old
    // copy before the move (a move onto an existing file is not portable).
    await FileSystem.deleteAsync(targetUri, { idempotent: true }).catch(() => {});
    await FileSystem.moveAsync({ from: partialUri, to: targetUri });
  } catch (err) {
    await FileSystem.deleteAsync(partialUri, { idempotent: true }).catch(() => {});
    throw err;
  }
  log(
    `[LP Mobile] Shelf: downloaded kind=${kind} sha=${sha256.slice(0, 12)} bytes=${byteSize}`,
  );
  return { uri: targetUri, mime, byteSize };
}

/** Signed-URL lifetime is 300 s on the server (SPEC-113); refresh a bit early. */
const SHELF_URL_TTL_MS = 240_000;
const shelfUrlCache = new Map<string, { url: string; expires: number }>();

/**
 * A short-lived, directly loadable URL for a shelf file, for showing an
 * online-only item (a thumbnail) without downloading it onto the device. The
 * signed URL needs no auth header, so `<Image source={{ uri }}>` can use it.
 * Display only: the item stays online-only (SPEC-090 § Online-only images).
 */
export async function shelfFileUrl(sha256: string, kind: ShelfKind): Promise<string> {
  const key = `${kind}:${sha256}`;
  const hit = shelfUrlCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.url;
  const { url } = await shelfJson<{ url: string }>(`/books/${sha256}/url${shelfKindQuery(kind)}`);
  const full = `${PYTHON_API_URL}${url}`;
  shelfUrlCache.set(key, { url: full, expires: Date.now() + SHELF_URL_TTL_MS });
  log(`[LP Mobile] Shelf: display url kind=${kind} sha=${sha256.slice(0, 12)}`);
  return full;
}

/** A fresh, never memoized URL for the owner-authorized gallery preview. */
export async function freshGalleryImageUrl(sha256: string, signal?: AbortSignal): Promise<string> {
  const { url } = await shelfJson<{ url: string }>(`/books/${sha256}/url${shelfKindQuery('image')}&cb=${Date.now()}`,
    { cache: 'no-store', signal });
  return new URL(url, PYTHON_API_URL).href;
}

/** Access time only feeds the server's downgrade rule; never block a read on
 *  it, so a failure is logged and swallowed. */
export async function touchShelfItem(
  sha256: string,
  kind: ShelfKind,
  lastOpenedAt = Date.now(),
): Promise<void> {
  try {
    await shelfJson<{ item: ShelfItem }>(`/books/${sha256}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildShelfMetadataPayload({ kind, lastOpenedAt })),
    });
  } catch (err) {
    log(`[LP Mobile] Shelf: touch failed (ignored) sha=${sha256.slice(0, 12)} err=${String(err)}`);
  }
}

export async function updateShelfMetadata(
  sha256: string,
  kind: ShelfKind,
  fields: { title?: string; author?: string; ocrMarkdown?: string; fileName?: string; bookTitle?: string; publicationYear?: number; pdfPageCount?: number },
): Promise<{ item: ShelfItem }> {
  return shelfJson<{ item: ShelfItem }>(`/books/${sha256}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(buildShelfMetadataPayload({ kind, ...fields })),
  });
}

/**
 * Remove from the shelf on every device and free the bytes. This is the
 * "delete" action, not "make online only" (which touches this device only).
 */
export async function removeShelfItem(sha256: string, kind: ShelfKind): Promise<void> {
  await shelfJson<{ deleted: boolean }>(`/books/${sha256}${shelfKindQuery(kind)}`, {
    method: 'DELETE',
  });
  log(`[LP Mobile] Shelf: removed kind=${kind} sha=${sha256.slice(0, 12)}`);
}

/** Apply the downgrade rule (keep the most recently accessed per language). */
export async function applyShelfDowngrade(): Promise<{ removed: ShelfItem[]; kept: number }> {
  return shelfJson<{ removed: ShelfItem[]; kept: number }>('/books/downgrade', { method: 'POST' });
}


/** The file store returns an absolute, short-lived URL for the JPEG alone. */
export async function bookCoverUrl(fileId: string, signal?: AbortSignal): Promise<string> {
  // The URL endpoint answers with a short-lived signed URL (5 minutes by
  // default). A cached JSON response therefore hands back an already-expired
  // URL on a later mount; a per-call cache-buster makes iOS/Android fetch a
  // freshly signed URL every time (React Native does not honour `cache:
  // 'no-store'` on every platform).
  const { url } = await shelfJson<{ url: string }>(
    `/files/${encodeURIComponent(fileId)}/url?cb=${Date.now()}`,
    { cache: 'no-store', signal },
  );
  return url;
}

export async function uploadBookCover(sha256: string, jpeg: Blob): Promise<void> {
  const form = new FormData();
  form.append('kind', 'ebook_cover');
  form.append('fileId', `cover_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  form.append('ownerType', 'book');
  form.append('ownerId', sha256);
  form.append('slot', 'cover');
  form.append('file', jpeg);
  await shelfJson('/files', { method: 'POST', body: form });
}
