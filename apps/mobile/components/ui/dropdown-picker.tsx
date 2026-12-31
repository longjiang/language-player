import { cn } from '@/lib/utils';
import { field } from './presentation';
import React from 'react';
import { Text } from 'react-native';
import { MenuView } from '@/components/ui/menu-view';
import { ChevronDown } from 'lucide-react-native';
import { Pressable } from '@/components/ui/pressable';
import { usePalette } from '@/hooks/use-palette';

interface DropdownPickerProps<T extends string> {
  value: T;
  options: T[];
  getLabel: (option: T) => string;
  onChange: (option: T) => void;
  /** Tighter trigger used inside dense toolbars. */
  compact?: boolean;
  /** Larger touch target for standalone selectors. */
  large?: boolean;
  /** Accessibility label for the trigger (defaults to the current value). */
  accessibilityLabel?: string;
}

/**
 * Native dropdown picker — a `UIMenu` on iOS and a `PopupMenu` on Android.
 *
 * This is *the* select control in the mobile app: it renders the platform's own
 * menu, whose options get a check mark on the selection, and it needs no
 * absolute positioning or modal. Extracted from the TV-shows screen so the
 * explore/channels filters (SPEC-140) use exactly the same control instead of
 * a third hand-rolled copy.
 */
export function DropdownPicker<T extends string>({
  value,
  options,
  getLabel,
  onChange,
  compact = false,
  large = false,
  accessibilityLabel,
}: DropdownPickerProps<T>) {
  const colors = usePalette();
  // `state: 'on'` is what makes the native menu show a check mark.
  const actions = options.map((option) => ({
    id: option,
    title: getLabel(option),
    state: (option === value ? 'on' : 'off') as 'on' | 'off',
  }));

  return (
    <MenuView
      onPressAction={({ nativeEvent }) => onChange(nativeEvent.event as T)}
      actions={actions}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? getLabel(value)}
        className={cn(field, 'flex-row items-center justify-between gap-1 active:bg-muted', compact ? 'px-2.5' : 'px-3')}
        style={{ height: compact ? 36 : large ? 44 : 40 }}
      >
        <Text className="shrink text-sm text-foreground" numberOfLines={1}>
          {getLabel(value)}
        </Text>
        <ChevronDown size={14} color={colors.mutedForeground} />
      </Pressable>
    </MenuView>
  );
}
