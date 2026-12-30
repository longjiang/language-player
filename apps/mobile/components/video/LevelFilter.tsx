import { useLanguage } from '@/contexts/LanguageContext';
import { Check } from 'lucide-react-native';
import { ICON_ON_PRIMARY } from '@/lib/theme-colors';
import { chip } from '@/components/ui/presentation';
import { cn } from '@/lib/utils';
import React from 'react';
import { Text, ScrollView } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { formatNumericLevel, primaryScale, type ExplorePillSelection } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { e2e } from '@/lib/e2e';
import { levelBgClass } from '@/lib/level-colors';

interface LevelFilterProps {
  /** Active content pill: `0` = All, `1`–`7` = level, `'kids'` = Kids.
   *  Kids and a level are mutually exclusive, so the whole group is one value
   *  (persisted per-L2 in `settings_v2` — see SPEC-004). */
  selection: ExplorePillSelection;
  onChange: (selection: ExplorePillSelection) => void;
  /** ISO 639-1 language code for language-specific level labels (HSK, JLPT, etc.) */
  l2Code: string;
}

const LEVELS = [1, 2, 3, 4, 5, 6, 7];

export function LevelFilter({ selection, onChange, l2Code }: LevelFilterProps) {
  const { l1Lang } = useLanguage();
  const t = useT();
  const scale = primaryScale(l2Code);

  const options: { value: ExplorePillSelection; label: string; fill: string }[] = [
    { value: 0, label: t('filter.all'), fill: 'bg-primary' },
    ...LEVELS.map(value => ({ value, label: formatNumericLevel(value, scale).short, fill: levelBgClass(value) })),
    { value: 'kids', label: t('filter.kids'), fill: levelBgClass(1) },
  ];

  return (
    <ScrollView
      horizontal
      style={{ direction: l1Lang.direction }}
      showsHorizontalScrollIndicator={false}
      className="min-h-12 flex-grow-0"
      contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, gap: 6, alignItems: 'center' }}
    >
      {options.map(({ value, label, fill }) => {
        const active = value === selection;
        return (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(value)}
            className={cn(chip, 'min-h-10 flex-row items-center gap-1 px-3 py-1.5',
              active && ['border-transparent active:opacity-80', fill])}
            {...e2e('level-filter-' + (value || 'all'))}
          >
            {active && <Check size={14} strokeWidth={3} color={ICON_ON_PRIMARY} />}
            <Text className={cn('text-sm', active ? 'font-bold text-primary-foreground' : 'font-medium text-muted-foreground')}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
