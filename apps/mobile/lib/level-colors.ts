/**
 * Mobile level color helpers (SPEC-142 Task 7).
 *
 * Mirrors the web helper vocabulary so the Workbench labels and production
 * level badges use the same design elements:
 * - `levelBgClass`: solid fill for badges and the Workbench.
 * - `levelSubtleBgClass` + `levelSubtleTextClass`: subtle tint + theme-aware
 *   text. React Native does not inherit text color from a parent View, so the
 *   two halves are applied to the View and Text respectively.
 * - `levelPillClass`: active level-filter pill fill.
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

const SUBTLE_BG_CLASSES: Record<number, string> = {
  1: 'bg-level1/10',
  2: 'bg-level2/10',
  3: 'bg-level3/10',
  4: 'bg-level4/10',
  5: 'bg-level5/10',
  6: 'bg-level6/10',
  7: 'bg-level7/10',
};

const SUBTLE_TEXT_CLASSES: Record<number, string> = {
  1: 'text-level1-text',
  2: 'text-level2-text',
  3: 'text-level3-text',
  4: 'text-level4-text',
  5: 'text-level5-text',
  6: 'text-level6-text',
  7: 'text-level7-text',
};

const FALLBACK_BG = 'bg-primary';
const FALLBACK_SUBTLE_BG = 'bg-muted';
const FALLBACK_SUBTLE_TEXT = 'text-muted-foreground';

/** Solid background class for a level badge. */
export function levelBgClass(numeric: number): string {
  return BG_CLASSES[numeric] ?? FALLBACK_BG;
}

/** Subtle badge background class (theme-independent 10% tint). */
export function levelSubtleBgClass(numeric: number): string {
  return SUBTLE_BG_CLASSES[numeric] ?? FALLBACK_SUBTLE_BG;
}

/** Subtle badge text class (theme-aware `levelNText` token). */
export function levelSubtleTextClass(numeric: number): string {
  return SUBTLE_TEXT_CLASSES[numeric] ?? FALLBACK_SUBTLE_TEXT;
}

/** Combined subtle class string, mirroring the web helper at a glance. */
export function levelSubtleClass(numeric: number): string {
  return `${levelSubtleBgClass(numeric)} ${levelSubtleTextClass(numeric)}`;
}

/** Active level-filter pill fill. */
export function levelPillClass(numeric: number): string {
  return levelBgClass(numeric);
}
