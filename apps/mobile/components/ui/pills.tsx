import React from 'react';
import { View, Text } from 'react-native';
import { Pressable } from '@/components/ui/pressable';

/**
 * The app's pill / segmented control.
 *
 * Extracted from the Study → Word List screen (SPEC-126) when the grammar browser (SPEC-119 §
 * Mobile port) needed the same control: both screens are filter-first browsers and their level,
 * scale and view choices are the same interaction. One implementation keeps them identical.
 */

export function Pill({
  label,
  active,
  onPress,
  disabled = false,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  /** A cascading option whose parent has not been chosen yet (SPEC-119 § Advanced search). */
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ checked: active, disabled }}
      className={`rounded-full border px-2.5 py-1 ${
        active ? 'border-primary bg-primary' : 'border-border'
      } ${disabled ? 'opacity-50' : ''}`}
    >
      <Text
        className={`text-xs ${active ? 'text-primary-foreground' : 'text-muted-foreground'}`}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function Pills<T extends string>({
  options,
  value,
  onChange,
  label,
  disabled = false,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  label?: string;
  /** Disables every pill in the group (a cascading filter whose parent is unset). */
  disabled?: boolean;
}) {
  return (
    <View
      className="flex-row flex-wrap gap-1.5"
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
    >
      {options.map((option) => (
        <Pill
          key={option.value || 'all'}
          label={option.label}
          active={value === option.value}
          onPress={() => onChange(option.value)}
          disabled={disabled}
        />
      ))}
    </View>
  );
}
