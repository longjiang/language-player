'use client';

import {
  formatNumericLevel,
  getLevelLabelWithFallback,
  primaryScale,
} from '@langplayer/shared';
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
 * Compact saved-word badge label: CEFR uses its bare band ("B1"), Chinese
 * always uses the HSK 2025 scale ("HSK 3"), and other scales use their own
 * existing short label ("N4", "6.5") from the shared level helpers.
 */
export function shortLevelLabel(level: number, l2Code: string): string {
  const base = l2Code.split('-')[0]!.toLowerCase();
  if (base === 'zh' || base === 'lzh') {
    const { prefix, label } = getLevelLabelWithFallback(level, 'hsk_2025');
    return `${prefix} ${label}`;
  }
  return getLevelLabelWithFallback(level, primaryScale(l2Code)).label;
}
