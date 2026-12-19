import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReaderResultChecks, type ReaderAvailability } from './result-availability';

const urls = [
  'https://example.com/a', 'https://example.com/b', 'https://example.com/c',
  'https://example.com/d', 'https://example.com/e', 'https://example.com/f',
] as const;
const good = () => Response.json({ content: '# Article\n\nReadable text.', format: 'markdown' });
const blocked = () => Response.json({ reason: 'blocked', status: 403 }, { status: 422 });
const flush = () => vi.advanceTimersByTimeAsync(0);

function fixture() {
  vi.useFakeTimers();
  let status = new Map<string, ReaderAvailability>() as ReadonlyMap<string, ReaderAvailability>;
  const checks = new ReaderResultChecks('https://reader.example', state => { status = state; });
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  return { checks, fetchMock, state: () => status };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('search result preflight', () => {
  it('checks only three URLs before rendering and keeps the real blocked result', async () => {
    const { checks, fetchMock, state } = fixture();
    fetchMock.mockResolvedValueOnce(good()).mockResolvedValueOnce(blocked()).mockResolvedValueOnce(good());
    await checks.preflight(urls);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(urls.map(url => state().get(url))).toEqual(['readable', 'unavailable', 'readable', undefined, undefined, undefined]);
    expect(checks.page(urls[0])?.text).toContain('Readable text');
    expect(checks.page(urls[1])).toBeUndefined();
  });

  it('reuses all recent outcomes and prefetched content across repeat searches', async () => {
    const { checks, fetchMock, state } = fixture();
    fetchMock.mockResolvedValueOnce(good()).mockResolvedValueOnce(blocked()).mockRejectedValueOnce(new Error('temporary'));
    await checks.preflight(urls);
    checks.reset();
    await checks.preflight(urls);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(urls.slice(0, 3).map(url => state().get(url))).toEqual(['readable', 'unavailable', 'unknown']);
    expect(checks.page(urls[0])?.text).toContain('Readable text');

    await vi.advanceTimersByTimeAsync(30_001);
    fetchMock.mockResolvedValueOnce(good());
    checks.reset();
    await checks.preflight(urls);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(urls.slice(0, 3).map(url => state().get(url))).toEqual(['readable', 'unavailable', 'readable']);

    await vi.advanceTimersByTimeAsync(15 * 60_000);
    expect(checks.page(urls[0])).toBeUndefined();
    fetchMock.mockImplementation(async () => good());
    checks.reset();
    await checks.preflight(urls);
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it('releases the list at the deadline, then marks a request timeout inconclusive', async () => {
    const { checks, fetchMock, state } = fixture();
    fetchMock.mockReturnValue(new Promise(() => {}));
    let ready = false;
    void checks.preflight(urls).then(() => { ready = true; });
    await vi.advanceTimersByTimeAsync(1199);
    expect(ready).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(ready).toBe(true);
    expect(state().get(urls[0])).toBe('checking');
    await vi.advanceTimersByTimeAsync(16_800);
    expect(state().get(urls[0])).toBe('unknown');
  });

  it('checks only cards that remain visible, and avoids a second request when rescrolling', async () => {
    const { checks, fetchMock, state } = fixture();
    fetchMock.mockImplementation(async () => good());
    checks.viewport([urls[3]]);
    await vi.advanceTimersByTimeAsync(100);
    checks.viewport([urls[4]]);
    await vi.advanceTimersByTimeAsync(249);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(state().get(urls[4])).toBe('readable');
    checks.viewport([]);
    checks.viewport([urls[4]]);
    await vi.advanceTimersByTimeAsync(300);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('caps concurrent checks and ignores late responses from a replaced search', async () => {
    const { checks, fetchMock, state } = fixture();
    const resolvers: ((r: Response) => void)[] = [];
    fetchMock.mockImplementation(() => new Promise(resolve => { resolvers.push(resolve); }));
    void checks.preflight(urls);
    checks.viewport(urls.slice(3));
    await vi.advanceTimersByTimeAsync(300);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    resolvers[0]?.(good());
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(4);
    const signal = fetchMock.mock.calls[1]?.[1]?.signal;
    checks.reset();
    expect(signal?.aborted).toBe(true);
    resolvers.slice(1).forEach(resolve => resolve(blocked()));
    await flush();
    expect(state().size).toBe(0);
  });

  it('distinguishes missing or empty articles from temporary errors', async () => {
    const { checks, fetchMock, state } = fixture();
    fetchMock.mockResolvedValueOnce(Response.json({ reason: 'not_found' }, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ content: ' ', format: 'markdown' }))
      .mockResolvedValueOnce(Response.json({ reason: 'upstream_error' }, { status: 502 }));
    await checks.preflight(urls);
    expect(urls.slice(0, 3).map(url => state().get(url))).toEqual(['unavailable', 'unavailable', 'unknown']);
  });
});
