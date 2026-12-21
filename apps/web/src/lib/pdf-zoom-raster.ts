/** On zoom, ask for a higher detail tier without allocating giant canvases. */
const MAX_PIXELS = 8_000_000;
const MAX_SIDE = 4096;
export const PDF_ZOOM_SETTLE_MS = 175;

export type RenderPdfZoomRaster = (quality: number, signal: AbortSignal) => Promise<Blob | null>;

export function pdfZoomRasterQuality(zoom: number, devicePixelRatio: number): number {
  if (!(zoom > 1.05)) return 0;
  const density = Math.max(1, Math.min(2, devicePixelRatio || 1));
  return Math.min(5, Math.ceil(1.5 * zoom * density * 2) / 2);
}

export function pdfZoomRasterScale(width: number, height: number, quality: number): number {
  if (!(width > 0 && height > 0 && quality > 0)) return 0;
  return Math.min(quality, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_PIXELS / (width * height)));
}
