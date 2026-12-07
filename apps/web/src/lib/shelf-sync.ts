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

import { PYTHON_API_URL } from '@/lib/api-url';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { log } from '@/lib/logger';
import type { ShelfItem, ShelfKind } from '@langplayer/shared';

/** 4 MiB, matching SPEC-113's part size and the server's `CHUNK_SIZE`. */
export const SHELF_CHUNK_BYTES = 4 * 1024 * 1024;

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

export class ShelfError extends Error {
  status: number;
  code: string | null;
  constructor(message: string, status: number, code: string | null = null) {
    super(message);
    this.status = status;
    this.code = code;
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
  author?: string;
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
    const res = await authenticatedFetch(
      `${PYTHON_API_URL}/files/${sha256}/chunk?${params.toString()}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: part,
      },
    );
    if (!res.ok) throw new ShelfError(`part ${index} failed`, res.status);
    onProgress?.(((index + 1) / total) * 0.8);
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
      author: input.author ?? '',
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
  fields: { title?: string; author?: string; ocrMarkdown?: string },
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
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buffer = await blob.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Non-secure context: the library's own id is the fallback (see epub-store).
  return `fn-${blob.size}`;
}

/**
 * Shelf images this device does not hold yet, for the image reader's sidebar
 * (SPEC-130). The reader *is* the images' shelf, so an item uploaded elsewhere
 * has to be reachable here; anything already in the local gallery — matched by
 * its shelf key — is not repeated as a cloud card.
 *
 * An item with no language shows everywhere, the same rule the book shelf uses
 * for an untagged book.
 */
export function remoteImagesForLanguage(
  items: ShelfItemLike[],
  localKeys: Iterable<string>,
  l2: string,
): ShelfItemLike[] {
  const local = new Set(localKeys);
  return items.filter(
    (item) => item.kind === 'image' && (item.l2 === l2 || !item.l2) && !local.has(item.sha256),
  );
}

/** The fields the rule above reads — kept narrow so it stays testable. */
export interface ShelfItemLike {
  kind: string;
  sha256: string;
  l2: string;
}

/**
 * Whether the image reader has anything to show: local images, or shelf images
 * this device could download (SPEC-130).
 *
 * A gate that tests only the local count hides the cloud cards on exactly the
 * device that needs them — a fresh one. The book shelf made the same mistake
 * with its empty state, so the rule is one function both can point at.
 */
export function shelfSurfaceHasContent(localCount: number, remoteCount: number): boolean {
  return localCount + remoteCount > 0;
}
