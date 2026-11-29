'use client';

import React, { useCallback, useSyncExternalStore } from 'react';
import { indexToCircled } from '@langplayer/textbooks';
import { SpellCharInput } from '@/components/review/spell-char-input';
import { useTextbookTask } from './task-provider';
import { InlineTrackButton } from './inline-track-button';
import { useT } from '@/hooks/use-t';

/**
 * Dictation: one numbered item typed into boxed per-character fields.
 *
 * Wraps the SRS review page's `SpellCharInput` rather than reimplementing it.
 * That component is deliberately IME-safe — a single real text field whose value
 * is distributed one character per box — which is exactly what dictation needs
 * and is the kind of thing that is easy to get subtly wrong twice.
 *
 * The box count comes from `expectedLength`, which for dictation is the
 * workbook's printed box count rather than the answer length.
 *
 * **A wrong item shows the sentence it was meant to be, once the task has been checked.** E ➊/➋
 * are the one part of the book with no transcript on offer — the recording says the sentence the
 * student has to write, so a transcript is the answer key with a play button (SPEC-095
 * § Transcript) — and without this reveal a wrong dictation was simply marked wrong: the student
 * never learned what had actually been said. The reveal is the same `Correct answer:` treatment a
 * typed blank gets, and it appears only for a wrong item, only after checking.
 */
export function DictationField({ blankId }: { blankId: string }) {
  const ctx = useTextbookTask();
  const t = useT();
  const blank = ctx?.task.blanks?.[blankId];

  const getValue = useCallback(() => ctx!.store.getValue(blankId), [ctx, blankId]);
  const value = useSyncExternalStore(ctx!.store.subscribe, getValue, getValue);

  const getResult = useCallback(() => ctx!.store.getResult(), [ctx]);
  const result = useSyncExternalStore(ctx!.store.subscribe, getResult, getResult);

  if (!blank) return null;

  const n = Number(blankId.replace(/^b/, ''));
  const label = Number.isFinite(n) ? indexToCircled(n) : blankId;
  const blankResult = result?.blanks.find((entry) => entry.blankId === blankId);
  const reveal = blankResult && !blankResult.correct ? blank.answer : null;

  return (
    // The row keeps its original shape — the numeral, then the input at its intrinsic width.
    // `SpellCharInput` centres its boxes inside whatever width it is given, so stretching this
    // row (which a `flex-1` wrapper did) moved every row's boxes to the middle of the page.
    // The reveal therefore goes on its own line, indented past the numeral.
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-2">
        <span className="w-5 shrink-0 pt-1.5 text-sm text-muted-foreground" aria-hidden>
          {label}
        </span>
        <SpellCharInput
          value={value}
          onChange={(next) => ctx!.store.setValue(blankId, next)}
          // Enter has no submit semantics inside a task (the shell owns submit),
          // so this is a no-op rather than a nav action.
          onSubmit={() => {}}
          expectedLength={blank.expectedLength ?? blank.answer.length}
          label={`${t('action.hint')} ${label}`}
          firstCharPlaceholder={value ? undefined : blank.answer.charAt(0)}
        />
      </div>
      {reveal && (
        <p className="pl-7 text-sm font-medium text-green-600">
          {t('review.spell_correct_answer', { answer: reveal })}
        </p>
      )}
    </div>
  );
}

/**
 * A dictation stimulus: numbered items, each a boxed field.
 *
 * Each item's recording is played from a control beside it — E ➊/➋ anchor one
 * track per item — so a student hears the word and types it without leaving the
 * row.
 */
export function Dictation({ ids }: { ids: string[] }) {
  const ctx = useTextbookTask();
  return (
    <div className="flex flex-col gap-3">
      {ids.map((id) => (
        <div key={id} className="flex items-center gap-2">
          <InlineTrackButton tracks={ctx?.task.blanks?.[id]?.audio} />
          <DictationField blankId={id} />
        </div>
      ))}
    </div>
  );
}
