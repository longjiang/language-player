'use client';

import { formatNumericLevel, primaryScale } from '@langplayer/shared';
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
