import { describe, it, expect, vi } from 'vitest';

/**
 * SPEC-065 § Conflict Semantics — how a pulled `epub_book` row maps onto local
 * metadata.
 *
 * The load-bearing rule: `readChars` is never taken raw from another device,
 * because web and mobile can compute different `totalChars` for the same book.
 * `progress` is the portable quantity and is applied to the LOCAL total.
 */

vi.mock('@/lib/logger', () => ({ log: () => {}, logwarn: () => {}, logerr: () => {} }));

import { pdfLocation, progressFraction } from '@langplayer/utils';
import {
  EMPTY_PORTABLE_LOCATION,
  isPortableLocation,
  patchFromPayload,
  progressFieldsFromPayload,
} from './epub-sync-merge';
import type { EpubMeta } from './epub-store';

function meta(overrides: Partial<EpubMeta> = {}): EpubMeta {
  return {
    id: 'botchan.epub',
    bookId: 'a'.repeat(64),
    fileName: 'botchan.epub',
    fileSize: 1000,
    language: 'ja',
    coverUrl: null,
    title: '坊っちゃん',
    author: '夏目漱石',
    lastLocation: null,
    totalChars: 1000,
    readChars: 100,
    lastReadAt: 1000,
    addedAt: 500,
    ...overrides,
  };
}

describe('epub_book payload/merge helpers', () => {
  it('adopts page 43 without losing a local page to legacy or malformed rows', () => {
    const book = meta({ format: 'pdf', pdfPage: 12 });
    const merge = (location: unknown) => patchFromPayload(book, { location }, 2000);
    expect(merge(pdfLocation(43))?.pdfPage).toBe(43);
    for (const location of [EMPTY_PORTABLE_LOCATION, pdfLocation(-1), pdfLocation(1.5)]) {
      expect(merge(location)?.pdfPage).toBeUndefined();
    }
  });

  it('computes progress from local char counts', () => {
    // The payload's `progress` comes from the shared helper (same maths as web).
    expect(progressFraction(500, 1000)).toBe(0.5);
    expect(progressFraction(0, 0)).toBe(0);
    expect(progressFraction(2000, 1000)).toBe(1); // clamped
  });

  it('recognizes the portable location shape only', () => {
    expect(isPortableLocation(EMPTY_PORTABLE_LOCATION)).toBe(true);
    expect(isPortableLocation(null)).toBe(false);
    expect(isPortableLocation({ formatVersion: 2, spineIndex: 0, blockIndex: 0, offset: 0 })).toBe(false);
    expect(isPortableLocation({ formatVersion: 1 })).toBe(false);
  });

  it('applies remote progress to the LOCAL totalChars instead of trusting remote readChars', () => {
    // The other device measured the book as 2000 chars; this device has 1000.
    const { readChars, location } = progressFieldsFromPayload(
      {
        progress: 0.5,
        readChars: 1000, // half of the remote total
        location: { formatVersion: 1, spineIndex: 2, blockIndex: 3, offset: 0 },
      },
      1000,
    );
    expect(readChars).toBe(500); // 0.5 of the LOCAL total, not 1000
    expect(location).toMatchObject({ spineIndex: 2, blockIndex: 3 });
  });

  it('uses the remote readChars only while the local book is unmeasured', () => {
    const { readChars } = progressFieldsFromPayload({ readChars: 300, progress: 0 }, 0);
    expect(readChars).toBe(300);
  });

  it('ignores a location that is not the portable shape', () => {
    expect(progressFieldsFromPayload({ location: 'OEBPS/text2.xhtml#c3' }, 1000).location).toBeNull();
  });

  it('writes the winning row into local metadata', () => {
    const patch = patchFromPayload(
      meta({ readChars: 100, totalChars: 1000 }),
      {
        progress: 0.4,
        location: { formatVersion: 1, spineIndex: 1, blockIndex: 2, offset: 0, chapterHref: 'a.xhtml', chapterLabel: '二', blockTextHash: 'abc12345' },
        lastReadAt: 2000,
        title: '坊っちゃん (改訂)',
      },
      1500,
    );
    expect(patch).toMatchObject({
      syncUpdatedAt: 1500,
      readChars: 400,
      lastReadAt: 2000,
      title: '坊っちゃん (改訂)',
    });
    expect(patch?.syncLocation).toMatchObject({ spineIndex: 1, blockIndex: 2 });
    // The local identity is untouched: the file name and id stay this device's.
    expect(patch?.fileName).toBeUndefined();
    expect(patch?.id).toBeUndefined();
  });

  it('never rewinds local progress to zero from a fresh-but-older row', () => {
    const patch = patchFromPayload(
      meta({ readChars: 800, totalChars: 1000 }),
      { progress: 0, readChars: 0 },
      1500,
    );
    // `readChars` is only written when the remote row has progress or the local
    // book has none — an empty row cannot erase read progress.
    expect(patch?.readChars).toBeUndefined();
  });

  it('does not move lastReadAt backwards', () => {
    const patch = patchFromPayload(meta({ lastReadAt: 5000 }), { lastReadAt: 1000 }, 6000);
    expect(patch?.lastReadAt).toBeUndefined();
  });
});
