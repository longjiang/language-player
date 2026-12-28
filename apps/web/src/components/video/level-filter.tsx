'use client';

import { useMemo } from 'react';
import { useT } from '@/hooks/use-t';
import { formatNumericLevel, primaryScale, type ExplorePillSelection } from '@langplayer/shared';
import { levelBgClass } from '@/lib/level-colors';

interface LevelFilterProps {
  /** Active content pill: `0` = All, `1`–`7` = level, `'kids'` = Kids.
   *  Kids and a level are mutually exclusive, so the whole group is one value
   *  (persisted per-L2 in `settings_v2` — see SPEC-004). */
  selection: ExplorePillSelection;
  onChange: (selection: ExplorePillSelection) => void;
  /** ISO 639-1 language code for language-specific level labels (HSK, JLPT, etc.) */
  l2Code?: string;
  compact?: boolean;
  showKids?: boolean;
}

export function LevelFilter({ selection, onChange, l2Code, compact = false, showKids = true }: LevelFilterProps) {
  const t = useT();
  const scale = l2Code ? primaryScale(l2Code) : 'cefr';

  const levels = useMemo(
    () => [
      {
        value: 0 as const,
        label: t('filter.all'),
        colorClass: 'bg-primary text-primary-foreground',
      },
      ...([1, 2, 3, 4, 5, 6, 7] as const).map((value) => ({
        value,
        label: formatNumericLevel(value, scale).short,
        colorClass: `${levelBgClass(value)} text-primary-foreground`,
      })),
    ],
    [scale, t],
  );

  return (
    <div className={`flex flex-wrap items-center ${compact ? "gap-1" : "gap-2"}`}>
      {levels.map(({ value, label, colorClass }) => {
        const isSelected = selection === value;

        return (
          <button
            key={label}
            onClick={() => onChange(value)}
            data-state={isSelected ? 'on' : 'off'}
            className={`rounded-full ${compact ? "px-2 py-1 text-xs" : "px-3.5 py-1.5 text-sm"} font-medium transition-all ${
              isSelected
                ? `${colorClass} shadow-sm`
                : 'bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground'
            }`}
          >
            {label}
          </button>
        );
      })}
      {showKids && <button
        onClick={() => onChange('kids')}
        data-state={selection === 'kids' ? 'on' : 'off'}
        className={`rounded-full ${compact ? "px-2 py-1 text-xs" : "px-3.5 py-1.5 text-sm"} font-medium transition-all ${
          selection === 'kids'
            ? levelBgClass(1) + ' text-primary-foreground shadow-sm'
            : 'bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground'
        }`}
      >
        {t('filter.kids')}
      </button>}
    </div>
  );
}
