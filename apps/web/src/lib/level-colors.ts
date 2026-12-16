import { LEVEL_TEXT_HEX_COLORS } from '@langplayer/shared';

/**
 * Web-specific level color helpers.
 *
 * Badge colors are semantic tokens (SPEC-142 Task 4): the solid fills are
 * `level1`–`level7`, the subtle variant uses the same fill at 10% plus the
 * theme-aware `levelNText` token, and the active pill uses the solid fill with
 * `primary-foreground`. The learning-path text palette (`levelTextStyle`) is
 * separate and still uses the Classic level text colors.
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

/** Tailwind `data-[state=on]:` classes for toggle pill buttons. */
const PILL_CLASSES: Record<number, string> = {
  1: 'data-[state=on]:bg-level1 data-[state=on]:text-primary-foreground',
  2: 'data-[state=on]:bg-level2 data-[state=on]:text-primary-foreground',
  3: 'data-[state=on]:bg-level3 data-[state=on]:text-primary-foreground',
  4: 'data-[state=on]:bg-level4 data-[state=on]:text-primary-foreground',
  5: 'data-[state=on]:bg-level5 data-[state=on]:text-primary-foreground',
  6: 'data-[state=on]:bg-level6 data-[state=on]:text-primary-foreground',
  7: 'data-[state=on]:bg-level7 data-[state=on]:text-primary-foreground',
};

const FALLBACK_CLASS = 'bg-primary';
const FALLBACK_SUBTLE = 'bg-muted text-muted-foreground';
const FALLBACK_PILL =
  'data-[state=on]:bg-primary data-[state=on]:text-primary-foreground';

/** Solid background color class for a level badge. */
export function levelBgClass(numeric: number): string {
  return BG_CLASSES[numeric] ?? FALLBACK_CLASS;
}

/** Subtle background + text classes for a level badge. */
export function levelSubtleClass(numeric: number): string {
  return SUBTLE_CLASSES[numeric] ?? FALLBACK_SUBTLE;
}

/** Toggle-pill classes for level filter buttons. */
export function levelPillClass(numeric: number): string {
  return PILL_CLASSES[numeric] ?? FALLBACK_PILL;
}

/** Inline style for level-coloured text (Classic's brighter text palette). */
export function levelTextStyle(numeric: number): { color: string } {
  return {
    color: LEVEL_TEXT_HEX_COLORS[numeric] ?? 'hsl(var(--muted-foreground))',
  };
}
