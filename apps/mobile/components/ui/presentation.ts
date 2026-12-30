// SPEC-160. Keep these as complete utility strings for NativeWind's scanner.
// Separate the resting surface from clipping and sizing owned by each caller.
export const panel = 'rounded-2xl border border-border/80 bg-card dark:border-foreground/10';
export const cardFeedback = 'active:border-highlight-foreground/60 active:bg-muted';
export const field = 'rounded-lg border border-muted-foreground/80 bg-card dark:bg-background';
export const chip = 'rounded-full border border-border bg-card active:opacity-70';

// Keep a stable footprint when the selected edge moves between segments.
export function segment(selected: boolean) {
  return selected
    ? 'border-2 border-highlight-foreground bg-card active:bg-highlight'
    : 'border-2 border-transparent active:bg-card';
}

export function segmentLabel(selected: boolean) {
  return selected ? 'font-bold text-highlight-foreground' : 'font-medium text-muted-foreground';
}

export const onAccent = 'text-foreground dark:text-background';
