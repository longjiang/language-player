import { segment, segmentLabel } from '@/components/ui/presentation';
import React from 'react';
import { View, Text } from 'react-native';
import { Pressable } from '@/components/ui/pressable';

type SegmentedRowProps<T extends string> = {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  renderLabel: (v: T) => string;
  renderIcon?: (v: T, selected: boolean) => React.ReactNode;
};

export function SegmentedRow<T extends string>({
  options,
  value,
  onChange,
  renderLabel,
  renderIcon,
}: SegmentedRowProps<T>) {
  return (
    <View className="flex-row flex-wrap gap-1 rounded-xl border border-border bg-muted p-1">
      {options.map((opt) => (
        <Pressable
          key={opt}
          accessibilityRole="button"
          accessibilityState={{ selected: value === opt }}
          onPress={() => onChange(opt)}
          className={`min-h-11 min-w-16 flex-1 items-center justify-center gap-1 rounded-lg px-1 py-2 ${segment(value === opt)}`}
        >
          {renderIcon?.(opt, value === opt)}
          <Text className={`text-center text-sm ${segmentLabel(value === opt)}`}>
            {renderLabel(opt)}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
