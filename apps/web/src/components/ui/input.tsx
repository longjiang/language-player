import * as React from 'react';

import { cn } from '@/lib/utils';

/**
 * Shared text input (SPEC-142 Task 7).
 *
 * The canonical control style shared with mobile `Input`: compact 36px
 * height, web-specific border and surface (SPEC-046 §4), muted
 * placeholder, and a high-contrast purple focus ring. The web previously used the reader
 * search input's bespoke class string directly; this primitive extracts it so
 * the Workbench and production inputs use the same component.
 */
export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', ...props }, ref) => {
    return (
      <input
        ref={ref}
        type={type}
        className={cn(
          'flex h-9 w-full min-w-0 lp-field rounded-lg border px-3 py-1 text-sm text-foreground shadow-sm motion-safe:transition-colors motion-safe:ease-out placeholder:text-muted-foreground hover:border-muted-foreground focus:border-highlight-foreground focus:outline-none focus:ring-2 focus:ring-highlight-foreground focus:ring-offset-1 focus:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50',
          className,
        )}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';

export { Input };
