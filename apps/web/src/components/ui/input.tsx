import * as React from 'react';

import { cn } from '@/lib/utils';

/**
 * Shared text input (SPEC-142 Task 7).
 *
 * The canonical control style shared with mobile `Input`: compact 36px
 * height, `rounded-md`, `border-input`, tokenized background/text, muted
 * placeholder, and a primary focus ring. The web previously used the reader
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
          'flex h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-sm transition-colors placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30',
          className,
        )}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';

export { Input };
