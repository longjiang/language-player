// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePdfZoomRaster } from './use-pdf-zoom-raster';
import { PDF_ZOOM_SETTLE_MS, pdfZoomRasterQuality, pdfZoomRasterScale } from '@/lib/pdf-zoom-raster';

const issueUrl = vi.fn(() => 'blob:sharp');
const revokeUrl = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  issueUrl.mockClear();
  revokeUrl.mockClear();
  const OriginalUrl = URL;
  vi.stubGlobal('URL', class extends OriginalUrl {
    static createObjectURL = issueUrl;
    static revokeObjectURL = revokeUrl;
  });
  vi.stubGlobal('Image', class {
    src = '';
    decode = async () => {};
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('PDF zoom raster', () => {
  it('waits until zoom settles, then keeps the decoded layer until the page unmounts', async () => {
    const render = vi.fn(async (_quality: number, _signal: AbortSignal) => new Blob(['sharper']));
    const hook = renderHook(({ zoom }) => usePdfZoomRaster(zoom, render), { initialProps: { zoom: 1 } });
    await act(async () => vi.advanceTimersByTimeAsync(PDF_ZOOM_SETTLE_MS));
    expect(render).not.toHaveBeenCalled();
    hook.rerender({ zoom: 1.9 });
    await act(async () => vi.advanceTimersByTimeAsync(PDF_ZOOM_SETTLE_MS - 10));
    hook.rerender({ zoom: 2 });
    await act(async () => vi.advanceTimersByTimeAsync(PDF_ZOOM_SETTLE_MS - 1));
    expect(render).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(render).toHaveBeenCalledTimes(1);
    expect(render.mock.calls[0]?.[0]).toBe(3);
    expect(hook.result.current).toBe('blob:sharp');
    hook.rerender({ zoom: 1 });
    expect(hook.result.current).toBe('blob:sharp');
    hook.unmount();
    expect(revokeUrl).toHaveBeenCalledWith('blob:sharp');
  });

  it('aborts obsolete renders and never displays their image', async () => {
    let resolve!: (blob: Blob) => void;
    const pending = new Promise<Blob>(done => { resolve = done; });
    const first = vi.fn((_quality: number, _signal: AbortSignal) => pending);
    const second = vi.fn(async () => null);
    const hook = renderHook(({ renderer }) => usePdfZoomRaster(2, renderer), {
      initialProps: { renderer: first as (q: number, s: AbortSignal) => Promise<Blob | null> },
    });
    await act(async () => vi.advanceTimersByTimeAsync(PDF_ZOOM_SETTLE_MS));
    const signal = first.mock.calls[0]![1];
    hook.rerender({ renderer: second });
    expect(signal.aborted).toBe(true);
    await act(async () => resolve(new Blob(['stale'])));
    expect(issueUrl).not.toHaveBeenCalled();
    expect(hook.result.current).toBeUndefined();
  });

  it('limits canvas dimensions and pixel count', () => {
    expect(pdfZoomRasterQuality(1, 2)).toBe(0);
    expect(pdfZoomRasterQuality(4, 3)).toBe(5);
    expect(pdfZoomRasterScale(400, 500, 3)).toBe(3);
    const size = pdfZoomRasterScale(5000, 3000, 5);
    expect(5000 * size).toBeLessThanOrEqual(4096);
    expect(5000 * 3000 * size ** 2).toBeLessThanOrEqual(8_000_001);
  });
});
