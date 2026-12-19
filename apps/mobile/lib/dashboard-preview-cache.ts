import * as FS from 'expo-file-system/legacy';
import { File } from 'expo-file-system';
import { fetch } from 'expo/fetch';
import { getConnectivity } from './connectivity';
import { isOfflineModeEnabled } from './offline-mode';
import {
  DASHBOARD_PREVIEW_CACHE_MAX_BYTES,
  DASHBOARD_PREVIEW_CACHE_MAX_SCOPES,
} from '@langplayer/shared';

const root = FS.cacheDirectory ? `${FS.cacheDirectory}dashboard-previews-v1/` : null;
const PER_IMAGE_MAX = 512 * 1024;
const MAX_FEEDS_PER_PAIR = 12;
const MAX_META_CHARS = 64 * 1024;
type RecordRef = { scope: string; key: string; used: number; images: Record<string, number> };
type Index = { next: number; records: Record<string, RecordRef> };
type Cached<T> = { items: T[]; images: Record<string, string> };
export type PreviewImage = { id: string; url: string | (() => Promise<string>) };

let generation = 0;
let tail: Promise<unknown> = Promise.resolve();
function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const result = tail.then(work, work);
  tail = result.catch(() => undefined);
  return result;
}
const path = (name: string) => root + name;
async function index(): Promise<Index> {
  try {
    const text = await FS.readAsStringAsync(path('index.json'));
    if (text.length > 256 * 1024) throw new Error('Invalid dashboard cache index');
    const raw = JSON.parse(text) as Index;
    if (!Number.isSafeInteger(raw.next) || !raw.records || typeof raw.records !== 'object') throw new Error('Invalid index');
    return { next: raw.next, records: Object.fromEntries(Object.entries(raw.records).filter(([id, row]) =>
      /^[0-9]+$/.test(id) && row && typeof row.scope === 'string' && typeof row.key === 'string' &&
      Number.isFinite(row.used) && row.images && typeof row.images === 'object' &&
      Object.values(row.images).every((size) => Number.isSafeInteger(size) && size > 0 && size <= PER_IMAGE_MAX))) };
  } catch {
    return { next: Date.now(), records: {} };
  }
}
async function putIndex(value: Index) {
  await FS.writeAsStringAsync(path('index.json'), JSON.stringify(value));
}
const rm = (name: string) => FS.deleteAsync(path(name), { idempotent: true }).catch(() => undefined);

/** Synchronously invalidate old tasks, then remove all account/pair data and bytes. */
export function clearDashboardPreviews() {
  generation++;
  return enqueue(async () => {
    if (root) await FS.deleteAsync(root, { idempotent: true });
  });
}
export function dashboardPreviewGeneration() {
  return generation;
}

export function readDashboardPreview<T>(scope: string, key: string): Promise<Cached<T> | undefined> {
  const started = generation;
  return enqueue(async () => {
    if (!root || started !== generation) return undefined;
    const value = await index();
    const found = Object.entries(value.records).find(([, entry]) => entry.scope === scope && entry.key === key);
    if (!found) return undefined;
    const [serial, entry] = found;
    try {
      const items = JSON.parse(await FS.readAsStringAsync(path(`${serial}.json`))) as T[];
      if (started !== generation || !Array.isArray(items)) return undefined;
      entry.used = Date.now();
      await putIndex(value).catch(() => undefined);
      const images = Object.fromEntries(Object.keys(entry.images).map((id) => [id, path(`${serial}/${encodeURIComponent(id)}.img`)]));
      return { items, images };
    } catch {
      return undefined;
    }
  });
}

export async function writeDashboardPreview<T>(
  scope: string,
  key: string,
  items: T[],
  previews: PreviewImage[],
  stillCurrent: () => boolean,
): Promise<void> {
  const started = generation;
  const valid = () => started === generation;
  if (!root || !valid() || !stillCurrent()) return;
  const serialized = JSON.stringify(items);
  if (serialized.length > MAX_META_CHARS) return;
  // Allocate under cache root inside the queue. Downloads stay outside the
  // queue so a slow image never blocks snapshot reads, eviction or logout.
  const serial = await enqueue(async () => {
    if (!valid()) return null;
    if (!(await FS.getInfoAsync(root)).exists) await FS.makeDirectoryAsync(root, { intermediates: true });
    const value = await index();
    const serial = String(Math.max(Date.now(), value.next + 1));
    value.next = Number(serial);
    await FS.makeDirectoryAsync(path(serial), { intermediates: true });
    await putIndex(value);
    return serial;
  });
  if (!serial) return;
  const images: Record<string, number> = Object.create(null);
  try {
    // Publish card metadata first. Fresh connectivity can disappear or image
    // reads can fail independently of a valid feed response.
    await enqueue(async () => {
      if (!valid()) return;
      const value = await index();
      const old = Object.entries(value.records).find(([, entry]) => entry.scope === scope && entry.key === key);
      await FS.writeAsStringAsync(path(`${serial}.json`), serialized);
      if (!valid()) return;
      value.records[serial] = { scope, key, used: Date.now(), images };
      if (old) {
        const [oldSerial] = old;
        if (items.length > 0) {
          // Keep prior successfully downloaded images for IDs whose new
          // preview later fails to download.
          const ids = new Set(previews.map(({ id }) => id));
          for (const [id, size] of Object.entries(old[1].images)) {
            if (!ids.has(id) || !valid()) continue;
            try {
              await FS.moveAsync({
                from: path(`${oldSerial}/${encodeURIComponent(id)}.img`),
                to: path(`${serial}/${encodeURIComponent(id)}.img`),
              });
              images[id] = size;
            } catch { /* Artwork stays optional. */ }
          }
        }
        await evict(value, oldSerial);
      }
      const ordered = () => Object.entries(value.records).sort((a, b) => b[1].used - a[1].used);
      const pairs = [...new Set(ordered().map(([, entry]) => entry.scope))];
      for (const [id, entry] of ordered()) {
        if (pairs.indexOf(entry.scope) >= DASHBOARD_PREVIEW_CACHE_MAX_SCOPES) await evict(value, id);
      }
      for (const [id] of ordered().filter(([, entry]) => entry.scope === scope).slice(MAX_FEEDS_PER_PAIR)) {
        await evict(value, id);
      }
      if (valid()) await putIndex(value);
    });
    const canFetch = () => valid() && !isOfflineModeEnabled() && getConnectivity() !== 'offline';
    for (const { id, url: source } of previews) {
      if (!canFetch()) break;
      if (!id || id in images) continue;
      const file = `${serial}/${encodeURIComponent(id)}.img`;
      try {
        const url = typeof source === 'function' ? await source() : source;
        if (!canFetch() || !/^https?:\/\//i.test(url)) continue;
        const bytes = await readPreviewBytes(url, canFetch);
        if (!bytes) continue;
        await enqueue(async () => {
          const value = await index();
          const row = value.records[serial];
          if (!canFetch() || !row) return;
          const target = new File(path(file));
          target.create({ overwrite: true });
          target.write(bytes);
          row.images[id] = bytes.byteLength;
          const all = Object.entries(value.records).sort((a, b) => a[1].used - b[1].used);
          let total = all.reduce((sum, [, entry]) => sum + Object.values(entry.images).reduce((n, size) => n + size, 0), 0);
          for (const [which, entry] of all) {
            for (const [image, size] of Object.entries(entry.images)) {
              if (total <= DASHBOARD_PREVIEW_CACHE_MAX_BYTES) break;
              await rm(`${which}/${encodeURIComponent(image)}.img`);
              delete entry.images[image];
              total -= size;
            }
          }
          if (valid()) await putIndex(value);
        });
      } catch {
        await rm(file);
      }
    }
  } finally {
    await enqueue(async () => {
      const value = await index();
      if (value.records[serial]) return;
      await rm(serial);
      await rm(`${serial}.json`);
    });
  }
}

async function evict(value: Index, serial: string) {
  delete value.records[serial];
  await rm(serial);
  await rm(`${serial}.json`);
}

async function readPreviewBytes(url: string, current: () => boolean) {
  // Expo Fetch supports streaming on device. Do not download arbitrarily
  // large/binary responses to the sandbox, even transiently.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    const mime = response.headers.get('content-type')?.toLowerCase();
    const length = Number(response.headers.get('content-length'));
    if (!response.ok || !mime?.startsWith('image/') || length > PER_IMAGE_MAX || !response.body || !current()) {
      controller.abort();
      return null;
    }
    const reader = response.body.getReader();
    const buffer = new Uint8Array(PER_IMAGE_MAX);
    let used = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (!current() || (value && used + value.byteLength > PER_IMAGE_MAX)) {
        void reader.cancel().catch(() => undefined);
        controller.abort();
        return null;
      }
      if (done || !value) break;
      buffer.set(value, used);
      used += value.byteLength;
    }
    return used ? buffer.subarray(0, used) : null;
  } finally {
    clearTimeout(timeout);
  }
}
