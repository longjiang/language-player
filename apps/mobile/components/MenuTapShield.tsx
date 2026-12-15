import React from 'react';
import { View } from 'react-native';
import { isNativeMenuTapSuppressed } from '@/lib/menu-tap-guard';

/**
 * Root touch shield for native menus. While a native menu is open (and for a
 * short window after it closes), claim starter touches here so the dismissal
 * tap cannot activate any control underneath — Pressable, Button, or a raw
 * React Native touchable. The native menu itself lives above this tree and is
 * unaffected.
 */
export function MenuTapShield({ children }: { children: React.ReactNode }) {
  return (
    <View
      style={{ flex: 1 }}
      onStartShouldSetResponderCapture={() => isNativeMenuTapSuppressed()}
    >
      {children}
    </View>
  );
}
