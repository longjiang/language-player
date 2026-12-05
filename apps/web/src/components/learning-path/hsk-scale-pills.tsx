'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  LEARNING_PATH_SCALES,
  type LearningPathScale,
} from '@langplayer/shared';
import { useT } from '@/hooks/use-t';

/**
 * The HSK 2025 / HSK 2010 switch (SPEC-129 D2). Same pills as the grammar
 * browser and word list; `?scale=2010` selects the old syllabus and the 2025
 * default is omitted so a plain URL stays clean.
 */
export function HskScalePills({ value }: { value: LearningPathScale }) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const setScale = (next: LearningPathScale) => {
    const params = new URLSearchParams(searchParams.toString());
    if (next === '2025') params.delete('scale');
    else params.set('scale', next);
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  return (
    <div
      role="radiogroup"
      aria-label={t('label.scale')}
      className="inline-flex rounded-full border border-border bg-muted p-0.5"
    >
      {LEARNING_PATH_SCALES.map((scale) => {
        const active = scale === value;
        return (
          <button
            key={scale}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setScale(scale)}
            className={`rounded-full px-3 py-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              active
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            HSK {scale}
          </button>
        );
      })}
    </div>
  );
}
