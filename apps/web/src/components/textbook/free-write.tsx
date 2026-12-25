'use client';

import React from 'react';
import { FilePenLine } from 'lucide-react';
import { useBlankDraft } from './use-blank-draft';
import { TextbookTokenizedText as TokenizedText } from './textbook-tokenized-text';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { glyphEms } from '@langplayer/utils';
import { useTaskFeedback } from './task-feedback';

/**
 * An open writing surface.
 *
 * Backed by a `free` blank, which is recorded but never scored — there is no
 * correct answer to a free-writing prompt, and grading one would be worse than
 * not asking. The student's text still persists with the rest of the attempt, on a
 * pause rather than on every keystroke, and an IME composition is not written until it
 * finishes (`useBlankDraft`).
 */
export function FreeWrite({ blankId, rows = 6 }: { blankId: string; rows?: number }) {
  const field = useBlankDraft(blankId);
  const t = useT();
  const openFeedback = useTaskFeedback();

  return (
    <div className="flex flex-col gap-1.5">
      <textarea
        value={field.value}
        onChange={(e) => field.onChange(e.target.value)}
        onCompositionStart={field.onCompositionStart}
        onCompositionEnd={(e) => field.onCompositionEnd(e.currentTarget.value)}
        onBlur={field.onBlur}
        rows={rows}
        className="w-full resize-y rounded-lg border border-border bg-card p-3 text-base leading-relaxed text-foreground outline-none focus:border-primary"
      />
      {/* Per text area, not per task: a multi-card writing task reviews the card
          this button was pressed in (SPEC-122 § Tasks). Sits below the area,
          right-aligned, so it never covers the text or the resize handle. */}
      {openFeedback && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => openFeedback(field.value)}
            disabled={!field.value.trim()}
            title={t('action.corrective_feedback')}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
          >
            <FilePenLine className="h-3 w-3" aria-hidden />
            {t('action.corrective_feedback')}
          </button>
        </div>
      )}
    </div>
  );
}

/** A fixed card heading (D ➎'s five printed topics). */
function FixedCardHeading({ title }: { title: string }) {
  const { l2 } = useLanguage();
  return (
    <h3 className="text-base font-semibold text-primary">
      【<TokenizedText text={title} l2Code={l2.code} />】
    </h3>
  );
}

/**
 * A card heading the student writes (D ➏), so they choose their own structure.
 *
 * The field is a `free` blank like the note below it, so the heading persists, syncs and is
 * read back by ➐'s recall. `_______` is the placeholder; the brackets are the workbook's
 * category marks, kept around whatever the student calls the section.
 */
function EditableCardHeading({ blankId }: { blankId: string }) {
  const t = useT();
  const field = useBlankDraft(blankId);
  // The field is only as wide as its text, so the blank and the `_______` line are the same
  // width; it starts at the placeholder's width and grows with the heading. `glyphEms` is the
  // app's CJK-aware estimate (a Han glyph is one em, everything else about half).
  const width = `${Math.max(glyphEms('_______'), glyphEms(field.value)) + 0.5}em`;

  return (
    <h3 className="flex items-baseline text-base font-semibold text-primary">
      {'【'}
      <input
        value={field.value}
        onChange={(e) => field.onChange(e.target.value)}
        onCompositionStart={field.onCompositionStart}
        onCompositionEnd={(e) => field.onCompositionEnd(e.currentTarget.value)}
        onBlur={field.onBlur}
        aria-label={t('label.note_heading')}
        placeholder="_______"
        style={{ width }}
        className="mx-1 border-0 bg-transparent px-0 text-base font-semibold text-primary outline-none placeholder:text-primary/40"
      />
      {'】'}
    </h3>
  );
}

/**
 * Note-taking into titled cards.
 *
 * D ➎/➏: the student writes notes under five topics. A card's heading is either printed
 * (D ➎: primary, bold, tokenized `【…】`) or written by the student (D ➏: an editable
 * `【_______】` heading, so they decide how to structure the talk). D ➎'s 路线 card also
 * starts from the workbook's first two lines (`BlankSpec.prefill`).
 */
export function NoteCards({
  cards,
}: {
  cards: Array<{ blankId: string; title?: string; headingBlankId?: string }>;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {cards.map((card) => (
        <div key={card.blankId} className="flex flex-col gap-1.5 rounded-lg border border-border p-3">
          {card.headingBlankId ? (
            <EditableCardHeading blankId={card.headingBlankId} />
          ) : card.title ? (
            <FixedCardHeading title={card.title} />
          ) : null}
          <FreeWrite blankId={card.blankId} rows={4} />
        </div>
      ))}
    </div>
  );
}
