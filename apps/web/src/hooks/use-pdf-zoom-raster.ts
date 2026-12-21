import { useEffect, useState } from 'react';
import { PDF_ZOOM_SETTLE_MS, pdfZoomRasterQuality, type RenderPdfZoomRaster } from '@/lib/pdf-zoom-raster';

export function usePdfZoomRaster(zoom: number, renderRaster: RenderPdfZoomRaster | undefined) {
  const [result, setResult] = useState<{ renderer: RenderPdfZoomRaster; quality: number; url: string }>();
  const active = result?.renderer === renderRaster ? result : undefined;

  useEffect(() => {
    const url = active?.url;
    if (url) return () => URL.revokeObjectURL(url);
  }, [active?.url]);

  useEffect(() => {
    if (!renderRaster) return;
    const quality = pdfZoomRasterQuality(zoom, window.devicePixelRatio);
    if (!quality || (active && active.quality >= quality)) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timeout = setTimeout(async () => {
      let pendingUrl: string | undefined;
      try {
        const blob = await renderRaster(quality, signal);
        if (!blob || signal.aborted) return;
        pendingUrl = URL.createObjectURL(blob);
        const image = new Image();
        image.src = pendingUrl;
        // Leave the displayed layer in place until its successor is decoded.
        await image.decode();
        if (signal.aborted) return;
        setResult({ renderer: renderRaster, quality, url: pendingUrl });
        pendingUrl = undefined;
      } catch {
        // A canceled or failed enhancement must not hide the base raster.
      } finally {
        if (pendingUrl) URL.revokeObjectURL(pendingUrl);
      }
    }, PDF_ZOOM_SETTLE_MS);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [zoom, renderRaster, active]);

  return active?.url;
}
