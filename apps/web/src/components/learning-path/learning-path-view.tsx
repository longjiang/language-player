'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { baseCode } from '@langplayer/utils';
import {
  learningPathStops,
  supportsHskScale,
} from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { useProgress } from '@/hooks/use-progress';
import { flagEmoji, languageName } from '@/lib/language-data';
import { scaleFromSearchParams } from '@/lib/learning-path';
import { HskScalePills } from './hsk-scale-pills';
import { MethodologyNote } from './methodology-note';
import { useStudySummary } from '@/hooks/use-study-summary';
import { StudySummaryCue } from '@/components/study-time/summary-content';
import { LearningPathRouteMap } from './route-map';

interface LearningPathViewProps {
  l1: string;
  l2: string;
}

/**
 * Study → Learning Path (SPEC-129).
 *
 * A client view so the learner's level (`progress`, hydrated from localStorage or
 * the server) can load after hydration without adding a request-time API to the
 * `[l1]/[l2]` shell (ADR-0051). The stops, labels, hours and milestones all come
 * from shared code; the scale is the URL's `?scale=` (D2).
 */
export function LearningPathView({ l1, l2 }: LearningPathViewProps) {
  const t = useT();
  const { l1: l1Meta, l2: l2Meta } = useLanguage();
  const searchParams = useSearchParams();
  const scale = scaleFromSearchParams(searchParams);
  const l2Code = baseCode(l2);
  const { level, loaded } = useProgress(l2Code);

  const stops = useMemo(() => learningPathStops(l2, scale), [l2, scale]);
  const study = useStudySummary(l2);
  const l2Name = languageName(l2Meta.code, l1Meta.code);
  const showScale = supportsHskScale(l2);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8">
      <header className="mb-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="flex items-center gap-3 text-2xl font-bold text-foreground">
            <span aria-hidden="true" className="text-3xl leading-none">
              {flagEmoji(l2Meta.code)}
            </span>
            {t('path.title', { l2: l2Name })}
          </h1>
          {showScale && <HskScalePills value={scale} />}
        </div>
        <p className="mt-2 text-sm text-muted-foreground">{t('path.estimate_note')}</p>
        {loaded && level === undefined && (
          <Link
            href={`/${l1}/${l2}/level-setup`}
            className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary underline underline-offset-2"
          >
            {t('path.set_level')}
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        )}
      </header>

      {study.summary && <StudySummaryCue state={study} locale={l1} compact />}
      <LearningPathRouteMap l2={l2} scale={scale} stops={stops} level={level} logged={study.summary?.lifetime.byLevel} locale={l1} />

      <footer className="mt-6 border-t border-border pt-6">
        {showScale && (
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            {scale === '2010' ? t('path.note_2010') : t('path.note_2025')}{' '}
            {t('path.hsk_definition')}
          </p>
        )}
        <MethodologyNote />
      </footer>
    </div>
  );
}
