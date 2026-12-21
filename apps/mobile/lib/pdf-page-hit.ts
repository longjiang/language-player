interface Size { width: number; height: number }
export interface PdfViewPoint { x: number; y: number }
export interface PdfViewRect extends Size, PdfViewPoint {}

/** Same centered aspect-fit as the native Image's contain mode. */
export function fittedPdfImage(frame: Size, image: Size): PdfViewRect | null {
  if (!(frame.width > 0 && frame.height > 0 && image.width > 0 && image.height > 0)) return null;
  const fit = Math.min(frame.width / image.width, frame.height / image.height);
  const width = image.width * fit;
  const height = image.height * fit;
  return { x: (frame.width - width) / 2, y: (frame.height - height) / 2, width, height };
}

/** Invert the reader's center-origin zoom followed by translation. */
export function normalizedPdfTap(point: PdfViewPoint, frame: Size, fit: PdfViewRect,
    scale: number, pan: PdfViewPoint): PdfViewPoint | null {
  if (!(scale > 0)) return null;
  const x = ((point.x - frame.width / 2 - pan.x) / scale + frame.width / 2 - fit.x) / fit.width;
  const y = ((point.y - frame.height / 2 - pan.y) / scale + frame.height / 2 - fit.y) / fit.height;
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
}
