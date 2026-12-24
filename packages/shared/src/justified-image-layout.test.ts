import { describe, expect, it } from 'vitest';
import { justifiedImageLayout, justifiedImageGalleryLayout, imageUploadFormats } from './justified-image-layout';

describe('justified image reader rows', () => {
  const items = [
    { key: 'first', ratio: 0.55 }, { key: 'second', ratio: 1.7 },
    { key: 'third', ratio: 0.8 }, { key: 'fourth', ratio: 2.4 },
    { key: 'fifth', ratio: 1 }, { key: 'upload', ratio: 1.5 },
  ];
  for (const width of [320, 768, 1248]) {
    it(`preserves input order and aspect ratios at width ${width}`, () => {
      const result = justifiedImageLayout(items, width);
      expect(result.tiles.map(t => t.key)).toEqual(items.map(i => i.key));
      for (const [i, t] of result.tiles.entries()) {
        expect(t.width / t.height).toBeCloseTo(items[i]!.ratio);
        expect(t.x + t.width).toBeLessThanOrEqual(width + 1e-6);
        if (i > 0) {
          const previous = result.tiles[i - 1]!;
          if (previous.row === t.row) {
            expect(t.y).toBe(previous.y);
            expect(t.height).toBe(previous.height);
            expect(t.x).toBeCloseTo(previous.x + previous.width + 12);
          } else {
            expect(t.x).toBe(0);
            expect(t.y).toBeCloseTo(previous.y + previous.height + 12);
          }
        }
      }
      const last = result.tiles.at(-1)!;
      expect(result.height).toBeCloseTo(last.y + last.height);
    });
  }
  it('handles missing dimensions, very tall or wide images, and an empty shelf', () => {
    expect(justifiedImageLayout([], 500)).toEqual({ tiles: [], height: 0 });
    const result = justifiedImageLayout([{ key: 'unknown' }, { key: 'tall', ratio: .03 }, { key: 'wide', ratio: 20 }], 375);
    expect(result.tiles.map(t => t.key)).toEqual(['unknown', 'tall', 'wide']);
    expect(result.tiles.every(t => t.width > 0 && t.height > 0 && t.x + t.width <= 375 + 1e-6)).toBe(true);
  });
});

describe('image gallery upload card', () => {
  it('keeps the upload card last, readable and inside the gallery at all breakpoints', () => {
    for (const width of [320, 768, 1248]) {
      const items = [{ key: 'first', ratio: .7 }, { key: 'second', ratio: 1.4 }];
      const layout = justifiedImageGalleryLayout(items, width);
      expect(layout.tiles.map(tile => tile.key)).toEqual(['first', 'second', 'upload']);
      const card = layout.tiles.at(-1)!;
      expect(card.height).toBeGreaterThanOrEqual(200);
      expect(card.x + card.width).toBeLessThanOrEqual(width);
      expect(layout.height).toBeGreaterThanOrEqual(card.y + card.height);
    }
  });
  it('packs the final photo and the upload card into the same row when they fit', () => {
    const layout = justifiedImageGalleryLayout([{ key: 'photo', ratio: 1.5 }], 768);
    expect(layout.tiles[0]!.row).toBe(layout.tiles[1]!.row);
    expect(layout.tiles[0]!.height).toBe(layout.tiles[1]!.height);
  });
  it('uses the slightly shorter card to avoid leaving an unnecessarily ragged photo row', () => {
    const result = justifiedImageGalleryLayout([{ key: 'wide', ratio: 1.77 }, { key: 'portrait', ratio: .74 }], 788);
    expect(new Set(result.tiles.map(tile => tile.row)).size).toBe(1);
    expect(result.tiles.at(-1)!.height).toBe(200);
  });
  it('avoids a half-empty preceding row just to fill the final upload row', () => {
    const photos = [1.5, .75, .66, 1.5, 1.77, .74].map((ratio, i) => ({ key: String(i), ratio }));
    const result = justifiedImageGalleryLayout(photos, 1248);
    const first = result.tiles.filter(t => t.row === 0);
    expect(first.length).toBeGreaterThanOrEqual(4);
    expect(first.at(-1)!.x + first.at(-1)!.width).toBeGreaterThan(1100);
    expect(result.tiles.at(-1)?.key).toBe('upload');
  });
  it('advertises HEIC/HEIF only for Apple image decoding', () => {
    expect(imageUploadFormats(true)).toContain('HEIC');
    expect(imageUploadFormats(false)).not.toContain('HEIC');
  });
});
