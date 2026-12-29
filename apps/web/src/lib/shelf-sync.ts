/**
 * The reader shelf, client side (SPEC-130).
 *
 * Three concerns, deliberately separate:
 *
 * - **The server shelf** (`shelfSync.ts` here) — the list of items the user has
 *   on every device, plus dedupe, the per-language limit and the OCR text.
 * - **The local library** (`epub-store.ts`, `image-reader-store.ts`) — the bytes
 *   on this device. A book is in it because it was imported here or downloaded
 *   from the shelf; that is what "available offline" means.
 * - **Availability** (`lp-book-availability`) — a small per-device map from
 *   sha256 to whether this device holds the bytes. It is never synced: the
 *   green check means "you can open this without a network", which only the
 *   device can know.
 *
 * Upload happens at import (ADR-0058 decision 4), inside the import progress
 * bar, so a book is on the server by the time it appears on the shelf. A failed
 * upload leaves the local copy usable and retries on the next open.
 */

import { bookContentHash } from '@/lib/book-content-hash';
import { EBOOK_SYNC_MAX_BYTES } from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { log } from '@/lib/logger';
import type { ShelfItem, ShelfKind } from '@langplayer/shared';

/**
 * 2 MiB parts, not 4: the production gate in front of the Flask API answers
 * 413/502 to multipart bodies above roughly 2.4 MB (measured 2026-12-09), so a
 * 4 MiB part never reaches Flask. The server still accepts up to its own
 * `CHUNK_SIZE` (4 MiB), and resume uses however many parts this produces.
 */
export const SHELF_CHUNK_BYTES = 2 * 1024 * 1024;

const AVAILABILITY_KEY = 'lp-book-availability';

/** sha256 → true when this device holds the bytes. Absent = online only. */
type AvailabilityMap = Record<string, boolean>;

function readAvailability(): AvailabilityMap {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(window.localStorage.getItem(AVAILABILITY_KEY) ?? '{}') as AvailabilityMap;
  } catch {
    return {};
  }
}

function writeAvailability(map: AvailabilityMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AVAILABILITY_KEY, JSON.stringify(map));
  } catch {
    /* storage full or blocked — the check just stays off */
  }
}

export function isAvailableOffline(sha256: string): boolean {
  return readAvailability()[sha256] === true;
}

export function setAvailableOffline(sha256: string, available: boolean): void {
  const map = readAvailability();
  if (available) map[sha256] = true;
  else delete map[sha256];
  writeAvailability(map);
  log('[LP Web] Shelf: availability', { sha256: sha256.slice(0, 12), available });
}

/**
 * Upload-failure state — the *one* remaining local-only case (SPEC-130 § States).
 *
 * A book whose upload stopped is kept on this device and must say so: the card
 * carries a warning icon and a retry, and the upload is retried on the next open
 * and when the connection returns. Device state, like availability — never
 * synced, and dropped as soon as the upload succeeds or the book is removed.
 *
 * It is persisted rather than derived from "not on the shelf", because "not on
 * the shelf" is also true of a book imported while signed out and of a book the
 * plan limit *refused* — and neither may present as a failure.
 */
const UPLOAD_FAILED_KEY = 'lp-book-upload-failed';

export interface UploadFailure {
  /** Translation key or server error code describing why the upload stopped. */
  error: string;
  /** Unix ms of the failed attempt. */
  at: number;
}

function readUploadFailures(): Record<string, UploadFailure> {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(window.localStorage.getItem(UPLOAD_FAILED_KEY) ?? '{}') as Record<
      string,
      UploadFailure
    >;
  } catch {
    return {};
  }
}

function writeUploadFailures(map: Record<string, UploadFailure>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(UPLOAD_FAILED_KEY, JSON.stringify(map));
  } catch {
    /* storage full or blocked — the badge just does not appear */
  }
}

export function markUploadFailed(sha256: string, error: string): void {
  const map = readUploadFailures();
  map[sha256] = { error, at: Date.now() };
  writeUploadFailures(map);
  log('[LP Web] Shelf: upload failed, kept on this device', {
    sha256: sha256.slice(0, 12),
    error,
  });
}

export function clearUploadFailed(sha256: string): void {
  const map = readUploadFailures();
  if (!(sha256 in map)) return;
  delete map[sha256];
  writeUploadFailures(map);
}

export function getUploadFailure(sha256: string): UploadFailure | null {
  return readUploadFailures()[sha256] ?? null;
}

/** Every book on this device whose upload stopped, newest first. */
export function listFailedUploads(): Array<{ sha256: string } & UploadFailure> {
  return Object.entries(readUploadFailures())
    .map(([sha256, failure]) => ({ sha256, ...failure }))
    .sort((a, b) => b.at - a.at);
}

/**
 * Books worth (re)uploading: held on this device, **not** on the account's
 * shelf, and not already being retried.
 *
 * This is how a book that was imported before the "Upload failed" state existed
 * (or while the plan refused it) gets another chance: the next open retries it,
 * and the answer tells us what it is — a success puts it on the shelf, a refusal
 * keeps its upgrade message, and anything else marks it *Upload failed* with the
 * retry affordance. A book already on the shelf never appears here, so the pass
 * costs one request per unsynced book at most (SPEC-130 § Import).
 *
 * A book this device **already synced** (`available offline`, which is only set
 * by a successful upload or download) is never a candidate: its absence from the
 * shelf means another device removed it, and SPEC-130's removal is "the server
 * copy for every device, immediate and irreversible" — re-uploading it here would
 * silently undo that. Only a book this device never managed to upload qualifies.
 */
export function bookUploadCandidates(
  localIds: readonly string[],
  shelfShas: Iterable<string>,
  inFlight?: Iterable<string>,
): string[] {
  const onShelf = new Set(shelfShas);
  const busy = new Set(inFlight ?? []);
  const seen = new Set<string>();
  return localIds.filter((id) => {
    if (!id || onShelf.has(id) || busy.has(id) || seen.has(id)) return false;
    if (isAvailableOffline(id)) return false; // synced here once → removed elsewhere
    seen.add(id);
    return true;
  });
}

export interface ShelfQuota {
  count?: number;
  limit: number;
  isPro?: boolean;
}

/** The backend gives authoritative plan information in a quota refusal. */
function quotaFromBody(body: Record<string, unknown>): ShelfQuota | undefined {
  if (body.code !== 'book_limit_reached' || typeof body.limit !== 'number' || !Number.isSafeInteger(body.limit) || body.limit <= 0) return undefined;
  return {
    limit: body.limit,
    ...(typeof body.count === 'number' && Number.isSafeInteger(body.count) && body.count >= 0 ? { count: body.count } : {}),
    ...(typeof body.isPro === 'boolean' ? { isPro: body.isPro } : {}),
  };
}

export class ShelfError extends Error {
  status: number;
  code: string | null;
  quota?: ShelfQuota;
  constructor(message: string, status: number, code: string | null = null, quota?: ShelfQuota) {
    super(message);
    this.status = status;
    this.code = code;
    this.quota = quota;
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
      quotaFromBody(body),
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
  const query = kind ? `?kind=${kind}` : '';
  const body = await shelfJson<ShelfList>(`/books${query}`, { cache: 'no-store' });
  log('[LP Web] Shelf: list', {
    kind: kind ?? 'all',
    items: body.items.length,
    limit: body.limit,
    isPro: body.isPro,
  });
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
    body: JSON.stringify(input),
  });
  log('[LP Web] Shelf: init', {
    kind: input.kind,
    sha256: input.sha256.slice(0, 12),
    duplicate: body.duplicate,
    upload: body.upload,
    count: body.count,
    limit: body.limit,
  });
  return body;
}

/**
 * Upload one file to the SPEC-113 store and then write the shelf row.
 *
 * The store keys objects by `file_id`; here that is the sha256 itself, so a
 * retry writes the same object rather than a second copy. Returns the shelf
 * item. `onProgress` is a 0–1 fraction across hash + parts + complete.
 */
export async function uploadShelfFile(input: {
  kind: ShelfKind;
  sha256: string;
  mime: string;
  bytes: Blob;
  l2: string;
  title?: string;
  fileName?: string;
  bookTitle?: string | null;
  author?: string;
  publicationYear?: number | null;
  pdfPageCount?: number | null;
  ocrMarkdown?: string | null;
  addedAt?: number;
  onProgress?: (fraction: number) => void;
}): Promise<ShelfItem> {
  const { kind, sha256, mime, bytes, onProgress } = input;
  const total = Math.max(1, Math.ceil(bytes.size / SHELF_CHUNK_BYTES));

  for (let index = 0; index < total; index++) {
    const part = bytes.slice(index * SHELF_CHUNK_BYTES, (index + 1) * SHELF_CHUNK_BYTES);
    const params = new URLSearchParams({
      index: String(index),
      total: String(total),
      kind,
      mime,
    });
    // SPEC-113: the part is a multipart `file` part, never a raw body. The gate
    // in front of the production API answers `418` to a raw body containing a
    // NUL byte — every image/EPUB part does — before Flask runs, and the 418
    // carries no CORS header so the browser reports it as a CORS failure
    // (verified 2026-12-09). A raw body worked only in local development.
    const form = new FormData();
    form.append('file', part, `${sha256.slice(0, 12)}.part${index}`);
    const res = await authenticatedFetch(
      `${PYTHON_API_URL}/files/${sha256}/chunk?${params.toString()}`,
      {
        method: 'POST',
        // No Content-Type: the browser must set the multipart boundary.
        body: form,
      },
    );
    if (!res.ok) throw new ShelfError(`part ${index} failed`, res.status);
    onProgress?.(kind === 'ebook'
      ? Math.min(0.99, ((index + 1) * SHELF_CHUNK_BYTES) / bytes.size)
      : ((index + 1) / total) * 0.8);
  }

  const completed = await shelfJson<{ item: ShelfItem }>(`/books/${sha256}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind,
      mime,
      total,
      byteSize: bytes.size,
      l2: input.l2,
      title: input.title ?? '',
      fileName: input.fileName,
      bookTitle: input.bookTitle,
      author: input.author ?? '',
      publicationYear: input.publicationYear, pdfPageCount: input.pdfPageCount,
      ocrMarkdown: input.ocrMarkdown ?? null,
      addedAt: input.addedAt ?? Date.now(),
    }),
  });
  onProgress?.(1);
  log('[LP Web] Shelf: uploaded', {
    kind,
    sha256: sha256.slice(0, 12),
    bytes: bytes.size,
    parts: total,
  });
  return completed.item;
}

/** Stream one shelf file back through Flask. Range-free: whole-file download. */
export async function downloadShelfFile(
  sha256: string,
  kind: ShelfKind,
): Promise<{ bytes: ArrayBuffer; mime: string }> {
  const { url, mime } = await shelfJson<{ url: string; mime: string }>(
    `/books/${sha256}/url?kind=${kind}`,
    { cache: 'no-store' },
  );
  const res = await fetch(`${PYTHON_API_URL}${url}`);
  if (!res.ok) throw new ShelfError(`download failed`, res.status);
  const bytes = await res.arrayBuffer();
  log('[LP Web] Shelf: downloaded', { kind, sha256: sha256.slice(0, 12), bytes: bytes.byteLength });
  return { bytes, mime };
}

/** Signed-URL lifetime is 300 s on the server (SPEC-113); refresh a bit early. */
const SHELF_URL_TTL_MS = 240_000;
const shelfUrlCache = new Map<string, { url: string; expires: number }>();
const shelfUrlPending = new Map<string, Promise<string>>();
const SHELF_URL_MAX = 128;
let shelfPreviewOwner: string | null = null;
let shelfPreviewGeneration = 0;

/** Signed image URLs are private to their authenticated session, even when
 * another account has the same exact image digest. */
export function bindShelfPreviewOwner(owner: string | null) {
  if (shelfPreviewOwner === owner) return;
  shelfPreviewOwner = owner;
  shelfPreviewGeneration++;
  shelfUrlCache.clear();
  shelfUrlPending.clear();
}
export function invalidateShelfFileUrl(owner: string, sha256: string, kind: ShelfKind, expected?: string) {
  const key = `${kind}:${sha256}`;
  if (owner === shelfPreviewOwner && (!expected || shelfUrlCache.get(key)?.url === expected)) shelfUrlCache.delete(key);
}

/**
 * A short-lived, directly loadable URL for a shelf file, for showing an
 * online-only item (a thumbnail) without downloading it into the library.
 *
 * The signed URL carries its own token, so an `<img src>` can use it with no
 * auth header. Nothing is stored on this device by this call: it is display
 * only, and the item stays online-only (SPEC-090 § Online-only images).
 */
export async function shelfFileUrl(sha256: string, kind: ShelfKind, owner = shelfPreviewOwner): Promise<string> {
  if (!owner || owner !== shelfPreviewOwner) throw Error('Shelf preview account changed');
  const key = `${kind}:${sha256}`;
  const hit = shelfUrlCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.url;
  const inFlight = shelfUrlPending.get(key);
  if (inFlight) return inFlight;
  const generation = shelfPreviewGeneration;
  const request = (async () => {
    const { url } = await shelfJson<{ url: string }>(`/books/${sha256}/url?kind=${kind}`, {
      cache: 'no-store',
    });
    if (generation !== shelfPreviewGeneration || owner !== shelfPreviewOwner) throw Error('Shelf preview account changed');
    const full = `${PYTHON_API_URL}${url}`;
    const signedExpiry = Number(new URL(full).searchParams.get('exp'));
    const expires = Math.min(Date.now() + SHELF_URL_TTL_MS, signedExpiry > 0 ? signedExpiry * 1000 - 2000 : Infinity);
    shelfUrlCache.set(key, { url: full, expires });
    while (shelfUrlCache.size > SHELF_URL_MAX) shelfUrlCache.delete(shelfUrlCache.keys().next().value!);
    log('[LP Web] Shelf: display url', { kind, sha256: sha256.slice(0, 12) });
    return full;
  })().finally(() => {
    if (shelfUrlPending.get(key) === request) shelfUrlPending.delete(key);
  });
  shelfUrlPending.set(key, request);
  return request;
}

export async function touchShelfItem(sha256: string, kind: ShelfKind, lastOpenedAt = Date.now()) {
  await shelfJson<{ item: ShelfItem }>(`/books/${sha256}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, lastOpenedAt }),
  }).catch((err) => {
    // Access time only feeds the downgrade rule; never block a read on it.
    log('[LP Web] Shelf: touch failed (ignored)', { sha256: sha256.slice(0, 12), err: String(err) });
  });
}

export async function updateShelfMetadata(
  sha256: string,
  kind: ShelfKind,
  fields: { title?: string; fileName?: string; bookTitle?: string | null; author?: string; publicationYear?: number | null; pdfPageCount?: number | null; ocrMarkdown?: string },
) {
  return shelfJson<{ item: ShelfItem }>(`/books/${sha256}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, ...fields }),
  });
}

/**
 * Remove from the shelf on every device and free the bytes. This is the
 * "delete" action, not "make online only" (which touches this device only).
 */
export async function removeShelfItem(sha256: string, kind: ShelfKind): Promise<void> {
  await shelfJson<{ deleted: boolean }>(`/books/${sha256}?kind=${kind}`, { method: 'DELETE' });
  setAvailableOffline(sha256, false);
  log('[LP Web] Shelf: removed', { kind, sha256: sha256.slice(0, 12) });
}

export async function applyShelfDowngrade(): Promise<{ removed: ShelfItem[]; kept: number }> {
  return shelfJson<{ removed: ShelfItem[]; kept: number }>('/books/downgrade', { method: 'POST' });
}

/** A SHA-256 hex digest, chunked so a large EPUB never becomes one string. */
export async function sha256OfBlob(blob: Blob): Promise<string> {
  return bookContentHash(await blob.arrayBuffer());
}


/** The file store returns an absolute, short-lived URL for the JPEG alone. */
export async function bookCoverUrl(fileId: string): Promise<string> {
  const { url } = await shelfJson<{ url: string }>(`/files/${encodeURIComponent(fileId)}/url`, {
    cache: 'no-store',
  });
  return url;
}

export async function uploadBookCover(sha256: string, jpeg: Blob): Promise<void> {
  const form = new FormData();
  form.append('kind', 'ebook_cover');
  form.append('fileId', `cover_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  form.append('ownerType', 'book');
  form.append('ownerId', sha256);
  form.append('slot', 'cover');
  form.append('file', jpeg, 'cover.jpg');
  await shelfJson('/files', { method: 'POST', body: form });
}
