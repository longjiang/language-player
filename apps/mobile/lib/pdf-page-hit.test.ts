import { describe, expect, it } from 'vitest';
import { fittedPdfImage, normalizedPdfTap } from './pdf-page-hit';

describe('native PDF page hit coordinates', () => {
  const frame = { width: 800, height: 1000 };
  const fit = fittedPdfImage(frame, { width: 400, height: 800 })!;
  const pan = { x: 60, y: -40 };

  it('ignores a tap in the letterbox and hits the center at fit scale', () => {
    expect(fit).toEqual({ x: 150, y: 0, width: 500, height: 1000 });
    expect(normalizedPdfTap({ x: 149, y: 500 }, frame, fit, 1, { x: 0, y: 0 })).toBeNull();
    expect(normalizedPdfTap({ x: 400, y: 500 }, frame, fit, 1, { x: 0, y: 0 })).toEqual({ x: 0.5, y: 0.5 });
  });

  it('keeps the same image position when zoomed and panned', () => {
    expect(normalizedPdfTap({ x: 210, y: 650 }, frame, fit, 2, pan)).toEqual({ x: 0.25, y: 0.595 });
  });

  it('fits landscape pages and ignores a layout not measured yet', () => {
    expect(fittedPdfImage(frame, { width: 800, height: 400 })).toEqual({ x: 0, y: 300, width: 800, height: 400 });
    expect(fittedPdfImage(frame, { width: 0, height: 0 })).toBeNull();
  });
});
