export type PdfGlossMode = 'phonetic' | 'definition';

/** Stored PDF offsets in page coordinates, where positive moves down.
 * The user-facing sliders reverse the sign so positive means Higher.
 */
export interface PdfOverlayOffsets {
  underline: number;
  gloss: number;
  mode?: PdfGlossMode;
}

export const PDF_OVERLAY_OFFSET_RANGE = { min: -50, max: 50 } as const;
export const PDF_OVERLAY_DEFAULTS: Readonly<PdfOverlayOffsets> = { underline: 7, gloss: 18 };

export function normalizePdfOverlayOffsets(value?: Partial<PdfOverlayOffsets> | null): PdfOverlayOffsets {
  const { min, max } = PDF_OVERLAY_OFFSET_RANGE;
  const clamp = (n: number | undefined, fallback: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
  return {
    underline: clamp(value?.underline, PDF_OVERLAY_DEFAULTS.underline),
    gloss: clamp(value?.gloss, PDF_OVERLAY_DEFAULTS.gloss),
    ...(value?.mode === 'phonetic' || value?.mode === 'definition' ? { mode: value.mode } : {}),
  };
}

export function pdfUnderlineTop(y: number, height: number, offset: number): number {
  return y + height * (1 + offset / 100);
}

export function pdfGlossBaseline(y: number, height: number, offset: number): number {
  return y + height * offset / 100;
}
