import { cn } from '@/lib/utils';
import { focusRing } from './presentation';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

const buttonVariants = cva(
  [
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold disabled:pointer-events-none disabled:opacity-50',
    'motion-safe:transition-[background-color,border-color,color,box-shadow,transform] motion-safe:duration-150 motion-safe:ease-out motion-safe:active:scale-[.98] motion-safe:active:duration-100',
    focusRing,
  ],
  {
    variants: {
      variant: {
        default: 'lp-action bg-primary text-primary-foreground shadow-sm shadow-primary/25 hover:bg-primary/90 hover:shadow-md hover:shadow-primary/20 active:shadow-none',
        // Darken the fill, keeping white labels at AA in both palettes.
        destructive: 'bg-destructive bg-gradient-to-b from-surface-dark/20 to-surface-dark/25 text-destructive-foreground shadow-sm hover:from-surface-dark/25 hover:to-surface-dark/30',
        outline: 'border border-border bg-card shadow-sm hover:border-highlight-foreground/60 hover:bg-highlight/30 hover:text-highlight-foreground',
        secondary: 'bg-secondary text-secondary-foreground shadow-sm hover:bg-highlight/50 hover:text-highlight-foreground',
        ghost: 'hover:bg-highlight/40 hover:text-highlight-foreground active:bg-highlight/60',
        link: 'text-highlight-foreground underline-offset-4 hover:underline focus-visible:underline',
      },
      size: {
        default: 'h-10 px-4 py-2',
        xs: 'h-8 rounded-lg px-2.5 text-xs',
        sm: 'h-9 rounded-lg px-3',
        lg: 'h-11 rounded-xl px-8',
        icon: 'h-10 w-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => {
    return (
      <button className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
