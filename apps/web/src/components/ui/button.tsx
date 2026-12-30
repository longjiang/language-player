import { cn } from '@/lib/utils';
import { focusRing } from './presentation';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

const buttonVariants = cva(
  [
    'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold disabled:pointer-events-none disabled:opacity-50 disabled:shadow-none',
    'motion-safe:transition-[background-color,border-color,color,box-shadow,transform] motion-safe:duration-150 motion-safe:ease-out motion-safe:active:scale-[.98] motion-safe:active:duration-100',
    focusRing,
  ],
  {
    variants: {
      variant: {
        default: 'lp-action bg-primary text-primary-foreground shadow-sm shadow-primary/25 hover:bg-primary/90 hover:shadow-md hover:shadow-primary/20 active:shadow-none',
        // Darken the fill, keeping white labels at AA in both palettes.
        destructive: 'bg-destructive bg-gradient-to-b from-foreground/20 to-foreground/25 dark:from-background/20 dark:to-background/25 text-destructive-foreground shadow-sm hover:from-foreground/25 hover:to-foreground/30 dark:hover:from-background/25 dark:hover:to-background/30',
        outline: 'border border-muted-foreground/80 bg-card text-foreground shadow-sm hover:border-highlight-foreground hover:bg-highlight/30 hover:text-highlight-foreground',
        secondary: 'bg-secondary text-secondary-foreground shadow-sm hover:bg-highlight/50 hover:text-highlight-foreground',
        ghost: 'hover:bg-highlight/40 hover:text-highlight-foreground active:bg-highlight/60',
        link: 'text-highlight-foreground underline decoration-1 underline-offset-4 hover:decoration-2 focus-visible:decoration-2',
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
