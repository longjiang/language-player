// One extra raster per viewed page. A 3000px square decodes to at most ~35 MiB
// at four bytes per pixel; typical portrait PDF pages need less.
export const PDF_BASE_LONG_EDGE = 1600;
export const PDF_SHARP_LONG_EDGE = 3000;
export const PDF_SHARP_SETTLE_MS = 180;

export function needsPdfSharpRaster(zoom: number, fittedLongEdge: number, density: number) {
  return zoom > 1.01 && fittedLongEdge * density * zoom > PDF_BASE_LONG_EDGE;
}
