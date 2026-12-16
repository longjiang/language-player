import React from 'react';
import type { PressableProps } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { cn } from '@/lib/utils';

/**
 * App-wide Button — NativeWind port of the web shadcn Button. One button
 * look everywhere; variants + sizes match the web primitive.
 *
 * SPEC-142 Task 7 aligns the shared size/radius/token surface with the web
 * Button: `rounded-lg` base, `xs`/`sm`/`lg`/`icon` sizes, and matching
 * destructive/outline/ghost token classes. Interaction state is still
 * platform-specific (`active:` here, `hover:` on web) and shadows remain the
 * native per-platform treatment.
 *
 * Text color is NOT inherited in React Native, so pair the label with
 * `buttonTextClass(variant, size)`:
 *
 *   <Button variant="default"><Text className={buttonTextClass('default')}>Save</Text></Button>
 */
const buttonVariants = {
  default: 'bg-primary active:bg-primary/90 shadow-sm shadow-black/5',
  destructive: 'bg-destructive active:bg-destructive/90 shadow-sm shadow-black/5',
  outline: 'border border-input bg-background active:bg-accent shadow-sm shadow-black/5',
  secondary: 'bg-secondary active:bg-secondary/80 shadow-sm shadow-black/5',
  ghost: 'active:bg-accent',
  link: '',
} as const;

const buttonSizes = {
  default: 'h-10 px-4 py-2',
  xs: 'h-8 rounded-md px-2.5',
  sm: 'h-9 rounded-md px-3',
  lg: 'h-11 rounded-lg px-8',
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
  link: 'text-primary',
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
  return `font-medium ${buttonTextSizes[size] ?? buttonTextSizes.default} ${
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
      className={cn(
        'flex-row items-center justify-center gap-2 rounded-lg',
        props.disabled && 'opacity-50',
        buttonVariants[variant],
        buttonSizes[size],
        className,
      )}
      {...props}
    />
  );
}
