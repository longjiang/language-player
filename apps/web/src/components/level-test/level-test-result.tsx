'use client';

/** The Level Test result screen (SPEC-127 § The result). */

import { Button } from '@/components/ui/button';
import { useT } from '@/hooks/use-t';
import { formatNumericLevel, primaryScale } from '@langplayer/shared';
import { roundToSignificant } from '@langplayer/utils';
import type { StoredLevelTestResult } from '@/lib/level-test';

interface LevelTestResultProps {
  result: StoredLevelTestResult;
  l2Code: string;
  l1Code: string;
  appliedLevel: number | undefined;
  cooldownDays: number;
  onApply: (level: number) => void;
  onSeeWords: (level: number) => void;
  onRetake: () => void;
}

export function LevelTestResultView({
  result,
  l2Code,
  appliedLevel,
  cooldownDays,
  onApply,
  onSeeWords,
  onRetake,
}: LevelTestResultProps) {
  const t = useT();
  const scaleId = primaryScale(l2Code);
  const label = (numeric: number) => formatNumericLevel(numeric, scaleId).short;

  const size = result.size;
  const known = size ? roundToSignificant(size.known) : 0;
  const sizeLow = size ? roundToSignificant(size.low) : 0;
  const sizeHigh = size ? roundToSignificant(size.high) : 0;
  const sizeText = !size
    ? ''
    : size.denominator === 'syllabus'
      ? t('level_test.size_syllabus', {
          known: String(known),
          benchmark: String(size.benchmark),
          scale: result.scale === 'hsk_2010' ? 'HSK 2010' : 'HSK 2025',
        })
      : t('level_test.size_frequency', {
          known: String(known),
          benchmark: String(size.benchmark),
        });
  const alreadyApplied = appliedLevel === result.level;
  const canRetake = cooldownDays === 0;

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6">
      <div className="space-y-1 text-center">
        <h1 className="text-3xl font-semibold text-foreground">
          {t('level_test.result_title', { level: label(result.level) })}
        </h1>
        {result.levelLow !== result.levelHigh && (
          <p className="text-sm text-muted-foreground">
            {t('level_test.result_range', {
              low: label(result.levelLow),
              high: label(result.levelHigh),
            })}
          </p>
        )}
      </div>

      {size && (
        <div className="rounded-lg border border-border bg-card p-4 text-center">
          <p className="text-lg font-medium text-foreground">{sizeText}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('level_test.size_range', { low: String(sizeLow), high: String(sizeHigh) })}
          </p>
        </div>
      )}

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

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          className="flex-1"
          onClick={() => onApply(result.level)}
          disabled={alreadyApplied}
        >
          {alreadyApplied ? t('level_test.applied') : t('level_test.apply', { level: label(result.level) })}
        </Button>
        <Button variant="outline" className="flex-1" onClick={() => onSeeWords(result.level)}>
          {t('level_test.see_words', { level: label(result.level) })}
        </Button>
      </div>

      <div className="flex flex-col items-center gap-1">
        <Button variant="ghost" onClick={onRetake} disabled={!canRetake}>
          {canRetake ? t('level_test.retake') : t('level_test.retake_wait', { days: cooldownDays })}
        </Button>
        <p className="text-center text-xs text-muted-foreground">{t('level_test.disclaimer')}</p>
        <p className="text-center text-xs text-muted-foreground">
          {result.scale === 'cefr'
            ? t('level_test.provenance_bands', { version: result.scaleVersion ?? '' })
            : t('level_test.provenance_syllabus', {
                scale: result.scale === 'hsk_2010' ? 'HSK 2010' : 'HSK 2025',
              })}
        </p>
      </div>
    </div>
  );
}
