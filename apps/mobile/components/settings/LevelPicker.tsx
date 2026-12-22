import React, { useMemo } from 'react';
import { Text } from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import { MenuView } from '@/components/ui/menu-view';
import { primaryScale, getLevelLabelWithFallback } from '@langplayer/shared';
import { Pressable } from '@/components/ui/pressable';
import { ICON_MUTED } from '@/lib/theme-colors';

/**
 * The 1–7 level menu, shared by the profile and the level step (onboarding and
 * the switch prompt), so all three read the same labels.
 */
export function LevelPicker({
  l2Code,
  value,
  onChange,
  unsetLabel,
  t,
}: {
  l2Code: string;
  value: number | undefined;
  onChange: (level: number) => void;
  unsetLabel?: string;
  t: (key: string) => string;
}) {
  const scaleId = primaryScale(l2Code);

  const options = useMemo(() => {
    const result = [];
    for (let num = 1; num <= 7; num++) {
      const { label, prefix } = getLevelLabelWithFallback(num, scaleId);
      result.push({ value: num, label: `${prefix} ${label}` });
    }
    return result;
  }, [scaleId]);

  const selectedLabel = value ? options.find((option) => option.value === value)?.label : null;

  const actions = options.map((option) => ({
    id: String(option.value),
    title: option.label,
    state: (value === option.value ? 'on' : 'off') as 'on' | 'off',
  }));

  return (
    <MenuView
      onPressAction={({ nativeEvent }) => onChange(Number(nativeEvent.event))}
      actions={actions}
    >
      <Pressable className="flex-row items-center justify-between rounded-lg border border-border bg-card px-3 py-2.5">
        <Text className={`text-sm ${selectedLabel ? 'text-foreground' : 'text-muted-foreground'}`}>
          {selectedLabel ?? (unsetLabel ?? t('msg.select_your_level'))}
        </Text>
        <ChevronDown size={16} color={ICON_MUTED} />
      </Pressable>
    </MenuView>
  );
}
