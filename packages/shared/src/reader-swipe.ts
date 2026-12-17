/** Page only on a deliberate horizontal swipe at fit scale. */
export function readerSwipe(dx: number, dy: number, scale: number): -1 | 0 | 1 {
  if (scale > 1.01 || Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  return dx < 0 ? 1 : -1;
}
