export interface ReaderPagePreview {
  before?: string;
  after?: string;
  canPrev: boolean;
  canNext: boolean;
}

/** Follow a horizontal drag without revealing past either end of the book. */
export function readerPageDrag(dx: number, dy: number, width: number, pages: ReaderPagePreview): number {
  if (width <= 0 || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  if (dx > 0 && pages.canPrev) return Math.min(dx, width);
  if (dx < 0 && pages.canNext) return Math.max(dx, -width);
  return 0;
}

/** Same distance/velocity targets as the paginated text reader. */
export function readerPageFlick(dx: number, dy: number, vx: number, width: number, pages: ReaderPagePreview): -1 | 0 | 1 {
  const offset = readerPageDrag(dx, dy, width, pages);
  if (Math.abs(offset) < 8) return 0;
  if (Math.abs(dx) < Math.min(64, width * 0.18) && !(Math.sign(vx) === Math.sign(dx) && Math.abs(vx) >= 800)) return 0;
  return offset < 0 ? 1 : -1;
}

/** Page only on a deliberate horizontal swipe at fit scale. */
export function readerSwipe(dx: number, dy: number, scale: number): -1 | 0 | 1 {
  if (scale > 1.01 || Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  return dx < 0 ? 1 : -1;
}
