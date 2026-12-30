import { field } from './presentation';
import React from 'react';
import { TextInput, type TextInputProps } from 'react-native';
import { usePalette } from '@/hooks/use-palette';
import { cn } from '@/lib/utils';

export function Input({ className, ...props }: TextInputProps) {
  const colors = usePalette();

  return (
    <TextInput
      className={cn(
        field, 'h-9 w-full min-w-0 px-3 py-1 text-sm leading-5 text-foreground focus:border-highlight-foreground',
        'placeholder:text-muted-foreground',
        props.editable === false && 'opacity-50',
        className,
      )}
      placeholderTextColor={colors.mutedForeground}
      {...props}
    />
  );
}

/**
 * Multi-line text input — stock react-native-reusables/shadcn defaults:
 * min-h-16, top-aligned, no fixed height so editors can grow (flex-1 via
 * className). Replaces raw `<TextInput multiline textAlignVertical="top">`.
 */
export function Textarea({ className, style, ...props }: TextInputProps) {
  const colors = usePalette();
  return (
    <TextInput
      multiline
      className={cn(
        field, 'min-h-16 w-full px-3 py-2 text-sm text-foreground focus:border-highlight-foreground',
        'placeholder:text-muted-foreground',
        props.editable === false && 'opacity-50',
        className,
      )}
      style={[{ textAlignVertical: 'top' }, style]}
      placeholderTextColor={colors.mutedForeground}
      {...props}
    />
  );
}
