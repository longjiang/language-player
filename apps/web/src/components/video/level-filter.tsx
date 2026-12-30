'use client';

import { feedback, focusRing, chip } from '@/components/ui/presentation';
import { cn } from '@/lib/utils';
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

  const levels: { value: ExplorePillSelection; label: string; colorClass: string }[] = [
    { value: 0, label: t('filter.all'), colorClass: 'bg-primary' },
    ...([1, 2, 3, 4, 5, 6, 7] as const).map(value => ({
      value, label: formatNumericLevel(value, scale).short, colorClass: levelBgClass(value),
    })),
  ];
  if (showKids) levels.push({ value: 'kids', label: t('filter.kids'), colorClass: levelBgClass(1) });

  return (
    <div className={cn('flex flex-wrap items-center', compact ? 'gap-1' : 'gap-2')}>
      {levels.map(({ value, label, colorClass }) => {
        const selected = selection === value;
        return (
          <button
            key={value}
            type="button"
            onClick={() => onChange(value)}
            aria-pressed={selected}
            data-state={selected ? 'on' : 'off'}
            className={cn(
              'rounded-full font-medium', compact ? 'px-2 py-1 text-xs' : 'px-3.5 py-1.5 text-sm',
              focusRing, feedback,
              selected
                ? [colorClass, 'text-primary-foreground shadow-sm ring-2 ring-foreground/40 ring-offset-1 ring-offset-background']
                : chip,
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
