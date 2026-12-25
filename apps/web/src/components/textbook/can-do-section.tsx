'use client';

import type { LessonMeta } from '@langplayer/textbooks';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { TextbookTokenizedText as TokenizedText } from './textbook-tokenized-text';
import { useInstructionTranslation } from './use-instruction-translation';

/**
 * The **Can-Do** section that closes a lesson (SPEC-123).
 *
 * It appears on the last task of a lesson only, and it is the lesson's own objective handed back
 * to the student: the line that says the lesson is finished, then the workbook's CAN-DO statement
 * in a card. Both lines are authored L2 content on `LessonMeta` — the statement already existed
 * for the book's table of contents, and the intro is authored beside it so no unit numeral is
 * computed at render time.
 *
 * Styled as the **Focus on Form** section is (SPEC-121): an `h2` section heading, the L2 line
 * tokenized so any word opens the dictionary, and a card for the statement itself. The intro's
 * translation follows the instruction rule — support under the content, shown when
 * `display.translation` is on — while the card's translation is always shown, as a grammar chip's
 * is: the card *is* the explanation, not a line of instructions.
 */
export function CanDoSection({ lesson }: { lesson: LessonMeta }) {
  const t = useT();
  const { l1, l2 } = useLanguage();
  const { getL2 } = useSettingsContext();

  const intro = lesson.canDoIntro ?? '';
  const statement = lesson.canDo ?? '';

  const showTranslation = getL2(l2.code).display.translation;
  const introTranslation = useInstructionTranslation(intro, l1.code, l2.code, showTranslation);
  // Always on: the learner is being told what they can now do, and the translation is what
  // makes that legible — the same reasoning as a Focus on Form chip's example (SPEC-121).
  const statementTranslation = useInstructionTranslation(statement, l1.code, l2.code, true);

  // A lesson without a statement has nothing to hand back, so the section is absent rather than
  // a heading over an empty card.
  if (!statement) return null;

  return (
    <section className="border-t border-border pt-5" aria-labelledby="can-do-heading">
      <h2 id="can-do-heading" className="text-2xl font-semibold tracking-tight text-foreground">
        {t('title.can_do')}
      </h2>
      {intro && (
        <>
          <div className="mt-4 text-sm text-foreground">
            <TokenizedText text={intro} l2Code={l2.code} />
          </div>
          {introTranslation && (
            <p className="mt-1 text-xs text-muted-foreground">{introTranslation}</p>
          )}
        </>
      )}
      {/* The card the statement sits in, in the grammar card's shape: a bordered surface on the
          card background, so it reads as the lesson's summary rather than another instruction. */}
      <div className="mt-4 rounded-lg border border-border bg-card p-3">
        <div className="text-base leading-relaxed text-foreground">
          <TokenizedText text={statement} l2Code={l2.code} />
        </div>
        {statementTranslation && (
          <p className="mt-1 text-xs italic text-muted-foreground">{statementTranslation}</p>
        )}
      </div>
    </section>
  );
}
