import React from 'react';
import * as SwitchPrimitive from '@rn-primitives/switch';
import { cn } from '@/lib/utils';

// Keep the native primitive and an expanded touch target around the track.
type RootProps = SwitchPrimitive.RootProps & {
  className?: string;
};

export function Root({ className, ...props }: RootProps) {
  return (
    <SwitchPrimitive.Root
      hitSlop={10}
      className={cn(
        'flex h-5 w-9 shrink-0 flex-row items-center rounded-full border px-px',
        props.checked ? 'border-primary bg-primary' : 'border-muted-foreground bg-muted-foreground',
        props.disabled && 'opacity-50',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          'bg-primary-foreground size-4 rounded-full',
          props.checked ? 'translate-x-4' : 'translate-x-0',
        )}
      />
    </SwitchPrimitive.Root>
  );
}
