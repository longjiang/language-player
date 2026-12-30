import React from 'react';
import { useColorScheme } from 'nativewind';
import { compositeOver, hslChannelsToRgb, lightSemantic, darkSemantic, rgbToHex } from '@langplayer/shared';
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
// Match the lightest stop of the web destructive button. White text on
// the unshaded red misses AA. Keep the existing semantic palette unchanged.
function destructiveFill(palette: typeof lightSemantic, ink: string) {
  return rgbToHex(compositeOver(hslChannelsToRgb(ink), hslChannelsToRgb(palette.destructive), 0.2));
}
const destructive = {
  light: { backgroundColor: destructiveFill(lightSemantic, lightSemantic.foreground) },
  dark: { backgroundColor: destructiveFill(darkSemantic, darkSemantic.background) },
};

const buttonVariants = {
  default: 'bg-primary active:bg-primary/90 shadow-sm shadow-primary/20',
  destructive: 'active:opacity-95 shadow-sm shadow-foreground/5',
  outline: 'border border-muted-foreground/80 bg-card active:border-highlight-foreground active:bg-muted',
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
  link: 'text-highlight-foreground underline',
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
  style,
  ...props
}: ButtonProps) {
  const theme = useColorScheme().colorScheme === 'dark' ? 'dark' : 'light';
  const fill = destructive[theme];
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
      style={variant !== 'destructive' ? style : typeof style === 'function'
        ? state => [fill, style(state)]
        : [fill, style]}
      {...props}
    />
  );
}
