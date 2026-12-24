// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useWatchTrack } from './use-watch-track';
import { useSubtitleTranslation } from './use-subtitle-translation';

const state = vi.hoisted(() => ({
  owner: '', loading: true, confirmed: false, isPro: false, paid: vi.fn(),
}));
vi.mock('@/lib/authenticated-fetch', () => ({ authenticatedFetch: state.paid }));
vi.mock('next-auth/react', () => ({ useSession: () => ({
  status: state.loading ? 'loading' : state.owner ? 'authenticated' : 'unauthenticated',
  data: state.owner ? { user: { id: state.owner } } : null,
}) }));
vi.mock('@/providers/subscription-provider', () => ({ useSubscriptionContext: () => state }));

function payload(full: boolean) {
  return Response.json({
    scope: full ? 'full' : 'preview', revision: 'fixture', limited: !full,
    lines: Array.from({ length: full ? 60 : 10 }, (_, i) => ({
      starttime: i, l2Line: String(i + 1), l1Line: '',
    })),
  });
}

const preview = vi.fn();
beforeEach(() => {
  Object.assign(state, { owner: '', loading: true, confirmed: false, isPro: false });
  state.paid.mockReset().mockImplementation(async () => payload(true));
  preview.mockReset().mockImplementation(async () => payload(false));
  vi.stubGlobal('fetch', preview);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('keeps the banner hidden during delayed auth, then promotes a free account', async () => {
  const { result, rerender } = renderHook(() => useWatchTrack('film', 'ja'));
  await waitFor(() => expect(result.current.lines).toHaveLength(10));
  expect(result.current.showLimit).toBe(false);
  Object.assign(state, { owner: 'A', loading: false });
  rerender();
  await waitFor(() => expect(result.current.lines).toHaveLength(10));
  expect(result.current.showLimit).toBe(false);
  state.confirmed = true;
  rerender();
  expect(result.current.showLimit).toBe(true);
  state.isPro = true;
  rerender();
  expect(result.current.showLimit).toBe(false);
  await waitFor(() => expect(result.current.lines).toHaveLength(60));
  expect(state.paid).toHaveBeenCalledTimes(1);
  expect(JSON.parse(state.paid.mock.calls[0]![1].body)).toMatchObject({ viewer: 'A', scope: 'full' });
});

it('drops a late preview even if transport ignores cancellation', async () => {
  let finish!: (response: Response) => void;
  preview.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { result, rerender } = renderHook(() => useWatchTrack('film', 'ja'));
  Object.assign(state, { owner: 'A', loading: false, confirmed: true, isPro: true });
  rerender();
  await waitFor(() => expect(result.current.lines).toHaveLength(60));
  expect(preview.mock.calls[0]![1].signal.aborted).toBe(true);
  await act(async () => finish(payload(false)));
  expect(result.current.lines).toHaveLength(60);
  expect(result.current.showLimit).toBe(false);
});

it('starts paid on refresh and drops a late full response on account switch and logout', async () => {
  Object.assign(state, { owner: 'A', loading: false, confirmed: true, isPro: true });
  let finish!: (response: Response) => void;
  state.paid.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { result, rerender } = renderHook(() => useWatchTrack('film', 'ja'));
  expect(preview).not.toHaveBeenCalled();
  Object.assign(state, { owner: 'B', isPro: false, confirmed: false });
  rerender();
  await waitFor(() => expect(result.current.lines).toHaveLength(10));
  await act(async () => finish(payload(true)));
  expect(result.current.lines).toHaveLength(10);
  expect(result.current.showLimit).toBe(false);
  state.isPro = true;
  rerender();
  await waitFor(() => expect(result.current.lines).toHaveLength(60));
  Object.assign(state, { owner: '', isPro: false });
  rerender();
  expect(result.current.lines).toHaveLength(0);
  await waitFor(() => expect(result.current.showLimit).toBe(true));
  expect(result.current.lines).toHaveLength(10);
});

it('sends just two bounded preview batches and no hidden seek request', async () => {
  state.loading = false;
  const track = renderHook(() => useWatchTrack('film', 'ja'));
  await waitFor(() => expect(track.result.current.showLimit).toBe(true));
  const lines = track.result.current.lines.map(l => ({ line: l.l2Line, starttime: l.starttime }));
  preview.mockImplementation(async () => Response.json({ translated_texts: Array(5).fill('ok') }));
  const hook = renderHook(index => useSubtitleTranslation(lines, 'en', 'ja', true, index,
    undefined, track.result.current.track), { initialProps: 0 });
  await waitFor(() => expect(hook.result.current.progress).toBe(10));
  hook.rerender(29);
  expect(preview).toHaveBeenCalledTimes(3);
  expect(preview.mock.calls.slice(1).map(([url, init]) => {
    expect(url).toMatch(/\/watch\/translate$/);
    expect(init.headers['X-LP-Client']).toBe('web');
    expect(init.headers['X-LP-Version']).toMatch(/^\d+\.\d+\.\d+$/);
    const body = JSON.parse(init.body);
    expect(body).not.toHaveProperty('texts');
    return [body.offset, body.count];
  })).toEqual([[0, 5], [5, 5]]);
});
