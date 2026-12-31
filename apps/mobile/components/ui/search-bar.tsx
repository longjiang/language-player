import { field } from './presentation';
import React, { forwardRef } from 'react';
import { View, ActivityIndicator, TextInput, type TextInputProps } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { Search, X } from 'lucide-react-native';
import { usePalette } from '@/hooks/use-palette';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/contexts/LanguageContext';
import { cn } from '@/lib/utils';

export interface SearchBarProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  /** Called on submit (return key). Optional. */
  onSubmit?: () => void;
  /** Called when the clear button is pressed. Defaults to clearing value. */
  onClear?: () => void;
  loading?: boolean;
  /** Size adaptations for tight widgets and large bookshelf controls. */
  size?: 'default' | 'compact' | 'large';
  /** Outer layout classes, e.g. flex-1 or mb-3. */
  className?: string;
  /** Match icons and placeholder when the surrounding palette is scoped. */
  mutedColor?: string;
  /** Extra props for the actual native input (autoFocus, testID, IME…). */
  inputProps?: Partial<TextInputProps>;
}

/**
 * The border/background wraps the entire search control: passive magnifier
 * at the physical left, editable text, and clear action at the physical right.
 * Separately labelled submit/sort buttons belong outside this control.
 */
export const SearchBar = forwardRef<TextInput, SearchBarProps>(function SearchBar({
  value,
  onChangeText,
  placeholder,
  onSubmit,
  onClear,
  loading,
  size = 'default',
  className,
  mutedColor,
  inputProps,
}, ref) {
  const t = useT();
  const { l2Lang } = useLanguage();
  const colors = usePalette();
  const muted = mutedColor ?? colors.mutedForeground;
  const label = placeholder ?? t('placeholder.dictionary_search', { language: t(`lang.${l2Lang.code}`) });
  const disabled = inputProps?.editable === false;
  const { style: inputStyle, className: inputClassName, ...restInputProps } = inputProps ?? {};

  return (
    <View
      className={cn(
        field, 'w-full min-w-0 flex-row items-center',
        size === 'compact' ? 'h-8' : size === 'large' ? 'h-11' : 'h-9',
        disabled && 'opacity-50',
        className,
      )}
      style={{ direction: 'ltr' }}
    >
      <View pointerEvents="none" accessible={false} className="pl-2.5 pr-1.5">
        <Search size={size === 'compact' ? 14 : 16} color={muted} />
      </View>
      <TextInput
        ref={ref}
        className={cn(
          'min-w-0 flex-1 self-stretch border-b-2 border-transparent py-1 pr-2 text-foreground focus:border-highlight-foreground',
          size === 'compact' ? 'text-xs' : 'text-sm leading-5',
          inputClassName,
        )}
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        placeholder={label}
        placeholderTextColor={muted}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        {...restInputProps}
        clearButtonMode="never"
        underlineColorAndroid="transparent"
        style={[{ writingDirection: 'auto' }, inputStyle]}
      />
      {loading && (
        <ActivityIndicator size="small" color={muted} className="mr-2" />
      )}
      {value.length > 0 && (
        <Pressable
          onPress={onClear ?? (() => onChangeText(''))}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={t('action.clear')}
          hitSlop={4}
          className="h-full w-9 items-center justify-center rounded-md active:bg-muted"
        >
          <X size={16} color={muted} />
        </Pressable>
      )}
    </View>
  );
});
