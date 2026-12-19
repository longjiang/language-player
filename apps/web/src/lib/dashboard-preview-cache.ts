'use client';

import { DASHBOARD_PREVIEW_CACHE_MAX_BYTES, DASHBOARD_PREVIEW_CACHE_MAX_SCOPES } from '@langplayer/shared';

/** Disk-only preview data: no signed URLs, tokens, library files or media recordings. */
const SNAPSHOT_PREFIX = 'lp:dashboard-preview:v1:';
const OWNER_KEY = `${SNAPSHOT_PREFIX}owner`;
const PAIRS_KEY = `${SNAPSHOT_PREFIX}pairs`;
const DATABASE = 'lp-dashboard-preview-v1';
const MAX_SNAPSHOT_BYTES = 8 * 1024;
const MAX_IMAGE_BYTES = 256 * 1024;
const MAX_IMAGE_EDGE = 480;
const MAX_CONCURRENT_IMAGE_READS = 4;
const RASTER_MIME = /^image\/(?:jpe?g|png|webp|avif|gif)$/i;

export interface DashboardCacheLease {
  readonly owner: string | null;
  readonly stamp: string;
}

interface PreviewImageRow {
  key: string;
  scope: string;
  stamp: string;
  size: number;
  usedAt: number;
}

let lease: DashboardCacheLease | null = null;
let queue: Promise<unknown> = Promise.resolve();
let imageRequests = 0;
const imageWaiters: Array<() => void> = [];
// The opened web app may keep already-loaded Notes previews between dashboard
// visits, but no note title or excerpt is written to localStorage or IndexedDB.
const memoryPages = new Map<string, { feed: string; cards: unknown[] }>();
const subscribers = new Set<() => void>();

function emitLease(next: DashboardCacheLease | null) {
  if (lease === next) return;
  if (lease?.stamp !== next?.stamp) memoryPages.clear();
  lease = next;
  for (const subscriber of subscribers) subscriber();
}

export function getDashboardPreviewLease(): DashboardCacheLease | null { return lease; }

export function subscribeDashboardPreviewLease(change: () => void): () => void {
  subscribers.add(change);
  const onStorage = (event: StorageEvent) => {
    if ((event.key == null || event.key === OWNER_KEY) && !isDashboardPreviewLeaseActive(lease)) {
      emitLease(null);
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    subscribers.delete(change);
    window.removeEventListener('storage', onStorage);
  };
}

function readSharedLease(): DashboardCacheLease | null {
  try {
    const raw = JSON.parse(localStorage.getItem(OWNER_KEY) ?? 'null');
    return raw && (typeof raw.owner === 'string' || raw.owner === null) && typeof raw.stamp === 'string'
      ? raw as DashboardCacheLease : null;
  } catch { return null; }
}

export function isDashboardPreviewLeaseActive(candidate: DashboardCacheLease | null): candidate is DashboardCacheLease {
  return !!candidate && candidate.stamp === lease?.stamp && candidate.stamp === readSharedLease()?.stamp;
}

/** Called once the auth session resolves, not for an in-flight auth transition. */
export function bindDashboardPreviewOwner(owner: string | null): void {
  const current = readSharedLease();
  if (current?.owner === owner) {
    if (current.stamp !== lease?.stamp) {
      emitLease(current);
      void pruneImages();
    }
    return;
  }
  clearDashboardPreviews();
  try {
    const next = { owner, stamp: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}` };
    localStorage.setItem(OWNER_KEY, JSON.stringify(next));
    emitLease(next);
  } catch { /* browser storage is unavailable */ }
}

/** Synchronously invalidate every in-flight lease before clearing disk. */
export function clearDashboardPreviews(): void {
  emitLease(null);
  try {
    localStorage.removeItem(OWNER_KEY);
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith(SNAPSHOT_PREFIX)) localStorage.removeItem(key);
    }
  } catch { /* private mode / storage disabled */ }
  // A redirect may interrupt this cleanup; the next bind also prunes rows from
  // old session stamps. An intervening new account is protected by its stamp.
  void pruneImages();
}

function pairEntries(): string[] {
  try {
    const pairs: unknown = JSON.parse(localStorage.getItem(PAIRS_KEY) ?? '[]');
    return Array.isArray(pairs) ? pairs.filter((pair): pair is string => typeof pair === 'string') : [];
  } catch { return []; }
}

function pairPrefix(scope: string): string {
  return `${SNAPSHOT_PREFIX}cards:${encodeURIComponent(scope)}:`;
}

function touchPair(scope: string, candidate: DashboardCacheLease): boolean {
  if (!isDashboardPreviewLeaseActive(candidate)) return false;
  try {
    const pairs = [scope, ...pairEntries().filter((pair) => pair !== scope)];
    const evicted = pairs.slice(DASHBOARD_PREVIEW_CACHE_MAX_SCOPES);
    localStorage.setItem(PAIRS_KEY, JSON.stringify(pairs.slice(0, DASHBOARD_PREVIEW_CACHE_MAX_SCOPES)));
    if (evicted.length) {
      const prefixes = evicted.map(pairPrefix);
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && prefixes.some((prefix) => key.startsWith(prefix))) localStorage.removeItem(key);
      }
      void pruneImages();
    }
    return true;
  } catch { return false; }
}

export function readDashboardCards<T>(candidate: DashboardCacheLease, scope: string, widget: string, feed: string): T[] | null {
  if (!isDashboardPreviewLeaseActive(candidate)) return null;
  try {
    const raw = localStorage.getItem(pairPrefix(scope) + widget);
    const item = raw && new TextEncoder().encode(raw).byteLength <= MAX_SNAPSHOT_BYTES ? JSON.parse(raw) : null;
    if (!item || item.feed !== feed || !Array.isArray(item.cards)) return null;
    touchPair(scope, candidate);
    return item.cards;
  } catch { return null; }
}

export function readDashboardMemoryPage<T>(
  candidate: DashboardCacheLease, scope: string, widget: string, feed: string,
): T[] | null {
  if (!isDashboardPreviewLeaseActive(candidate)) return null;
  const key = JSON.stringify([scope, widget]);
  const entry = memoryPages.get(key);
  if (!entry || entry.feed !== feed) return null;
  memoryPages.delete(key);
  memoryPages.set(key, entry);
  return entry.cards as T[];
}

export function writeDashboardMemoryPage<T>(
  candidate: DashboardCacheLease, scope: string, widget: string, feed: string, cards: T[],
): void {
  if (!isDashboardPreviewLeaseActive(candidate)) return;
  const key = JSON.stringify([scope, widget]);
  memoryPages.delete(key);
  memoryPages.set(key, { feed, cards });
  // Notes is the only memory-only widget; do not retain more than eight pairs.
  const oldest = memoryPages.keys().next();
  if (memoryPages.size > DASHBOARD_PREVIEW_CACHE_MAX_SCOPES && !oldest.done) memoryPages.delete(oldest.value);
}

/** Only the latest successful first page per widget + pair, including a true empty page. */
export function writeDashboardCards<T>(
  candidate: DashboardCacheLease, scope: string, widget: string, feed: string, cards: readonly T[],
): void {
  if (!touchPair(scope, candidate)) return;
  try {
    const raw = JSON.stringify({ feed, cards });
    if (new TextEncoder().encode(raw).byteLength <= MAX_SNAPSHOT_BYTES) localStorage.setItem(pairPrefix(scope) + widget, raw);
  } catch { /* a live reply always wins even if its cache write fails */ }
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('IndexedDB unavailable')); return; }
    const req = indexedDB.open(DATABASE, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('bytes');
      req.result.createObjectStore('index', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Preview cache is busy'));
  });
}

function operation<T>(run: (db: IDBDatabase) => Promise<T>): Promise<T | null> {
  const task = queue.then(async () => {
    const db = await openDB();
    try { return await run(db); } finally { db.close(); }
  }).catch(() => null);
  queue = task;
  return task;
}

function value<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** Read metadata only. Mutate inside IDB's success callback so the transaction
 * stays active on browsers that close it before Promise continuations. */
function enforceImageBudget(tx: IDBTransaction): void {
  const index = tx.objectStore('index');
  const bytes = tx.objectStore('bytes');
  const request: IDBRequest<PreviewImageRow[]> = index.getAll();
  request.onsuccess = () => {
    const pairs = new Set(pairEntries());
    const stamp = readSharedLease()?.stamp;
    let total = 0;
    for (const row of request.result.sort((a, b) => b.usedAt - a.usedAt)) {
      if (row.stamp !== stamp || !pairs.has(row.scope) || total + row.size > DASHBOARD_PREVIEW_CACHE_MAX_BYTES) {
        index.delete(row.key);
        bytes.delete(row.key);
      } else total += row.size;
    }
  };
}

function pruneImages(): Promise<void | null> {
  return operation(async (db) => {
    const tx = db.transaction(['bytes', 'index'], 'readwrite');
    enforceImageBudget(tx);
    await done(tx);
  });
}

function imageKey(candidate: DashboardCacheLease, scope: string, id: string): string {
  return JSON.stringify([candidate.stamp, scope, id]);
}

export function readDashboardImage(
  candidate: DashboardCacheLease, scope: string, id: string,
): Promise<Blob | null> {
  if (!isDashboardPreviewLeaseActive(candidate)) return Promise.resolve(null);
  return operation(async (db) => {
    if (!isDashboardPreviewLeaseActive(candidate)) return null;
    const key = imageKey(candidate, scope, id);
    const tx = db.transaction(['bytes', 'index'], 'readwrite');
    const complete = done(tx);
    const index = tx.objectStore('index');
    const info: IDBRequest<PreviewImageRow | undefined> = index.get(key);
    info.onsuccess = () => {
      if (info.result && isDashboardPreviewLeaseActive(candidate)) {
        index.put({ ...info.result, usedAt: Date.now() });
      }
    };
    const [blob] = await Promise.all([
      value<Blob | undefined>(tx.objectStore('bytes').get(key)),
      complete,
    ]);
    return isDashboardPreviewLeaseActive(candidate) ? blob ?? null : null;
  });
}

async function readableSmallImage(response: Response): Promise<Blob | null> {
  const mime = response.headers.get('Content-Type')?.split(';', 1)[0]?.trim() ?? '';
  if (!response.ok || response.type === 'opaque' || !RASTER_MIME.test(mime) ||
      Number(response.headers.get('Content-Length')) > MAX_IMAGE_BYTES || !response.body) {
    void response.body?.cancel().catch(() => {});
    return null;
  }
  const reader = response.body.getReader();
  const pieces: ArrayBuffer[] = [];
  let size = 0;
  while (true) {
    const result = await reader.read();
    if (result.done) break;
    size += result.value.byteLength;
    if (size > MAX_IMAGE_BYTES) {
      await reader.cancel();
      return null;
    }
    const piece = new ArrayBuffer(result.value.byteLength);
    new Uint8Array(piece).set(result.value);
    pieces.push(piece);
  }
  return size > 0 ? new Blob(pieces, { type: mime }) : null;
}

/** Reduce readable source bytes to a display-size preview, not a media download. */
async function displaySizeImage(source: Blob): Promise<Blob | null> {
  if (typeof createImageBitmap !== 'function') return null;
  const bitmap = await createImageBitmap(source);
  try {
    const edge = Math.max(bitmap.width, bitmap.height);
    if (edge <= MAX_IMAGE_EDGE && source.type !== 'image/gif') return source;
    const scale = Math.min(1, MAX_IMAGE_EDGE / edge);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.84));
    return blob && blob.size <= MAX_IMAGE_BYTES ? blob : null;
  } finally { bitmap.close(); }
}

/** A cache miss is best effort. Never fetch an opaque response via a proxy. */
export async function rememberDashboardImage(
  candidate: DashboardCacheLease, scope: string, id: string, src: string, signal: AbortSignal,
): Promise<void> {
  if (!isDashboardPreviewLeaseActive(candidate) || signal.aborted) return;
  if (await readDashboardImage(candidate, scope, id)) return;
  // The dashboard mounts several widgets together. Queue at most one small
  // wave of visible requests instead of dropping everything after tile four.
  if (imageRequests >= MAX_CONCURRENT_IMAGE_READS) {
    if (imageWaiters.length >= 32) return;
    await new Promise<void>(resolve => imageWaiters.push(resolve));
  } else {
    imageRequests += 1;
  }
  try {
    if (!isDashboardPreviewLeaseActive(candidate) || signal.aborted) return;
    const url = new URL(src, window.location.href);
    if (!/^https?:$/.test(url.protocol)) return;
    const source = await readableSmallImage(await fetch(url, {
      credentials: 'same-origin', mode: 'cors', cache: 'force-cache', signal,
    }));
    if (!source || signal.aborted || !isDashboardPreviewLeaseActive(candidate)) return;
    const blob = await displaySizeImage(source);
    if (!blob || signal.aborted || !isDashboardPreviewLeaseActive(candidate) || !touchPair(scope, candidate)) return;
    await operation(async (db) => {
      if (!isDashboardPreviewLeaseActive(candidate) || signal.aborted || !pairEntries().includes(scope)) return;
      const key = imageKey(candidate, scope, id);
      const tx = db.transaction(['bytes', 'index'], 'readwrite');
      tx.objectStore('bytes').put(blob, key);
      tx.objectStore('index').put({ key, scope, stamp: candidate.stamp, size: blob.size, usedAt: Date.now() } satisfies PreviewImageRow);
      enforceImageBudget(tx);
      await done(tx);
    });
  } catch { /* No CORS/storage access? Keep the normal image or its fallback. */ }
  finally {
    const next = imageWaiters.shift();
    if (next) next();
    else imageRequests -= 1;
  }
}
