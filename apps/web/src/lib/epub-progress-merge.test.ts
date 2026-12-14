/**
 * The cross-device progress merge must never strand the bookshelf (SPEC-065
 * § Web implementation).
 *
 * Regression: `mergeRemoteProgress` parsed every adopted record with epubjs to
 * resolve the portable position. A PDF lives on the same shelf, and epubjs's
 * `book.opened` never settles for non-zip input, so a remote row for a PDF made
 * `refreshBooks()` await forever — the reader spun on `/[l1]/[l2]/epub`, and a
 * book imported while that row existed only appeared after a reload.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PortableEpubLocation } from '@langplayer/utils';
import {
  isPdfBytes,
  isPdfRecord,
  resolveRemoteLocation,
  withTimeout,
  PROGRESS_RESOLVE_TIMEOUT_MS,
} from './epub-progress-merge';
import type { StoredEpub } from './epub-store';

vi.mock('@/lib/epub-store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/epub-store')>();
  return { ...actual, loadEpub: vi.fn() };
});

const { loadEpub } = await import('@/lib/epub-store');
const mockedLoadEpub = vi.mocked(loadEpub);

/** A stored record with only the fields the merge reads varied. */
function record(over: Partial<StoredEpub['meta']> = {}, bytes?: ArrayBuffer): StoredEpub {
  return {
    id: 'x',
    data: bytes ?? new ArrayBuffer(8),
    meta: {
      id: 'x',
      fileName: 'book.epub',
      fileSize: 8,
      format: 'epub',
      language: 'es',
      coverUrl: null,
      lastLocation: null,
      locationFormatVersion: 1,
      lastChapterHref: null,
      lastChapterTitle: null,
      lastAnchor: null,
      lastAnchorOffset: 0,
      totalChars: 0,
      readChars: 0,
      lastReadAt: 0,
      addedAt: 0,
      ...over,
    },
  };
}

const pdfBytes = (): ArrayBuffer =>
  new TextEncoder().encode('%PDF-1.4\n%%EOF').buffer as ArrayBuffer;

const portable: PortableEpubLocation = {
  formatVersion: 1,
  spineIndex: 0,
  blockIndex: 1,
  offset: 0,
  chapterHref: null,
  chapterLabel: null,
  blockTextHash: null,
};

beforeEach(() => {
  mockedLoadEpub.mockReset();
});

describe('isPdfRecord', () => {
  it('recognizes a PDF by format, by the %PDF- header, and by a .pdf name', () => {
    expect(isPdfRecord(record({ format: 'pdf' }))).toBe(true);
    // A shelf download can name a PDF `.epub` (the mime came from the uploader).
    expect(isPdfRecord(record({ fileName: 'book.epub' }, pdfBytes()))).toBe(true);
    expect(isPdfRecord(record({ fileName: 'Scan.PDF' }))).toBe(true);
  });

  it('does not mistake an EPUB record for a PDF', () => {
    expect(isPdfRecord(record())).toBe(false);
    expect(isPdfBytes(new ArrayBuffer(4))).toBe(false);
  });
});

describe('resolveRemoteLocation', () => {
  it('never hands a PDF record to the parser, and settles', async () => {
    mockedLoadEpub.mockResolvedValue(record({ format: 'pdf', fileName: 'book.pdf' }, pdfBytes()));
    // The assertion that matters is that this settles at all: parsing the PDF
    // left `EpubBook.open()` pending forever.
    await expect(
      Promise.race([
        resolveRemoteLocation('b'.repeat(64), portable),
        new Promise((_resolve, reject) =>
          setTimeout(() => reject(new Error('resolve hung on a PDF record')), 1000),
        ),
      ]),
    ).resolves.toBeNull();
  });

  it('keeps the local position when the record is gone', async () => {
    mockedLoadEpub.mockResolvedValue(null);
    await expect(resolveRemoteLocation('c'.repeat(64), portable)).resolves.toBeNull();
  });
});

describe('withTimeout', () => {
  it('rejects a step that never settles, so the shelf can render', async () => {
    await expect(withTimeout(new Promise<never>(() => {}), 20, 'parse')).rejects.toThrow(
      /timed out after 20ms/,
    );
  });

  it('passes the value through, and the failure unchanged', async () => {
    await expect(withTimeout(Promise.resolve('ok'), PROGRESS_RESOLVE_TIMEOUT_MS, 'parse')).resolves.toBe('ok');
    await expect(withTimeout(Promise.reject(new Error('boom')), PROGRESS_RESOLVE_TIMEOUT_MS, 'parse')).rejects.toThrow('boom');
  });
});
