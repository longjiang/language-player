'use client';

import { SCALES, formatNumericLevel, primaryScale } from '@langplayer/shared';
import { levelBgClass } from '@/lib/level-colors';
import { cn } from '@/lib/utils';

/** The optional learner-level badge beside the Explore Media / Study Tools title. */
export function DashboardLevelBadge({
  level,
  l2Code,
  className,
}: {
  level: number | undefined;
  l2Code: string;
  className?: string;
}) {
  if (level == null) return null;
  const label = formatNumericLevel(level, primaryScale(l2Code)).short;
  return (
    <span
      title={label}
      className={cn(
        'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground',
        levelBgClass(level),
        className,
      )}
    >
      {label}
    </span>
  );
}

/**
 * Compact saved-word badge label: CEFR is lower-case without the scale prefix
 * ("b1"), Chinese always uses the HSK 2025 scale ("HSK 3"), and other scales
 * use their own compact label ("N4", "6.5").
 */
export function shortLevelLabel(level: number, l2Code: string): string {
  const base = l2Code.split('-')[0]!.toLowerCase();
  if (base === 'zh' || base === 'lzh') {
    return `HSK ${SCALES.hsk_2025.labels[level] ?? level}`;
  }
  const scale = primaryScale(l2Code);
  const short = formatNumericLevel(level, scale).short;
  const label = short.includes(' ') ? short.slice(short.indexOf(' ') + 1) : short;
  return scale === 'cefr' ? label.toLowerCase() : label;
}
