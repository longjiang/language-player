// Shared web interaction styles. Keep Tailwind class names complete so the
// scanner can discover every state, including the no-motion fallback.
export const focusRing =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight-foreground';

export const feedback = 'motion-safe:transition-colors motion-safe:duration-150 motion-safe:ease-out';

export const reveal =
  'motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-1 motion-safe:duration-150 motion-safe:ease-out';

// Radix waits for exit animations before unmounting. Keep every modifier
// under motion-safe as well. Otherwise the animation resets fade, scale and
// translation variables later in the cascade, displacing centered dialogs.
const overlayTiming =
  'motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:ease-out motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:duration-100 motion-safe:data-[state=closed]:ease-in';

export const fadeOverlay = [
  overlayTiming,
  'motion-safe:data-[state=open]:duration-150 motion-safe:data-[state=open]:fade-in-0 motion-safe:data-[state=closed]:fade-out-0',
].join(' ');

export const enterMenu = [
  fadeOverlay,
  'motion-safe:data-[side=bottom]:slide-in-from-top-1 motion-safe:data-[side=left]:slide-in-from-right-1 motion-safe:data-[side=right]:slide-in-from-left-1 motion-safe:data-[side=top]:slide-in-from-bottom-1',
].join(' ');

export const slidePanel = [overlayTiming, 'motion-safe:data-[state=open]:duration-200'].join(' ');

export const panel = 'lp-panel rounded-2xl border bg-card text-card-foreground';

export const interactivePanel = [
  panel,
  'hover:border-highlight-foreground/50 hover:shadow-md focus-within:border-highlight-foreground/60',
  'motion-safe:transition-[border-color,box-shadow] motion-safe:duration-150 motion-safe:ease-out',
].join(' ');

export const chip =
  'rounded-full bg-card text-muted-foreground ring-1 ring-inset ring-border hover:bg-highlight/40 hover:text-highlight-foreground hover:ring-highlight-foreground/40';

// Reserve the edge in both states. A dashed inset marks keyboard focus independently.
export function segment(selected: boolean) {
  return `border-2 ${feedback} focus-visible:outline-dashed focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-foreground ${selected
    ? 'border-highlight-foreground bg-card font-bold text-highlight-foreground shadow-sm'
    : 'border-transparent font-medium text-muted-foreground hover:bg-card/60 hover:text-foreground'}`;
}

// The warm fill needs dark ink even when the surrounding theme is dark.
export const onAccent = 'text-foreground dark:text-background';
