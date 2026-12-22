'use client';

/**
 * The Level Test result screen (SPEC-127 § The result).
 *
 * The level and its range are the claim; the strip shows shape; "show answers"
 * opens the run's own record. Everything on this screen is either measured
 * data or a plain statement of what the estimate rests on — no internal ids,
 * versions or dates.
 */

import { useId, useState } from 'react';
import { BookText, Check, ChevronDown, ChevronUp, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useT } from '@/hooks/use-t';
import { formatNumericLevel, primaryScale } from '@langplayer/shared';
import type { StoredLevelTestResult } from '@/lib/level-test';

interface LevelTestResultProps {
  result: StoredLevelTestResult;
  l2Code: string;
  l1Code: string;
  appliedLevel: number | undefined;
  onApply: (level: number) => void;
  onSeeWords: (level: number) => void;
  onRetake: () => void;
  onHistory?: () => void;
  readOnly?: boolean;
}

/** One row of the review list. */
function AnswerRow({
  head,
  chosen,
  answer,
  correct,
}: {
  head: string;
  chosen?: string;
  answer: string;
  correct: boolean;
}) {
  const t = useT();
  return (
    <li className="flex gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-sm">
      <span className="mt-0.5 shrink-0">
        {correct ? (
          <Check className="h-4 w-4 text-green-600" aria-hidden />
        ) : (
          <X className="h-4 w-4 text-destructive" aria-hidden />
        )}
      </span>
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium text-foreground">{head}</p>
        <p className="text-muted-foreground">
          <span className="sr-only">{t('level_test.answer_chosen')}: </span>
          {chosen ?? '—'}
        </p>
        {!correct && (
          <p className="text-foreground">
            <span className="text-muted-foreground">{t('level_test.answer_key')}: </span>
            {answer}
          </p>
        )}
      </div>
    </li>
  );
}

export function LevelTestResultView({
  result,
  l2Code,
  appliedLevel,
  onApply,
  onSeeWords,
  onRetake,
  onHistory,
  readOnly = false,
}: LevelTestResultProps) {
  const t = useT();
  const [showAnswers, setShowAnswers] = useState(false);
  const answersId = useId();

  // Labels are per level, on the L2's own scale, with CEFR standing in only
  // where that scale has no label (JLPT level 7 → C2, hence "N1–C2"). That mix
  // is intended: the far end genuinely has no JLPT equivalent.
  const scaleId = primaryScale(l2Code);
  const label = (numeric: number) => formatNumericLevel(numeric, scaleId).short;

  const alreadyApplied = appliedLevel === result.level;
  const rows = result.responses ?? [];

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 pt-8 sm:pt-10">
      <div className="space-y-1 text-center">
        <h1 className="text-3xl font-semibold text-foreground">
          {t('level_test.result_title', { level: label(result.level) })}
        </h1>
        {result.levelLow !== result.levelHigh && (
          <>
            <p className="text-sm text-muted-foreground">
              {t('level_test.result_range', {
                low: label(result.levelLow),
                high: label(result.levelHigh),
              })}
            </p>
            <p className="text-xs text-muted-foreground">{t('level_test.range_note')}</p>
          </>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex items-end justify-between gap-1" aria-hidden>
          {result.bands.map((band) => {
            const rung = result.ladder.find((entry) => entry.numeric === band.numeric);
            const active = band.numeric >= result.levelLow && band.numeric <= result.levelHigh;
            return (
              <div key={band.numeric} className="flex flex-1 flex-col items-center gap-1">
                <div className="flex h-24 w-full items-end rounded bg-muted/40">
                  <div
                    className={active ? 'w-full rounded bg-primary' : 'w-full rounded bg-muted-foreground/40'}
                    style={{ height: `${Math.max(4, Math.round(band.p * 100))}%` }}
                  />
                </div>
                <span className={active ? 'text-xs font-medium text-foreground' : 'text-xs text-muted-foreground'}>
                  {rung ? formatNumericLevel(band.numeric, scaleId).short.split(' ').slice(-1)[0] : band.numeric}
                </span>
              </div>
            );
          })}
        </div>
        <p className="text-center text-xs text-muted-foreground">
          {t('level_test.measured_on', { count: String(result.answered) })}
        </p>
      </div>

      {!readOnly && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Button variant="outline" className="h-auto min-h-12 w-full whitespace-normal px-4 py-3 text-center text-base" onClick={() => onSeeWords(result.level)}>
            <BookText className="h-4 w-4 shrink-0" aria-hidden />
            {t('level_test.see_words', { level: label(result.level) })}
          </Button>
          <Button
            size="lg"
            className="h-auto min-h-12 w-full whitespace-normal px-4 py-3 text-center text-base"
            onClick={() => onApply(result.level)}
            disabled={alreadyApplied}
          >
            <Check className="h-4 w-4 shrink-0" aria-hidden />
            {alreadyApplied ? t('level_test.applied') : t('level_test.apply', { level: label(result.level) })}
          </Button>
        </div>
      )}

      {rows.length > 0 && (
        <div className="space-y-3">
          <div className="flex justify-center">
          <Button
            variant="ghost"
            aria-expanded={showAnswers}
            aria-controls={answersId}
            onClick={() => setShowAnswers((open) => !open)}
            className="h-auto min-h-11 gap-1.5 whitespace-normal px-3 py-2 text-center"
          >
            {showAnswers ? t('level_test.hide_answers') : t('level_test.show_answers')}
            {showAnswers ? <ChevronUp className="h-4 w-4 shrink-0" aria-hidden /> : <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />}
          </Button>
          </div>
          <div id={answersId} hidden={!showAnswers}>
            {showAnswers && (
              <ul className="space-y-1.5">
                {rows.map((row) => (
                  <AnswerRow key={`${row.head}-${row.band}`} head={row.head} chosen={row.chosen} answer={row.answer} correct={row.correct} />
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {!readOnly && (
        <div className="flex flex-wrap items-center justify-center gap-x-1">
          {onHistory && (
            <>
              <Button variant="ghost" className="h-auto min-h-11 whitespace-normal px-3 text-center text-muted-foreground hover:text-foreground hover:underline" onClick={onHistory}>
                {t('level_test.past_scores')}
              </Button>
              <span aria-hidden className="text-muted-foreground">·</span>
            </>
          )}
          <Button variant="ghost" className="h-auto min-h-11 whitespace-normal px-3 text-center text-muted-foreground hover:text-foreground hover:underline" onClick={onRetake}>
            {t('level_test.retake')}
          </Button>
        </div>
      )}
      <div className="flex flex-col items-center gap-1">
        <p className="text-center text-xs text-muted-foreground">{t('level_test.disclaimer')}</p>
        <p className="text-center text-xs text-muted-foreground">
          {result.scale === 'cefr'
            ? t('level_test.provenance_bands')
            : t('level_test.provenance_syllabus', {
                scale: result.scale === 'hsk_2010' ? 'HSK 2010' : 'HSK 2025',
              })}
        </p>
      </div>
    </div>
  );
}
