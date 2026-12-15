import React, { forwardRef } from 'react';
import { Pressable as RNPressable, type PressableProps, type View } from 'react-native';
import { isNativeMenuTapSuppressed } from '@/lib/menu-tap-guard';

/**
 * App-wide Pressable with a default pressed state.
 *
 * React Native's Pressable renders no visual feedback on its own. Most
 * interactive elements in the app were raw Pressables with no `active:`
 * class or pressed style, so taps felt dead. This wrapper applies a subtle
 * opacity dim (active:opacity-70) whenever the caller hasn't supplied their
 * own pressed feedback (`active:` class or a style function).
 */
export const Pressable = forwardRef<View, PressableProps>(function Pressable(
  { className, style, onPress, ...props },
  ref,
) {
  const hasOwnFeedback =
    (typeof className === 'string' && className.includes('active:')) ||
    typeof style === 'function';
  const mergedClassName = hasOwnFeedback
    ? className
    : `${className ?? ''} active:opacity-70`.trim();
  // Defense in depth for the native-menu dismissal tap (react-native#58983)
  // alongside the root MenuTapShield.
  const guardedOnPress = onPress
    ? (event: Parameters<NonNullable<PressableProps['onPress']>>[0]) => {
        if (isNativeMenuTapSuppressed()) return;
        onPress(event);
      }
    : undefined;
  return <RNPressable ref={ref} className={mergedClassName} style={style} {...props} onPress={guardedOnPress} />;
});
