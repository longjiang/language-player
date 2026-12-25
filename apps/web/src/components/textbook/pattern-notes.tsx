'use client';

import React, { useMemo } from 'react';
import { emphasisRanges, type PatternNotesStimulus } from '@langplayer/textbooks';
import { TextbookTokenizedText as TokenizedText } from './textbook-tokenized-text';
import { useLanguage } from '@/providers/language-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { DialoguePassage } from './dialogue-passage';
import { useTextListTranslation } from './use-text-list-translation';

/**
 * The workbook's *Focus on Form* usage notes (C ➎).
 *
 * Three patterns, each printed as a one-line explanation and the example exchanges it comes
 * from. The two halves are treated differently, and that is the whole point of the component:
 *
 *  - **The explanation is instructional prose.** It is L2, its key phrase is set in bold, and
 *    its L1 machine translation sits under it — the same rule the task instructions follow
 *    (SPEC-095 § Instructions). No L1 is authored, so it cannot drift from the L2 line.
 *  - **The examples are never translated.** They *are* the language being taught: a
 *    translation under 那就下班车吧 hands over the pattern the student is meant to infer, the
 *    same reason the dictation tasks print a recording instead of its transcript.
 *
 * The bold spans arrive as `**…**` in the content and are converted to `FormatRange`s against
 * the stripped text, which `TokenizedText` applies per token — so the emphasized words stay
 * tappable instead of becoming styled fragments that re-tokenize on their own. The ranges are
 * memoised because the mobile comparator compares `formats` by reference.
 *
 * The explanations go through one translation request for the whole page, not one per note.
 */
export function PatternNotes({ stimulus }: { stimulus: PatternNotesStimulus }) {
  const { l1, l2 } = useLanguage();
  const { getL2 } = useSettingsContext();
  const showTranslation = getL2(l2.code).display.translation;

  const notes = useMemo(() => stimulus.items.map((item) => emphasisRanges(item.text)), [stimulus]);

  const translations = useTextListTranslation(
    notes.map((note) => note.text),
    l1.code,
    l2.code,
    showTranslation,
  );

  return (
    <section className="flex flex-col gap-6">
      {stimulus.items.map((item, index) => {
        const note = notes[index]!;
        const translation = translations?.[index];
        return (
          <article key={index} className="flex flex-col gap-2">
            <h3 className="text-lg leading-relaxed font-medium text-foreground">
              <TokenizedText text={note.text} formats={note.formats} l2Code={l2.code} />
            </h3>
            {translation ? (
              <p className="text-sm text-muted-foreground">{translation}</p>
            ) : null}
            {/* The examples: speaker-labelled, tokenized, and deliberately not translated. */}
            <div className="rounded-md border-l-2 border-primary/40 pl-3">
              <DialoguePassage dialogue={{ kind: 'dialogue', lines: item.examples }} />
            </div>
          </article>
        );
      })}
    </section>
  );
}
