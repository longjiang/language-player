import React from 'react';
import type { PressableProps } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { cn } from '@/lib/utils';

/**
 * App-wide Button — NativeWind port of the web shadcn Button. One button
 * look everywhere; variants + sizes match the web primitive.
 *
 * SPEC-160 adapts the web hierarchy with native press feedback.
 * Text color is NOT inherited in React Native, so pair the label with
 * `buttonTextClass(variant, size)`:
 *
 *   <Button variant="default"><Text className={buttonTextClass('default')}>Save</Text></Button>
 */
const buttonVariants = {
  default: 'bg-primary active:bg-primary/90 shadow-sm shadow-primary/20',
  destructive: 'bg-destructive active:bg-destructive/90 shadow-sm shadow-foreground/5',
  outline: 'border border-border bg-card active:border-highlight-foreground/60 active:bg-muted',
  secondary: 'bg-secondary active:bg-secondary/80 shadow-sm shadow-foreground/5',
  ghost: 'active:bg-muted',
  link: '',
} as const;

const buttonSizes = {
  default: 'h-10 px-4 py-2',
  xs: 'h-8 rounded-lg px-2.5',
  sm: 'h-9 rounded-lg px-3',
  lg: 'h-11 rounded-xl px-8',
  icon: 'h-10 w-10',
} as const;

export type ButtonVariant = keyof typeof buttonVariants;
export type ButtonSize = keyof typeof buttonSizes;

/** Label color classes per variant — pair with `<Button>` labels. */
const buttonTextColors = {
  default: 'text-primary-foreground',
  destructive: 'text-destructive-foreground',
  outline: 'text-foreground',
  secondary: 'text-secondary-foreground',
  ghost: 'text-foreground',
  link: 'text-highlight-foreground',
} as const;

/** Label size classes: only `xs` differs from the default `text-sm`. */
const buttonTextSizes: Record<ButtonSize, string> = {
  default: 'text-sm',
  xs: 'text-xs',
  sm: 'text-sm',
  lg: 'text-sm',
  icon: 'text-sm',
};

export function buttonTextClass(
  variant: ButtonVariant = 'default',
  size: ButtonSize = 'default',
): string {
  return `font-semibold ${buttonTextSizes[size] ?? buttonTextSizes.default} ${
    buttonTextColors[variant] ?? buttonTextColors.default
  }`;
}

export interface ButtonProps extends PressableProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  className,
  variant = 'default',
  size = 'default',
  ...props
}: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      className={cn(
        'flex-row items-center justify-center gap-2 rounded-xl',
        props.disabled && 'opacity-50',
        buttonVariants[variant],
        buttonSizes[size],
        className,
      )}
      {...props}
    />
  );
}
