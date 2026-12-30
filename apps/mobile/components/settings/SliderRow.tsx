import React from 'react';
import { Platform, View, Text } from 'react-native';
import Slider from '@react-native-community/slider';
import { nativeSliderShift } from '@/lib/native-slider-values';
import { ICON_MUTED, ICON_PRIMARY } from '@/lib/theme-colors';

type SliderRowProps = {
  label: string;
  desc?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onValueChange: (v: number) => void;
  valueDisplay?: string;
  hideEndpoints?: boolean;
  leftLabel?: string;
  rightLabel?: string;
  centerLabel?: string;
};

export function SliderRow({
  label,
  desc,
  value,
  min,
  max,
  step = 1,
  onValueChange,
  valueDisplay,
  leftLabel,
  rightLabel,
  centerLabel,
  hideEndpoints = false,
}: SliderRowProps) {
  const shift = nativeSliderShift(min, Platform.OS === 'ios');
  return (
    <View className="py-2.5">
      <View className="flex-row items-center justify-between mb-2">
        <Text className="text-sm font-medium text-foreground">{label}</Text>
        <Text className="text-lg font-semibold text-foreground tabular-nums">
          {valueDisplay ?? value}
        </Text>
      </View>
      {desc ? <Text className="self-start text-xs text-muted-foreground mb-2">{desc}</Text> : null}
      <Slider
        accessibilityLabel={label}
        accessibilityValue={shift ? { min, max, now: value, text: valueDisplay ?? String(value) } : undefined}
        style={{ width: '100%', height: 40 }}
        minimumValue={min + shift}
        maximumValue={max + shift}
        step={step}
        value={value + shift}
        onValueChange={(nativeValue) => onValueChange(nativeValue - shift)}
        minimumTrackTintColor={ICON_PRIMARY}
        maximumTrackTintColor={ICON_MUTED}
        thumbTintColor={ICON_PRIMARY}
      />
      {/* Match the native slider’s physical min/max ends, independent of the interface language. */}
      {!hideEndpoints && <View style={{ direction: "ltr" }} className="flex-row justify-between -mt-1">
        <Text className="text-xs text-muted-foreground">{leftLabel ?? String(min)}</Text>
        {centerLabel ? (
          <Text className="text-xs text-muted-foreground">{centerLabel}</Text>
        ) : null}
        <Text className="text-xs text-muted-foreground">{rightLabel ?? String(max)}</Text>
      </View>}
    </View>
  );
}
