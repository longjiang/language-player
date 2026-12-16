import React, { useMemo } from 'react';
import { Text, ScrollView } from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { formatNumericLevel, primaryScale, type ExplorePillSelection } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { e2e } from '@/lib/e2e';
import { levelPillClass } from '@/lib/level-colors';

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
  const t = useT();
  const scale = primaryScale(l2Code);

  const labels = useMemo(
    () => LEVELS.map((l) => formatNumericLevel(l, scale).short),
    [scale],
  );

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      className="h-12 flex-grow-0"
      contentContainerStyle={{ paddingHorizontal: 16, gap: 6, alignItems: 'center' }}
    >
      <Pressable
        onPress={() => onChange(0)}
        className={`rounded-full px-3.5 py-1.5 ${selection === 0 ? 'bg-primary' : 'bg-muted'}`}
        {...e2e('level-filter-all')}
      >
        <Text className={`text-sm font-medium ${selection === 0 ? 'text-primary-foreground' : 'text-muted-foreground'}`}>
          {t('filter.all')}
        </Text>
      </Pressable>
      {LEVELS.map((l, i) => {
        const active = selection === l;
        return (
          <Pressable
            key={l}
            onPress={() => onChange(l)}
            className={`rounded-full px-3.5 py-1.5 ${active ? levelPillClass(l) : 'bg-muted'}`}
            {...e2e(`level-filter-${l}`)}
          >
            <Text className={`text-sm font-medium ${active ? 'text-primary-foreground' : 'text-muted-foreground'}`}>
              {labels[i]}
            </Text>
          </Pressable>
        );
      })}
      <Pressable
        onPress={() => onChange('kids')}
        className={`rounded-full px-3.5 py-1.5 ${selection === 'kids' ? levelPillClass(1) : 'bg-muted'}`}
        {...e2e('level-filter-kids')}
      >
        <Text className={`text-sm font-medium ${selection === 'kids' ? 'text-primary-foreground' : 'text-muted-foreground'}`}>
          {t('filter.kids')}
        </Text>
      </Pressable>
    </ScrollView>
  );
}
