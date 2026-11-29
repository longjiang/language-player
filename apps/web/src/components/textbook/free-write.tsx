'use client';

import React from 'react';
import { useBlankDraft } from './use-blank-draft';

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

  return (
    <textarea
      value={field.value}
      onChange={(e) => field.onChange(e.target.value)}
      onCompositionStart={field.onCompositionStart}
      onCompositionEnd={(e) => field.onCompositionEnd(e.currentTarget.value)}
      onBlur={field.onBlur}
      rows={rows}
      className="w-full resize-y rounded-lg border border-border bg-card p-3 text-base leading-relaxed text-foreground outline-none focus:border-primary"
    />
  );
}

/**
 * Note-taking into titled cards.
 *
 * D ➏: the student listens and writes notes under five topics. The workbook
 * pre-fills the 路线 card's first two lines as a worked example, so the cards are
 * blank inputs the student continues rather than a pre-filled field.
 */
export function NoteCards({ cards }: { cards: Array<{ blankId: string; title: string }> }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {cards.map((card) => (
        <div key={card.blankId} className="flex flex-col gap-1.5 rounded-lg border border-border p-3">
          <span className="text-sm font-medium text-foreground">{card.title}</span>
          <FreeWrite blankId={card.blankId} rows={4} />
        </div>
      ))}
    </div>
  );
}
