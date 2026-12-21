// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePdfZoomRaster } from '../hooks/use-pdf-zoom-raster';
import { needsPdfSharpRaster, PDF_SHARP_SETTLE_MS } from './pdf-zoom-raster';

describe('mobile PDF sharpening', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('renders only above fit when the display needs more than 1600 pixels', () => {
    expect(needsPdfSharpRaster(1, 1000, 3)).toBe(false);
    expect(needsPdfSharpRaster(2, 400, 2)).toBe(false);
    expect(needsPdfSharpRaster(2, 600, 2)).toBe(true);
  });

  it('waits for settled zoom and reuses a finished raster across gestures', async () => {
    const render = vi.fn(async () => 'file://sharp');
    const h = renderHook(({ needed }) => usePdfZoomRaster(render, needed), { initialProps: { needed: true } });
    await advance(PDF_SHARP_SETTLE_MS - 1);
    expect(render).not.toHaveBeenCalled();
    h.rerender({ needed: false });
    await advance();
    expect(render).not.toHaveBeenCalled();
    h.rerender({ needed: true });
    await advance();
    expect(h.result.current).toBe('file://sharp');
    h.rerender({ needed: false });
    h.rerender({ needed: true });
    await advance();
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('reuses a pending native render after another gesture', async () => {
    const job = deferred();
    const render = vi.fn(() => job.promise);
    const h = renderHook(({ needed }) => usePdfZoomRaster(render, needed), { initialProps: { needed: true } });
    await advance();
    h.rerender({ needed: false });
    h.rerender({ needed: true });
    await advance();
    expect(render).toHaveBeenCalledTimes(1);
    await act(async () => job.resolve('file://sharp'));
    expect(h.result.current).toBe('file://sharp');
  });

  it('never displays a render for a page that was left', async () => {
    const old = deferred();
    const first = () => old.promise;
    const second = vi.fn(async () => 'file://second');
    const h = renderHook(({ render }) => usePdfZoomRaster(render, true), { initialProps: { render: first } });
    await advance();
    h.rerender({ render: second });
    await act(async () => old.resolve('file://first'));
    expect(h.result.current).toBeUndefined();
    await advance();
    expect(h.result.current).toBe('file://second');
  });

  it('leaves the base raster in place after a failure and permits retry', async () => {
    const render = vi.fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('native render failed'))
      .mockResolvedValueOnce('file://retry');
    const h = renderHook(({ needed }) => usePdfZoomRaster(render, needed), { initialProps: { needed: true } });
    await advance();
    expect(h.result.current).toBeUndefined();
    h.rerender({ needed: false });
    h.rerender({ needed: true });
    await advance();
    expect(h.result.current).toBe('file://retry');
  });
});

async function advance(ms = PDF_SHARP_SETTLE_MS) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

function deferred() {
  let resolve!: (uri: string) => void;
  const promise = new Promise<string>(done => { resolve = done; });
  return { promise, resolve };
}
