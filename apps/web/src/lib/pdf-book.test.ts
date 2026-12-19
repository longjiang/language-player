import { afterEach, expect, it, vi } from 'vitest';
import { pdfPageToMarkdown } from './pdf-book';

vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {} }));
vi.mock('@/lib/downscale-image', () => ({ downscaleImage: async (image: string) => image }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('aborts PDF OCR after 90 seconds and exposes a typed timeout', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('navigator', { onLine: true });
  const fetch = vi.fn((_url: string, options: RequestInit) => new Promise((_resolve, reject) => {
    options.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  }));
  vi.stubGlobal('fetch', fetch);
  const outcome = expect(pdfPageToMarkdown('data:image/png;base64,QQ==')).rejects.toMatchObject({ name: 'TimeoutError' });
  await vi.advanceTimersByTimeAsync(90_000);
  await outcome;
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('does not fetch a PDF OCR result after the browser goes offline', async () => {
  vi.stubGlobal('navigator', { onLine: false });
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  await expect(pdfPageToMarkdown('data:image/png;base64,QQ==')).rejects.toMatchObject({ name: 'OfflineModeError' });
  expect(fetch).not.toHaveBeenCalled();
});
