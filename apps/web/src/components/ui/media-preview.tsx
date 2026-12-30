import { Play } from 'lucide-react';
import { cn } from '@/lib/utils';

// The named group keeps a dashboard card's hover from playing every cue.
export const coverImage =
  'h-full w-full object-cover motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out motion-safe:group-hover/tile:scale-[1.035]';

export function PlayCue({ small = false }: { small?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 grid place-items-center bg-surface-dark/25 opacity-0 motion-safe:transition-opacity motion-safe:duration-150 motion-safe:ease-out group-hover/tile:opacity-100 group-focus-visible/tile:opacity-100 group-has-[a:focus-visible]/tile:opacity-100"
    >
      <span className={cn(
        'grid place-items-center rounded-full bg-primary text-primary-foreground shadow-md',
        small ? 'size-8' : 'size-12',
      )}>
        <Play className={cn('ms-0.5 fill-current', small ? 'size-4' : 'size-5')} />
      </span>
    </span>
  );
}
