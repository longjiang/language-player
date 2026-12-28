'use client';

import {
  Check,
  Headphones,
  MessageSquare,
  SpellCheck,
  Trophy,
  type LucideIcon,
} from 'lucide-react';
import {
  learningPathExamForStop,
  studyTimeDuration,
  type LearningPathExam,
  type LearningPathScale,
  type LearningPathStop,
} from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { levelTextStyle } from '@/lib/level-colors';

interface RouteMapProps {
  logged?: Record<string, number>;
  locale?: string;
  l2: string;
  scale: LearningPathScale;
  stops: LearningPathStop[];
  /** The learner's 1–7 level, or undefined when none is set. */
  level: number | undefined;
}

/**
 * The vertical "train route" (SPEC-129). Each stop is a level-coloured rail
 * segment with a dot; the learner's stop pulses and carries "You are here".
 * Only the rail and dots use the level palette — text and icons use the
 * semantic tokens.
 */
export function LearningPathRouteMap({ l2, scale, stops, level, logged, locale = 'en' }: RouteMapProps) {
  return (
    <ol className="relative m-0 list-none p-0">
      {stops.map((stop, index) => (
        <RouteStop
          key={stop.numeric}
          stop={stop}
          loggedMs={logged?.[String(stop.numeric)] ?? 0}
          locale={locale}
          exam={learningPathExamForStop(l2, stop.numeric, scale)}
          level={level}
          isLast={index === stops.length - 1}
        />
      ))}
    </ol>
  );
}

function RouteStop({
  stop,
  level,
  exam,
  isLast,
  loggedMs,
  locale,
}: {
  loggedMs: number;
  locale: string;
  stop: LearningPathStop;
  level: number | undefined;
  exam: LearningPathExam | null;
  isLast: boolean;
}) {
  const t = useT();
  const passed = level !== undefined && stop.numeric < level;
  const current = level === stop.numeric;

  return (
    <li
      data-level={stop.numeric}
      className={`relative ps-12 ${isLast ? '' : 'pb-10'}`}
    >
      {/* Rail segment: from this dot to the next, and alongside the last block. */}
      <span
        aria-hidden="true"
        data-rail={stop.numeric}
        className="absolute start-[14px] top-8 bottom-0 w-1 rounded-full"
        style={{
          backgroundColor: stop.hexColor,
          opacity: level === undefined || passed || current ? 1 : 0.35,
        }}
      />

      {/* The stop dot. */}
      <span
        aria-hidden="true"
        className="absolute start-0 top-0 z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 bg-background"
        style={{
          borderColor: stop.hexColor,
          backgroundColor: passed || current ? stop.hexColor : undefined,
        }}
      >
        {passed && <Check className="h-4 w-4 text-background" />}
        {current && <span className="h-2.5 w-2.5 rounded-full bg-background" />}
      </span>

      {/* Pulsing halo on the learner's stop (reduced motion: static ring). */}
      {current && (
        <span
          aria-hidden="true"
          className="learning-path-pulse pointer-events-none absolute start-0 top-0 h-8 w-8 rounded-full border-2"
          style={{ borderColor: stop.hexColor }}
        />
      )}

      <div aria-current={current ? 'step' : undefined}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold" style={levelTextStyle(stop.numeric)}>
            {t('path.level_title', {
              category: t('level.name', { level: stop.numeric }),
              level: stop.label,
            })}
          </h2>
          {current && (
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
              {t('path.you_are_here')}
            </span>
          )}
        </div>

        <p className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-foreground">
          <span><span className="font-medium">{t('path.time_investment')}:</span>{' '}{t('path.hours_range', { low: stop.range.low, high: stop.range.high })}</span>
        </p>
        {loggedMs > 0 && <p className="mt-1 text-sm font-medium text-primary">{t('study_time.time_logged', { time: studyTimeDuration(loggedMs, locale, t) })}</p>}

        <Activity
          icon={SpellCheck}
          label={t('path.vocabulary_syntax')}
          value={t('path.hours_approx', { num: stop.activities.vocabulary })}
        />
        <Activity
          icon={Headphones}
          label={t('path.input_audio_text')}
          value={t('path.hours_approx', { num: stop.activities.input })}
        />
        <Activity
          icon={MessageSquare}
          label={t('path.conversation_practice')}
          value={t('path.hours_approx', { num: stop.activities.conversation })}
        />

        {exam && (
          <div className="relative mt-3 flex items-start gap-2 text-sm">
            <span
              aria-hidden="true"
              className="absolute top-0.5 h-5 w-5 rounded-full"
              style={{ insetInlineStart: '-42px', backgroundColor: stop.hexColor }}
            />
            <Trophy className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground" />
            <span className="text-foreground">
              <span className="font-medium">{t('path.milestone')}:</span>{' '}
              <a
                href={exam.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline underline-offset-2"
              >
                {t('path.pass_exam', {
                  exam: t(exam.titleKey, exam.titleValues),
                })}
              </a>
            </span>
          </div>
        )}
      </div>
    </li>
  );
}

function Activity({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  return (
    <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
      <Icon className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
      <span className="font-medium text-foreground">{label}:</span>
      <span>{value}</span>
    </p>
  );
}
