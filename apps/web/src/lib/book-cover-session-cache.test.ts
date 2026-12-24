import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const { signed } = vi.hoisted(() => ({ signed: vi.fn(async (id: string) => `https://example.test/${id}?exp=${Math.floor(Date.now()/1000)+300}`) }));
vi.mock('@/lib/shelf-sync', () => ({ bookCoverUrl: signed }));
import { bindBookCoverSessionOwner, getBookCover, peekBookCover, invalidateBookCover } from './book-cover-session-cache';

beforeEach(() => {
  bindBookCoverSessionOwner(null);
  bindBookCoverSessionOwner('a');
  signed.mockReset();
  signed.mockImplementation(async id => `https://example.test/${id}?exp=${Math.floor(Date.now()/1000)+300}`);
});
afterEach(() => {
  bindBookCoverSessionOwner(null);
  vi.useRealTimers();
});
describe('browser-managed session cover cache', () => {
  it('coalesces lookups and reuses the identical image URL after remount', async () => {
    const [a, b] = await Promise.all([getBookCover('a', 'cover'), getBookCover('a', 'cover')]);
    expect(a).toMatch(/^https:\/\/example.test\/cover/); expect(b).toBe(a);
    expect(peekBookCover('a', 'cover')).toBe(a);
    expect(await getBookCover('a', 'cover')).toBe(a);
    expect(signed).toHaveBeenCalledTimes(1);
  });
  it('limits eagerly requested signed URLs to four in flight', async () => {
    let active = 0, peak = 0;
    signed.mockImplementation(async id => {
      active++; peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 2));
      active--;
      return `https://example.test/${id}?exp=${Math.floor(Date.now()/1000)+300}`;
    });
    await Promise.all(Array.from({ length: 50 }, (_, i) => getBookCover('a', `queue-${i}`)));
    expect(peak).toBe(4);
    expect(signed).toHaveBeenCalledTimes(50);
  });
  it('does not reuse private signed URLs on another account', async () => {
    await getBookCover('a', 'cover');
    expect(peekBookCover('b', 'cover')).toBeNull();
    bindBookCoverSessionOwner('b');
    expect(peekBookCover('b', 'cover')).toBeNull();
    await expect(getBookCover('a', 'cover')).rejects.toThrow();
  });
  it('refreshes expired URLs and invalidates failed image URLs', async () => {
    vi.useFakeTimers();
    const url = await getBookCover('a', 'cover');
    vi.advanceTimersByTime(301_000);
    expect(peekBookCover('a', 'cover')).toBeNull();
    const refreshed = await getBookCover('a', 'cover');
    expect(refreshed).not.toBe(url);
    invalidateBookCover('a', 'cover', refreshed);
    expect(peekBookCover('a', 'cover')).toBeNull();
  });
});
