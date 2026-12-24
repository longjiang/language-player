/** Ordered, justified photo rows. Every tile has a stable key and is laid
 * out in chronological input order, never balanced across vertical columns.
 * Unknown ratios use a placeholder; extreme ratios get a contained image
 * rather than an unusably narrow card. The final incomplete row is ragged. */
export type JustifiedImageItem = { key: string; ratio?: number };
export type JustifiedImageTile = { key: string; x: number; y: number; width: number; height: number; row: number };
export const IMAGE_GALLERY_GAP = 12;
export const IMAGE_GALLERY_FALLBACK_RATIO = 1.5;

export function imageGalleryTargetHeight(width: number): number {
  return width >= 960 ? 210 : width >= 600 ? 180 : 128;
}

export function justifiedImageLayout(
  items: readonly JustifiedImageItem[], width: number,
  targetHeight = imageGalleryTargetHeight(width), gap = IMAGE_GALLERY_GAP, justifyFinal = false,
): { tiles: JustifiedImageTile[]; height: number } {
  if (!Number.isFinite(width) || width <= 0 || !items.length) return { tiles: [], height: 0 };
  const ratio = (r: number | undefined) => r != null && Number.isFinite(r) && r > 0
    ? Math.max(0.28, Math.min(4, r)) : IMAGE_GALLERY_FALLBACK_RATIO;
  const tiles: JustifiedImageTile[] = [];
  let pending: { key: string; ratio: number }[] = [];
  let sum = 0, y = 0, row = 0;
  const ideal = (n: number, total: number) => Math.max(1, (width - gap * (n - 1)) / total);
  const flush = (last: boolean) => {
    if (!pending.length) return;
    const fitted = ideal(pending.length, sum);
    const height = Math.min(fitted, last ? targetHeight : targetHeight * 1.35);
    let x = 0;
    for (const item of pending) {
      const tileWidth = item.ratio * height;
      tiles.push({ key: item.key, x, y, width: tileWidth, height, row });
      x += tileWidth + gap;
    }
    y += height + gap;
    row += 1;
    pending = []; sum = 0;
  };
  for (const item of items) {
    const next = { key: item.key, ratio: ratio(item.ratio) };
    if (pending.length && ideal(pending.length + 1, sum + next.ratio) < targetHeight * 0.75
      && Math.abs(ideal(pending.length, sum) - targetHeight) < Math.abs(ideal(pending.length + 1, sum + next.ratio) - targetHeight)) {
      flush(false);
    }
    pending.push(next); sum += next.ratio;
    if (ideal(pending.length, sum) <= targetHeight || pending.length >= 8) flush(false);
  }
  flush(!justifyFinal);
  return { tiles, height: Math.max(0, y - gap) };
}

/** The upload card is a control, not a photo: only put it in the ragged
 * final row if it has room for its instructions and both actions. */
export function justifiedImageGalleryLayout(items: readonly JustifiedImageItem[], width: number) {
  if (!Number.isFinite(width) || width <= 0) return { tiles: [], height: 0 };
  const cardWidth = Math.min(width, 260);
  // Reserve room for the upload card, then pack as many trailing photos as
  // fit alongside it at a common row height. The prefix keeps normal rows.
  const ratio = (r: number | undefined) => r != null && Number.isFinite(r) && r > 0
    ? Math.max(0.28, Math.min(4, r)) : IMAGE_GALLERY_FALLBACK_RATIO;
  // Consider each possible final row, instead of greedily stealing photos
  // from the preceding one. Full preceding rows take priority over filling
  // the last row; that is what keeps the shelf reading naturally left to right.
  let best: { score: number; count: number; height: number; prefix: ReturnType<typeof justifiedImageLayout> } | undefined;
  for (const height of [220, 210, 200]) {
    let total = 0;
    for (let count = 0; count <= Math.min(items.length, 7); count++) {
      if (count > 0) total += ratio(items[items.length - count]!.ratio) * height;
      const used = total + count * IMAGE_GALLERY_GAP + cardWidth;
      if (used > width) break;
      const prefix = justifiedImageLayout(items.slice(0, items.length - count), width, imageGalleryTargetHeight(width), IMAGE_GALLERY_GAP, true);
      const rowEnds = new Map<number, number>();
      for (const t of prefix.tiles) rowEnds.set(t.row, t.x + t.width);
      const prefixGap = [...rowEnds.values()].reduce((sum, end) => sum + ((width - end) / width) ** 2, 0);
      const finalGap = ((width - used) / width) ** 2;
      const score = 4 * prefixGap + .65 * finalGap + .18 * rowEnds.size + (220 - height) * .002
        + (count === 0 && items.length ? 1 : 0);
      if (!best || score < best.score) best = { score, count, height, prefix };
    }
  }
  const cardHeight = best?.height ?? 220;
  const split = items.length - (best?.count ?? 0);
  const prefix = best?.prefix ?? justifiedImageLayout(items, width);
  const y = prefix.tiles.length ? prefix.height + IMAGE_GALLERY_GAP : 0;
  const row = (prefix.tiles.at(-1)?.row ?? -1) + 1;
  const tiles = [...prefix.tiles];
  let x = 0;
  for (const item of items.slice(split)) {
    const tileWidth = ratio(item.ratio) * cardHeight;
    tiles.push({ key: item.key, x, y, width: tileWidth, height: cardHeight, row });
    x += tileWidth + IMAGE_GALLERY_GAP;
  }
  tiles.push({ key: 'upload', x, y, width: cardWidth, height: cardHeight, row });
  return { tiles, height: y + cardHeight };

}

/** Common import formats. Apple image decoders also accept camera HEIC/HEIF.
 * Other formats are offered by the picker when the system can decode them. */
export function imageUploadFormats(appleDecoder: boolean): string[] {
  return appleDecoder ? ['PNG', 'JPEG', 'GIF', 'WebP', 'HEIC', 'HEIF'] : ['PNG', 'JPEG', 'GIF', 'WebP', 'BMP'];
}
