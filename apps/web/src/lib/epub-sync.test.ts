import { pdfLocation, pdfResumePage } from '@langplayer/utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  portableFromRow,
  toPortableLocation,
  flushProgress,
  queueProgress,
  fetchProgress,
  PROGRESS_PULL_TIMEOUT_MS,
} from './epub-sync';

// The sync client is a thin wrapper over fetch + a debounce; these tests pin the
// two things that can silently break the feature: the portable payload shape and
// the coalescing/flush behaviour.
const calls: { url: string; body: unknown }[] = [];

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify({ applied: true }), { status: 200 });
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const payload = (overrides: Record<string, unknown> = {}) => ({
  bookId: 'a'.repeat(64),
  l2: 'ja',
  title: 'book',
  author: '',
  fileName: 'b.epub',
  fileSize: 100,
  location: toPortableLocation({
    location: { spineIndex: 2, blockIndex: 4, offset: 0 },
    blockText: 'the block text',
    chapterHref: 'OEBPS/text2.xhtml',
    chapterLabel: '二',
  }),
  totalChars: 1000,
  readChars: 420,
  lastReadAt: 1000,
  addedAt: 500,
  ...overrides,
});

describe('toPortableLocation', () => {
  it('carries spine/block/offset plus the hash, href and label', () => {
    const portable = payload().location;
    expect(portable.formatVersion).toBe(1);
    expect(portable.spineIndex).toBe(2);
    expect(portable.blockIndex).toBe(4);
    expect(portable.chapterHref).toBe('OEBPS/text2.xhtml');
    expect(portable.chapterLabel).toBe('二');
    expect(portable.blockTextHash).toMatch(/^[0-9a-f]{8}$/);
  });

  it('leaves the hash null when the block text is unknown', () => {
    const portable = toPortableLocation({
      location: { spineIndex: 0, blockIndex: 0, offset: 0 },
      blockText: null,
    });
    expect(portable.blockTextHash).toBeNull();
  });
});

describe('queueProgress', () => {
  it('round trips the last PDF page through the wire without a percentage', async () => {
    for (const page of [41, 42, 43]) {
      queueProgress(payload({ location: pdfLocation(page), totalChars: 0, readChars: 0 }));
    }
    await flushProgress();
    expect(calls).toHaveLength(1);
    const row = calls[0]!.body as Parameters<typeof portableFromRow>[0];
    expect(pdfResumePage(portableFromRow(row))).toBe(43);
  });

  it('coalesces rapid page turns into one request carrying the latest position', async () => {
    queueProgress(payload({ readChars: 100, lastReadAt: 1 }));
    queueProgress(payload({ readChars: 200, lastReadAt: 2 }));
    queueProgress(payload({ readChars: 300, lastReadAt: 3 }));
    await flushProgress();

    expect(calls).toHaveLength(1);
    expect((calls[0]!.body as { readChars: number }).readChars).toBe(300);
  });

  it('keeps different books separate', async () => {
    queueProgress(payload({ bookId: 'a'.repeat(64) }));
    queueProgress(payload({ bookId: 'b'.repeat(64) }));
    await flushProgress();
    expect(calls).toHaveLength(2);
  });

  it('never sends a client-computed progress value', async () => {
    queueProgress(payload({ progress: 0.99 } as Record<string, unknown>));
    await flushProgress();
    expect((calls[0]!.body as Record<string, unknown>).progress).toBeUndefined();
  });
});

// The pull is what `refreshBooks()` awaits before the bookshelf renders, so it
// may never hold the reader's first frame indefinitely: a server that accepts
// the request and never answers used to leave the page on its spinner forever,
// with nothing logged and no recovery but a reload.
describe('fetchProgress', () => {
  it('bounds the request with a timeout signal', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ books: [] }), { status: 200 })));
    await fetchProgress('ja');
    const init = (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]![1];
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(PROGRESS_PULL_TIMEOUT_MS).toBeGreaterThan(0);
    expect(PROGRESS_PULL_TIMEOUT_MS).toBeLessThanOrEqual(10_000);
  });

  it('falls back to the local positions when the pull is aborted', async () => {
    const controller = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal as AbortSignal);
    // A real fetch rejects immediately when the signal is ALREADY aborted, which
    // happens here because the request is issued after the abort (the token wait
    // in `authenticatedFetch` costs a microtask).
    const rejectOnAbort = () =>
      new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
      const signal = init?.signal;
      if (!signal) return;
      if (signal.aborted) {
        reject(rejectOnAbort());
        return;
      }
      signal.addEventListener('abort', () => reject(rejectOnAbort()));
    })));

    const pull = fetchProgress('ja');
    controller.abort();
    await expect(pull).resolves.toEqual([]);
  });
});
