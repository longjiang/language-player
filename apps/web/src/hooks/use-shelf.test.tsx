// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { markUploadFailed } from '@/lib/shelf-sync';
import { useShelf } from './use-shelf';

const request = vi.hoisted(() => vi.fn());
vi.mock('@/lib/authenticated-fetch', () => ({ authenticatedFetch: request }));
vi.mock('next-auth/react', () => ({
  useSession: () => ({ status: 'authenticated', data: { user: { id: 'test' } } }),
}));

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.useRealTimers();
  request.mockReset();
});

function reply(ids: string[]) {
  return Response.json({
    items: ids.map(sha256 => ({ kind: 'ebook', sha256, l2: 'es' })),
    limit: 50, isPro: true, counts: {},
  });
}

it('picks up another session’s additions on focus and removals on reconnect', async () => {
  request.mockResolvedValueOnce(reply(['a']))
    .mockResolvedValueOnce(reply(['a', 'b']))
    .mockResolvedValueOnce(reply(['b']));
  const { result } = renderHook(() => useShelf(true));
  const ids = () => result.current.items.map(item => item.sha256);
  await waitFor(() => expect(ids()).toEqual(['a']));
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  expect(ids()).toEqual(['a', 'b']);
  await act(async () => { window.dispatchEvent(new Event('online')); });
  expect(ids()).toEqual(['b']);
});

it('refreshes an idle visible shelf and ignores a late older response', async () => {
  vi.useFakeTimers();
  const old = Promise.withResolvers<Response>();
  request.mockResolvedValueOnce(reply(['a']))
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce(reply(['b']));
  const { result, unmount } = renderHook(() => useShelf(true));
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  expect(request).toHaveBeenCalledTimes(2);
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await act(async () => { old.resolve(reply(['a'])); });
  expect(result.current.items.map(item => item.sha256)).toEqual(['b']);
  unmount();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(request).toHaveBeenCalledTimes(3);
});

it('recognizes a completed upload from another device before trying to upload again', async () => {
  markUploadFailed('a', 'msg.sync_failed');
  request.mockResolvedValueOnce(reply(['a']));
  const { result } = renderHook(() => useShelf(true));
  await waitFor(() => expect(result.current.accountLoaded).toBe(true));
  expect(result.current.uploadFailed('a')).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});

it('does not poll a hidden shelf', async () => {
  vi.useFakeTimers();
  request.mockResolvedValueOnce(reply(['a']));
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  try {
    renderHook(() => useShelf(true));
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    hidden.mockRestore();
  }
});

it('preserves the real Pro quota from an init refusal instead of inventing a zero limit', async () => {
  request.mockResolvedValueOnce(reply([]));
  const { result } = renderHook(() => useShelf(true));
  await waitFor(() => expect(result.current.accountLoaded).toBe(true));
  request.mockResolvedValueOnce(Response.json({ code: 'book_limit_reached', error: 'shelf limit reached', kind: 'ebook', count: 50, limit: 50, isPro: true }, { status: 403 }));
  let refusal;
  await act(async () => {
    refusal = await result.current.syncImportedBook({ newImport: true, sha256: 'a'.repeat(64), bytes: new ArrayBuffer(10), fileName: 'test.epub', l2: 'zh', mime: 'application/epub+zip' });
  });
  expect(refusal).toEqual({ ok: false, error: 'book_limit_reached', quota: { count: 50, limit: 50, isPro: true } });
  expect(result.current.limitHit).toEqual({ kind: 'ebook', limit: 50 });
});

it('uses a known shelf limit on older quota responses without inventing a count', async () => {
  request.mockResolvedValueOnce(reply([]));
  const { result } = renderHook(() => useShelf(true));
  await waitFor(() => expect(result.current.accountLoaded).toBe(true));
  request.mockResolvedValueOnce(Response.json({ code: 'book_limit_reached', error: 'shelf limit reached' }, { status: 403 }));
  let refusal;
  await act(async () => {
    refusal = await result.current.syncImportedBook({ newImport: true, sha256: 'a'.repeat(64), bytes: new ArrayBuffer(10), fileName: 'test.epub', l2: 'zh', mime: 'application/epub+zip' });
  });
  expect(refusal).toEqual({ ok: false, error: 'book_limit_reached', quota: { limit: 50, isPro: true } });
  expect(result.current.limitHit).toEqual({ kind: 'ebook', limit: 50 });
});
