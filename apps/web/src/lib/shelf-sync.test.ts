// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  isAvailableOffline,
  remoteImagesForLanguage,
  setAvailableOffline,
  shelfSurfaceHasContent,
  sha256OfBlob,
} from './shelf-sync';

const KEY = 'lp-book-availability';

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  window.localStorage.clear();
});

describe('per-device availability', () => {
  it('is off for an item this device has never held', () => {
    expect(isAvailableOffline('a'.repeat(64))).toBe(false);
  });

  it('records a local copy and clears it when the device drops the copy', () => {
    const sha = 'b'.repeat(64);
    setAvailableOffline(sha, true);
    expect(isAvailableOffline(sha)).toBe(true);
    setAvailableOffline(sha, false);
    expect(isAvailableOffline(sha)).toBe(false);
    expect(window.localStorage.getItem(KEY)).toBe('{}');
  });

  it('keeps availability per device, not per account (the map is local)', () => {
    const sha = 'c'.repeat(64);
    setAvailableOffline(sha, true);
    // A second device has its own storage; this one must not report it as
    // available just because the account's shelf holds it.
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
    expect(stored[sha]).toBe(true);
    expect(Object.keys(stored)).toHaveLength(1);
  });

  it('survives a corrupt stored value instead of throwing', () => {
    window.localStorage.setItem(KEY, 'not json');
    expect(isAvailableOffline('d'.repeat(64))).toBe(false);
  });
});

/** jsdom's Blob has no arrayBuffer(); this stand-in has the parts used here. */
function blobOf(bytes: number[]): Blob {
  const data = new Uint8Array(bytes);
  return {
    size: data.length,
    arrayBuffer: async () => data.buffer,
  } as unknown as Blob;
}

describe('sha256OfBlob', () => {
  it('returns the hex digest the server verifies', async () => {
    const digest = await sha256OfBlob(blobOf([1, 2, 3, 4]));
    // Independently computed SHA-256 of 01 02 03 04.
    expect(digest).toBe('9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a');
  });
});

describe('remoteImagesForLanguage', () => {
  const item = (sha: string, l2: string, kind = 'image') => ({ kind, sha256: sha, l2 });

  it('lists shelf images of this language that the device does not hold', () => {
    const remote = remoteImagesForLanguage(
      [item('a', 'fr'), item('b', 'fr')],
      ['a'],
      'fr',
    );
    expect(remote.map((r) => r.sha256)).toEqual(['b']);
  });

  it('shows an untagged item everywhere, like the book shelf', () => {
    expect(remoteImagesForLanguage([item('c', '')], [], 'fr')).toHaveLength(1);
  });

  it('never lists another language, and never a book', () => {
    const remote = remoteImagesForLanguage(
      [item('d', 'ja'), item('e', 'fr', 'ebook'), item('f', 'fr')],
      [],
      'fr',
    );
    expect(remote.map((r) => r.sha256)).toEqual(['f']);
  });

  it('does not repeat an image this device already has', () => {
    expect(remoteImagesForLanguage([item('g', 'fr')], ['g'], 'fr')).toHaveLength(0);
  });
});

describe('shelfSurfaceHasContent', () => {
  it('counts a shelf image as content, so a fresh device still renders its sidebar', () => {
    expect(shelfSurfaceHasContent(0, 3)).toBe(true);
    expect(shelfSurfaceHasContent(2, 0)).toBe(true);
  });

  it('is empty only when there is nothing anywhere', () => {
    expect(shelfSurfaceHasContent(0, 0)).toBe(false);
  });
});
