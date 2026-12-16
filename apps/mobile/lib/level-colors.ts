/**
 * Mobile level color helpers.
 *
 * Badge fills are semantic tokens (SPEC-142 Task 4), shared with web. The
 * solid badge and the active level-filter pill use the same `level1`–`level7`
 * fills with `primary-foreground` text.
 */
const BG_CLASSES: Record<number, string> = {
  1: 'bg-level1',
  2: 'bg-level2',
  3: 'bg-level3',
  4: 'bg-level4',
  5: 'bg-level5',
  6: 'bg-level6',
  7: 'bg-level7',
};

const FALLBACK_CLASS = 'bg-primary';

/** Solid background class for a level badge. */
export function levelBadgeClass(numeric: number): string {
  return BG_CLASSES[numeric] ?? FALLBACK_CLASS;
}
