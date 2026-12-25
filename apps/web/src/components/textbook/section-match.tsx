'use client';

import React, { useCallback, useMemo, useSyncExternalStore } from 'react';
import {
  emphasisRanges,
  indexToCircled,
  stripEmphasis,
  type SectionMatchStimulus,
} from '@langplayer/textbooks';
import { TextbookTokenizedText as TokenizedText } from './textbook-tokenized-text';
import { useLanguage } from '@/providers/language-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { useT } from '@/hooks/use-t';
import { useTextbookTask } from './task-provider';
import { useTextListTranslation } from './use-text-list-translation';
import { DialoguePassage } from './dialogue-passage';

/**
 * The workbook's dialogue-analysis task (C ➏).
 *
 * The exercise is **tagging**, not filling: the six parts of a ticket purchase print first as
 * the reference, then the ➍ dialogue appears cut into six consecutive runs, each headed by a
 * `<select>` that names the part that run belongs to. A word bank at the foot of the page
 * would be a screen away from the run being tagged and would not say which run an answer
 * belongs to, which is the shape SPEC-095 gives banks and the shape this task must not have.
 *
 * A run's tag is a `choose` blank whose answer is a part's circled numeral. Nothing else in
 * the task is answered — the dialogue is display text — so the six dropdowns are the whole
 * response and Check answers grades them.
 *
 * The parts, their printed branch lines and the 想一想 box are instructional prose, so they are
 * tokenized L2 with machine translations underneath (one request for the page); the dialogue
 * runs are the text under analysis and are not translated, as a transcript's lines are not.
 */
export function SectionMatch({ stimulus }: { stimulus: SectionMatchStimulus }) {
  const { l1, l2 } = useLanguage();
  const { getL2 } = useSettingsContext();
  const t = useT();
  const showTranslation = getL2(l2.code).display.translation;

  const parts = useMemo(
    () =>
      stimulus.parts.map((part) => ({
        text: emphasisRanges(part.text),
        lines: (part.lines ?? []).map((line) => emphasisRanges(line)),
      })),
    [stimulus],
  );
  const thinking = useMemo(
    () => (stimulus.thinking ? emphasisRanges(stimulus.thinking) : null),
    [stimulus],
  );

  /**
   * The prose that has an L1 line, flattened into the one list the request takes.
   *
   * `slots` records where each piece landed, so translation `n` is applied to the string that
   * produced it rather than by re-deriving indexes at render time — the parts carry a variable
   * number of branch lines.
   */
  const { inputs, slots, thinkingSlot } = useMemo(() => {
    const list: string[] = [];
    const partSlots = stimulus.parts.map((part) => {
      const text = list.push(part.text) - 1;
      const lines = (part.lines ?? []).map((line) => list.push(line) - 1);
      return { text, lines };
    });
    const thinkingIndex = stimulus.thinking ? list.push(stimulus.thinking) - 1 : -1;
    return { inputs: list, slots: partSlots, thinkingSlot: thinkingIndex };
  }, [stimulus]);

  const translations = useTextListTranslation(inputs, l1.code, l2.code, showTranslation);

  const options = useMemo(
    () =>
      stimulus.parts.map((part, index) => {
        const numeral = indexToCircled(index + 1);
        return { value: numeral, label: `${numeral} ${stripEmphasis(part.text)}` };
      }),
    [stimulus],
  );

  return (
    <section className="flex flex-col gap-6">
      {/* The parts, in the workbook's order: what the runs are tagged with. */}
      <ol className="flex flex-col gap-3">
        {stimulus.parts.map((part, index) => {
          const rendered = parts[index]!;
          const translation = translations?.[slots[index]!.text];
          return (
            <li key={index} className="flex flex-col gap-1">
              <div className="flex items-start gap-2">
                <span
                  className="mt-0.5 w-5 shrink-0 text-sm font-semibold text-primary"
                  aria-hidden
                >
                  {indexToCircled(index + 1)}
                </span>
                <div className="min-w-0 flex-1 text-foreground">
                  <TokenizedText
                    text={rendered.text.text}
                    formats={rendered.text.formats}
                    l2Code={l2.code}
                  />
                </div>
              </div>
              {translation ? (
                <p className="pl-7 text-sm text-muted-foreground">{translation}</p>
              ) : null}
              {rendered.lines.map((line, lineIndex) => {
                const lineTranslation = translations?.[slots[index]!.lines[lineIndex]!];
                return (
                  <div key={lineIndex} className="pl-7">
                    <div className="text-foreground">
                      <TokenizedText
                        text={line.text}
                        formats={line.formats}
                        l2Code={l2.code}
                      />
                    </div>
                    {lineTranslation ? (
                      <p className="text-sm text-muted-foreground">{lineTranslation}</p>
                    ) : null}
                  </div>
                );
              })}
            </li>
          );
        })}
      </ol>

      {/* The dialogue, cut into the runs the student tags. */}
      <div className="flex flex-col gap-4">
        {stimulus.sections.map((section, index) => (
          <div
            key={section.blankId}
            className="flex flex-col gap-2 rounded-md border border-border p-3"
          >
            <SectionSelect
              blankId={section.blankId}
              options={options}
              // Six identical controls need to be told apart, and the run itself has no
              // printed number.
              ariaLabel={`${t('msg.section_match_pick')} ${index + 1}/${stimulus.sections.length}`}
            />
            <DialoguePassage dialogue={{ kind: 'dialogue', lines: section.lines }} />
          </div>
        ))}
      </div>

      {/* The workbook's 想一想 callout: a question to think about, with no space to answer it. */}
      {thinking ? (
        <aside className="flex flex-col gap-1 rounded-md border border-primary/40 bg-primary/5 p-3">
          <div className="text-foreground">
            <TokenizedText text={thinking.text} formats={thinking.formats} l2Code={l2.code} />
          </div>
          {translations?.[thinkingSlot] ? (
            <p className="text-sm text-muted-foreground">{translations[thinkingSlot]}</p>
          ) : null}
        </aside>
      ) : null}
    </section>
  );
}

/**
 * One run's tag.
 *
 * Its own component so each dropdown subscribes to its own blank: the parent never holds the
 * six answers, so picking in one cannot re-render the other five or the dialogue they head.
 */
function SectionSelect({
  blankId,
  options,
  ariaLabel,
}: {
  blankId: string;
  options: { value: string; label: string }[];
  ariaLabel: string;
}) {
  const ctx = useTextbookTask()!;
  const t = useT();

  const getValue = useCallback(() => ctx.store.getValue(blankId), [ctx, blankId]);
  const value = useSyncExternalStore(ctx.store.subscribe, getValue, getValue);

  const getResult = useCallback(() => ctx.store.getResult(), [ctx]);
  const result = useSyncExternalStore(ctx.store.subscribe, getResult, getResult);
  const blankResult = result?.blanks.find((entry) => entry.blankId === blankId);
  const answer = ctx.task.blanks?.[blankId]?.answer ?? '';

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        value={value}
        aria-label={ariaLabel}
        onChange={(event) => ctx.store.setValue(blankId, event.target.value)}
        className={`max-w-full rounded-md border bg-background px-2 py-1 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
          blankResult
            ? blankResult.correct
              ? 'border-green-600'
              : 'border-destructive'
            : 'border-border'
        }`}
      >
        <option value="">{t('msg.please_select_option')}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {blankResult && !blankResult.correct ? (
        <span className="text-sm font-medium text-green-600">
          {t('review.spell_correct_answer', { answer })}
        </span>
      ) : null}
    </div>
  );
}
