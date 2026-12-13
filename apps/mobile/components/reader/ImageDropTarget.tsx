import React, { useState } from 'react';
import { View, type ViewProps, type NativeSyntheticEvent } from 'react-native';
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';

export interface ImageDrop {
  images: { uri: string; fileName: string; mimeType: string }[];
  failed: number;
}

const NativeTarget = requireOptionalNativeModule('ImageDrop')
  ? requireNativeViewManager<ViewProps & {
      onHoverChange: (event: NativeSyntheticEvent<{ active: boolean }>) => void;
      onImages: (event: NativeSyntheticEvent<ImageDrop>) => void;
    }>('ImageDrop')
  : null;

export function ImageDropTarget({ children, style, onDrop }: React.PropsWithChildren<{
  style?: ViewProps['style'];
  onDrop: (drop: ImageDrop) => void;
}>) {
  const [active, setActive] = useState(false);
  if (!NativeTarget) return <View style={style}>{children}</View>;
  return (
    <NativeTarget
      style={style}
      onHoverChange={event => setActive(event.nativeEvent.active)}
      onImages={event => onDrop(event.nativeEvent)}
    >
      {children}
      {active && <View pointerEvents="none" className="absolute inset-0 rounded-lg border-2 border-primary bg-primary/10" />}
    </NativeTarget>
  );
}
