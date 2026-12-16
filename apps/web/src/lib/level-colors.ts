import { LEVEL_TEXT_HEX_COLORS } from '@langplayer/shared';

/**
 * Web-specific level color helpers.
 *
 * Badge colors are semantic tokens (SPEC-142 Task 4): the solid fills are
 * `level1`–`level7`, the subtle variant uses the same fill at 10% plus the
 * theme-aware `levelNText` token, and the active filter pill shares the solid
 * fill with `primary-foreground` (Task 8 — the pill's shape/size is a layout
 * variant, not a separate color). The learning-path text palette
 * (`levelTextStyle`) is separate and still uses the Classic level text colors.
 */

/** Map 1–7 numeric level → semantic solid fill class. */
const BG_CLASSES: Record<number, string> = {
  1: 'bg-level1',
  2: 'bg-level2',
  3: 'bg-level3',
  4: 'bg-level4',
  5: 'bg-level5',
  6: 'bg-level6',
  7: 'bg-level7',
};

/** Map 1–7 numeric level → semantic subtle badge classes (tint + text). */
const SUBTLE_CLASSES: Record<number, string> = {
  1: 'bg-level1/10 text-level1-text',
  2: 'bg-level2/10 text-level2-text',
  3: 'bg-level3/10 text-level3-text',
  4: 'bg-level4/10 text-level4-text',
  5: 'bg-level5/10 text-level5-text',
  6: 'bg-level6/10 text-level6-text',
  7: 'bg-level7/10 text-level7-text',
};

const FALLBACK_CLASS = 'bg-primary';
const FALLBACK_SUBTLE = 'bg-muted text-muted-foreground';

/** Solid background color class for a level badge. */
export function levelBgClass(numeric: number): string {
  return BG_CLASSES[numeric] ?? FALLBACK_CLASS;
}

/** Subtle background + text classes for a level badge. */
export function levelSubtleClass(numeric: number): string {
  return SUBTLE_CLASSES[numeric] ?? FALLBACK_SUBTLE;
}

/** Inline style for level-coloured text (Classic's brighter text palette). */
export function levelTextStyle(numeric: number): { color: string } {
  return {
    color: LEVEL_TEXT_HEX_COLORS[numeric] ?? 'hsl(var(--muted-foreground))',
  };
}
