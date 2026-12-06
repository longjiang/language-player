import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * Per-device shelf availability (SPEC-130).
 *
 * The green check and the online-only cards are both read from this map, so two
 * properties matter:
 *
 * - a corrupt or unreadable stored value must degrade to "nothing is available
 *   offline" (an extra cloud card) rather than throw into the shelf render;
 * - a `false` change must DELETE the key, because "absent = online only" is the
 *   encoding — storing `false` would work by accident and break the sparse
 *   shape web shares the same map layout with.
 */

const store = new Map<string, string>();
let readFailure: Error | null = null;
let writeFailure: Error | null = null;
const writes: string[] = [];

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => {
      if (readFailure) throw readFailure;
      return store.get(key) ?? null;
    },
    setItem: async (key: string, value: string) => {
      if (writeFailure) throw writeFailure;
      writes.push(value);
      store.set(key, value);
    },
    removeItem: async (key: string) => {
      store.delete(key);
    },
  },
}));

vi.mock('@/lib/logger', () => ({
  log: () => {},
  logwarn: () => {},
  logerr: () => {},
}));

import {
  applyAvailability,
  availabilityFromRaw,
  cachedAvailability,
  isAvailableOffline,
  loadAvailability,
  replaceAvailability,
  resetAvailabilityCache,
  setAvailableOffline,
} from './shelf-availability';

const AVAILABILITY_KEY = 'lp-book-availability';

describe('availabilityFromRaw', () => {
  it('accepts only true entries', () => {
    expect(availabilityFromRaw('{"a":true,"b":false,"c":1}')).toEqual({ a: true });
  });

  it('treats absent, empty and corrupt values as an empty map', () => {
    expect(availabilityFromRaw(null)).toEqual({});
    expect(availabilityFromRaw('')).toEqual({});
    expect(availabilityFromRaw('not json')).toEqual({});
    expect(availabilityFromRaw('[true]')).toEqual({});
    expect(availabilityFromRaw('"x"')).toEqual({});
  });
});

describe('applyAvailability', () => {
  it('adds and deletes without mutating the input', () => {
    const first = applyAvailability({}, 'sha1', true);
    expect(first).toEqual({ sha1: true });
    const second = applyAvailability(first, 'sha1', false);
    expect(second).toEqual({});
    // The caller's map (which may be React state) is untouched.
    expect(first).toEqual({ sha1: true });
  });
});

describe('storage round-trip', () => {
  beforeEach(() => {
    store.clear();
    writes.length = 0;
    readFailure = null;
    writeFailure = null;
    resetAvailabilityCache();
  });

  it('loads an empty map when nothing is stored', async () => {
    expect(await loadAvailability()).toEqual({});
    expect(isAvailableOffline('sha1')).toBe(false);
  });

  it('persists a mark and reads it back', async () => {
    await setAvailableOffline('sha1', true);
    expect(store.get(AVAILABILITY_KEY)).toBe('{"sha1":true}');
    // The synchronous cache answers immediately, which is what a render needs.
    expect(isAvailableOffline('sha1')).toBe(true);
    expect(cachedAvailability()).toEqual({ sha1: true });

    resetAvailabilityCache();
    expect(isAvailableOffline('sha1')).toBe(false);
    expect(await loadAvailability()).toEqual({ sha1: true });
  });

  it('removes the key when an item becomes online only', async () => {
    await setAvailableOffline('sha1', true);
    await setAvailableOffline('sha1', false);
    expect(store.get(AVAILABILITY_KEY)).toBe('{}');
    expect(isAvailableOffline('sha1')).toBe(false);
  });

  it('keeps two entries when their writes overlap', async () => {
    await Promise.all([
      setAvailableOffline('sha1', true),
      setAvailableOffline('sha2', true),
    ]);
    expect(await loadAvailability()).toEqual({ sha1: true, sha2: true });
  });

  it('ignores an empty sha256', async () => {
    await setAvailableOffline('', true);
    expect(writes).toEqual([]);
  });

  it('degrades to an empty map when storage cannot be read', async () => {
    readFailure = new Error('storage unavailable');
    expect(await loadAvailability()).toEqual({});
    expect(isAvailableOffline('sha1')).toBe(false);
  });

  it('still answers from the cache when the write fails', async () => {
    writeFailure = new Error('disk full');
    await setAvailableOffline('sha1', true);
    // The user just downloaded the bytes, so this session must show them as
    // available even though the mark did not persist.
    expect(isAvailableOffline('sha1')).toBe(true);
  });

  it('replaces the whole map (after a bulk import)', async () => {
    await replaceAvailability({ sha1: true, sha2: true });
    expect(await loadAvailability()).toEqual({ sha1: true, sha2: true });
    await replaceAvailability({});
    expect(await loadAvailability()).toEqual({});
  });
});
