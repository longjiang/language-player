// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bookUploadCandidates,
  initShelfUpload,
  clearUploadFailed,
  getUploadFailure,
  isAvailableOffline,
  listFailedUploads,
  markUploadFailed,
  setAvailableOffline,
  sha256OfBlob,
  shelfFileUrl,
  bindShelfPreviewOwner,
  invalidateShelfFileUrl,
  uploadBookCover,
  uploadShelfFile,
} from './shelf-sync';

// The upload path is the multipart contract under test; nothing here may reach
// the network. `vi.hoisted` keeps the mock available to the hoisted factory.
const { authenticatedFetchMock } = vi.hoisted(() => ({
  authenticatedFetchMock: vi.fn(),
}));
vi.mock('@/lib/authenticated-fetch', () => ({
  authenticatedFetch: authenticatedFetchMock,
}));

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


describe('uploadShelfFile', () => {
  afterEach(() => {
    authenticatedFetchMock.mockReset();
  });

  it('measures accepted book bytes and waits for completion before reporting 100%', async () => {
    const progress: number[] = [];
    const sha256 = 'a'.repeat(64);
    authenticatedFetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/chunk?')) return { ok: true };
      expect(progress).toEqual([0.8, 0.99]);
      return { ok: true, json: async () => ({ item: { sha256, kind: 'ebook' } }) };
    });
    const bytes = new Blob([new Uint8Array(2.5 * 1024 * 1024)]);
    await uploadShelfFile({ kind: 'ebook', sha256, mime: 'application/pdf', bytes, l2: 'fr',
      onProgress: value => progress.push(value) });
    expect(progress).toEqual([0.8, 0.99, 1]);
  });

  it('sends every chunk as a multipart `file` part, never a raw body', async () => {
    authenticatedFetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes('/chunk?')) return { ok: true } as Response;
      return {
        ok: true,
        json: async () => ({ item: { sha256: 'a'.repeat(64), kind: 'image' } }),
      } as Response;
    });

    const sha256 = 'a'.repeat(64);
    // A real Blob: `FormData.append` must accept the part.
    const bytes = new Blob([new Uint8Array(10)]);
    await uploadShelfFile({ kind: 'image', sha256, mime: 'image/jpeg', bytes, l2: 'fr' });

    expect(authenticatedFetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = authenticatedFetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain(`/files/${sha256}/chunk?`);
    expect(init.body).toBeInstanceOf(FormData);
    const filePart = (init.body as FormData).get('file');
    expect(filePart).toBeInstanceOf(Blob);
    expect((filePart as Blob).size).toBe(10);
    // The browser must add the multipart boundary itself.
    expect((init.headers as Record<string, string> | undefined)?.['Content-Type']).toBeUndefined();
  });
});

describe('upload-failure state (SPEC-130 § States)', () => {
  // "Upload failed" is the one remaining local-only case: the book is kept on
  // this device, marked, and retried — it must never look synced, and it must
  // never be removed for failing.
  it('records, lists and clears a stopped upload', () => {
    const sha = 'a'.repeat(64);
    markUploadFailed(sha, 'msg.sync_failed');
    expect(getUploadFailure(sha)?.error).toBe('msg.sync_failed');
    expect(listFailedUploads().map((f) => f.sha256)).toEqual([sha]);

    clearUploadFailed(sha);
    expect(getUploadFailure(sha)).toBeNull();
    expect(listFailedUploads()).toEqual([]);
  });

  it('is per book, and a corrupt store reads as "nothing failed"', () => {
    window.localStorage.setItem('lp-book-upload-failed', 'not json');
    expect(listFailedUploads()).toEqual([]);

    markUploadFailed('b'.repeat(64), 'network');
    markUploadFailed('c'.repeat(64), 'server');
    expect(listFailedUploads().map((f) => f.error).sort()).toEqual(['network', 'server']);
    expect(getUploadFailure('d'.repeat(64))).toBeNull();
  });
});

describe('bookUploadCandidates', () => {
  // How a book left local-only before the "Upload failed" state existed gets
  // another attempt: anything held here and absent from the account's shelf.
  it('returns local books the account does not have', () => {
    expect(
      bookUploadCandidates(['a', 'b', 'c'], ['b']),
    ).toEqual(['a', 'c']);
  });

  it('skips books already being retried, and duplicates', () => {
    expect(bookUploadCandidates(['a', 'a', 'b'], [], ['b'])).toEqual(['a']);
  });

  it('is empty when everything is on the shelf', () => {
    expect(bookUploadCandidates(['a', 'b'], ['a', 'b'])).toEqual([]);
  });

  // Removing a book removes its server copy for every device (SPEC-130 § Open
  // questions 1: immediate, no grace window). A device that synced it before
  // still holds the bytes — it must not silently re-upload them.
  it('does not resurrect a book this device synced and another removed', () => {
    setAvailableOffline('synced', true);
    expect(bookUploadCandidates(['synced', 'never-synced'], [])).toEqual(['never-synced']);
  });
});

it('uses a private cover slot and sends a JPEG multipart file', async () => {
  authenticatedFetchMock.mockResolvedValueOnce(Response.json({}));
  await uploadBookCover('a'.repeat(64), new Blob(['jpeg'], { type: 'image/jpeg' }));
  const [url, init] = authenticatedFetchMock.mock.calls.at(-1) as [string, RequestInit];
  expect(url).toMatch(/\/files$/);
  const form = init.body as FormData;
  expect(form.get('kind')).toBe('ebook_cover');
  expect(form.get('ownerId')).toBe('a'.repeat(64));
  expect(form.get('slot')).toBe('cover');
  expect((form.get('file') as File).type).toBe('image/jpeg');
  expect(init.headers).toBeUndefined();
});

it('rejects oversized books before contacting the shelf API', async () => {
  authenticatedFetchMock.mockClear();
  await expect(initShelfUpload({
    kind: 'ebook', l2: 'es', sha256: 'a'.repeat(64), byteSize: 128 * 1024 * 1024 + 1,
  })).rejects.toMatchObject({ status: 413, code: 'file_too_large' });
  expect(authenticatedFetchMock).not.toHaveBeenCalled();
});

describe('private web shelf-image URL session cache',()=>{
 const sha='c'.repeat(64);
 beforeEach(()=>{bindShelfPreviewOwner('owner-one');authenticatedFetchMock.mockReset();});
 afterEach(()=>{bindShelfPreviewOwner(null);authenticatedFetchMock.mockReset();vi.useRealTimers();});
 it('coalesces and reuses only same-account signed previews, discarding a failed or expired URL',async()=>{
  vi.useFakeTimers();
  let issued=0;
  authenticatedFetchMock.mockImplementation(async()=>({ok:true,json:async()=>({url:`/files/image?token=${++issued}&exp=${Math.floor(Date.now()/1000)+300}`})}));
  const [a,b]=await Promise.all([shelfFileUrl(sha,'image','owner-one'),shelfFileUrl(sha,'image','owner-one')]);
  expect(a).toBe(b);
  expect(await shelfFileUrl(sha,'image')).toBe(a);
  expect(authenticatedFetchMock).toHaveBeenCalledTimes(1);
  invalidateShelfFileUrl('owner-one',sha,'image',a);
  const refreshed=await shelfFileUrl(sha,'image','owner-one');
  expect(refreshed).not.toBe(a);
  vi.advanceTimersByTime(301_000);
  expect(await shelfFileUrl(sha,'image','owner-one')).not.toBe(refreshed);
  bindShelfPreviewOwner('owner-two');
  await expect(shelfFileUrl(sha,'image','owner-one')).rejects.toThrow('account changed');
  expect(await shelfFileUrl(sha,'image','owner-two')).not.toBe(refreshed);
  expect(authenticatedFetchMock).toHaveBeenCalledTimes(4);
 });
 it('cannot hand an in-flight old session URL to a newly signed-in owner',async()=>{
  let finish!:(res:unknown)=>void;
  authenticatedFetchMock.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
  const old=shelfFileUrl(sha,'image','owner-one');
  bindShelfPreviewOwner('owner-two');
  finish({ok:true,json:async()=>({url:'/files/old-image?token=old'})});
  await expect(old).rejects.toThrow('account changed');
  authenticatedFetchMock.mockResolvedValueOnce({ok:true,json:async()=>({url:'/files/new-image?token=new'})});
  expect(await shelfFileUrl(sha,'image','owner-two')).toContain('new-image');
 });
});
