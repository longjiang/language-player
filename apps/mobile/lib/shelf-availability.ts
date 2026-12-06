/**
 * Per-device shelf availability (SPEC-130 § States of a shelf item).
 *
 * A small map from sha256 to "this device holds the bytes". It is **device
 * state, never synced**: the green check means "you can open this without a
 * network", which only this device can know. Web keeps the same map in
 * `localStorage` under the same key; mobile keeps it in AsyncStorage, so the
 * two platforms stay independent per device (which is the point).
 *
 * An absent entry means online only, so the map is written as a sparse
 * `{ [sha256]: true }` object and a false answer deletes the key rather than
 * storing `false`.
 *
 * Reads are served from an in-memory cache when one has been loaded: the shelf
 * renders on every remote/list update and `isOffline` is called per card, so a
 * storage round-trip per render would be wasteful (and AsyncStorage is async,
 * while the check has to answer synchronously during render).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { log } from '@/lib/logger';

/** sha256 → true when this device holds the bytes. Absent = online only. */
export type AvailabilityMap = Record<string, boolean>;

const AVAILABILITY_KEY = 'lp-book-availability';

/** Last map read from / written to storage; null until something loads it. */
let cache: AvailabilityMap | null = null;

/** Serializes the whole read-modify-write, not just the storage write: two
 *  overlapping changes (a download finishing while another is marked) would
 *  otherwise each build their next map from the same stale cache and one
 *  entry would be dropped. */
let opChain: Promise<unknown> = Promise.resolve();

function serialize<T>(run: () => Promise<T>): Promise<T> {
  const next = opChain.then(run, run);
  opChain = next.catch(() => {});
  return next;
}

/** Write one map to storage. Never throws: a failed write only means the check
 *  is stale after a restart, and the in-memory cache is already correct. */
async function writeStorage(map: AvailabilityMap): Promise<void> {
  try {
    await AsyncStorage.setItem(AVAILABILITY_KEY, JSON.stringify(map));
  } catch (err) {
    log(`[LP Mobile] Shelf: could not persist availability (${(err as Error)?.message ?? err})`);
  }
}

/**
 * Mark one item as available offline (or drop the mark) on this device.
 *
 * The cache is updated synchronously inside the queued operation — the caller
 * has just downloaded or removed the bytes and re-renders immediately — while
 * the storage write runs behind it.
 */
export function setAvailableOffline(sha256: string, available: boolean): Promise<void> {
  if (!sha256) return Promise.resolve();
  return serialize(async () => {
    const current = cache ?? (await loadAvailability());
    const next = applyAvailability(current, sha256, available);
    cache = next;
    log(`[LP Mobile] Shelf: availability ${available} for ${sha256.slice(0, 12)}`);
    await writeStorage(next);
  });
}

/** Replace the whole cached map (used after a bulk import or a first sync). */
export function replaceAvailability(map: AvailabilityMap): Promise<void> {
  return serialize(async () => {
    cache = { ...map };
    await writeStorage(cache);
  });
}

/**
 * Parse the stored value into a map.
 *
 * Anything that is not a plain object is treated as empty rather than thrown:
 * this is derived, device-local state that is safe to rebuild, and a corrupt
 * value must not break the shelf. Only `true` counts — a stored `false` is
 * meaningless (absent is the encoding) and is ignored.
 */
export function availabilityFromRaw(raw: string | null | undefined): AvailabilityMap {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const map: AvailabilityMap = {};
  for (const [sha256, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (value === true) map[sha256] = true;
  }
  return map;
}

/** The map as it will be persisted after setting one entry (pure). */
export function applyAvailability(
  map: AvailabilityMap,
  sha256: string,
  available: boolean,
): AvailabilityMap {
  const next: AvailabilityMap = { ...map };
  if (available) next[sha256] = true;
  else delete next[sha256];
  return next;
}

/** The cached map, or `{}` before anything has been loaded. Synchronous, so a
 *  card can ask during render. */
export function cachedAvailability(): AvailabilityMap {
  return cache ?? {};
}

/** True when this device holds the bytes for `sha256` (synchronous, cached). */
export function isAvailableOffline(sha256: string): boolean {
  return cachedAvailability()[sha256] === true;
}

/** Read the map from storage into the cache and return it. A storage failure
 *  logs and yields an empty map — the shelf then shows everything as online
 *  only, which is a cosmetic loss rather than a broken screen. */
export async function loadAvailability(): Promise<AvailabilityMap> {
  try {
    cache = availabilityFromRaw(await AsyncStorage.getItem(AVAILABILITY_KEY));
  } catch (err) {
    // Not fatal: the map is derived state and is rebuilt on the next write.
    log(`[LP Mobile] Shelf: could not read availability (${(err as Error)?.message ?? err})`);
    cache = {};
  }
  return cache;
}

/** Test seam: forget the in-memory cache so a fresh read hits storage. */
export function resetAvailabilityCache(): void {
  cache = null;
}
