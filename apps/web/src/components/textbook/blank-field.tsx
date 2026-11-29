'use client';

import React, { useCallback, useSyncExternalStore } from 'react';
import { indexToCircled, type BlankSpec } from '@langplayer/textbooks';
import { glyphEms } from '@langplayer/utils';
import { useTextbookTask } from './task-provider';
import { useT } from '@/hooks/use-t';
import { InlineImageSlot } from './inline-image-slot';
import { CarriedSlot } from './carried-slot';
import { SelfCheck } from './self-check';
import { PictureBlankCell } from './picture-blank-cell';
import { useBlankChoice } from './blank-choice';
import { useBlankDraft } from './use-blank-draft';
import { bankInDialog } from '@langplayer/textbooks';
import { ChevronDown } from 'lucide-react';

/** The workbook identifies questions by circled numeral; blanks share that index. */
function blankLabel(blank: BlankSpec): string {
  const n = Number(blank.id.replace(/^b/, ''));
  return Number.isFinite(n) ? indexToCircled(n) : blank.id;
}

/**
 * One interactive blank, rendered inline in the tokenized passage.
 *
 * Rendered as a *sibling* of `TokenSpan` rather than inside a token, so the
 * words on either side stay tappable for the dictionary — a student stuck on a
 * blank can look up the word beside it without losing their answer.
 *
 * All state comes from per-blank subscriptions, never from props, so typing
 * here cannot re-render the token tree around it. That matters most on mobile,
 * where re-rendering a passage's tokens is a documented multi-second JS-thread
 * block.
 *
 * `variant` decides how a blank answered from a `pictureSet` is printed, and it is
 * the caller that knows which printing the workbook used: `slot` (the default) is the
 * illustration box a passage prints, `cell` is the small tappable blank a map pin, a
 * numbered row or a table cell prints. Both open the same picture-choice dialog; see
 * `picture-blank-cell.tsx`.
 *
 * `slotLayout` sizes a `slot` for the place it is printed: `inline` is the box inside
 * running text, `gutter` fills the column a passage puts beside itself on a wide
 * screen (B ➎ — SPEC-095). `cell` ignores it.
 */
/**
 * A typed blank's input.
 *
 * Its own component so the local draft can drive the width — it grows with what has been
 * typed — while the store is written only when the student pauses or finishes an IME
 * composition (`useBlankDraft`). A fixed width clipped a longer answer mid-word; a wrong
 * answer being longer than the right one is the normal case, not the exception.
 *
 * Measured in **em**, not `ch`: `1ch` is the width of the font's `0`, about half an em, while
 * a CJK glyph is a full em — so a two-character answer (一般) needed ~2em and was given
 * 3ch ≈ 1.5em, which cut the second character in half. `em` is also the input's own font
 * size, so the blank keeps its proportion at any text scale.
 */
function TypeBlankInput({
  blank,
  label,
  chars,
  verdictClass,
}: {
  blank: BlankSpec;
  label: string;
  chars: number;
  verdictClass: string | null;
}) {
  const field = useBlankDraft(blank.id);
  const width = `calc(${Math.max(chars, glyphEms(field.value))}em + 1.25rem)`;

  return (
    <input
      type="text"
      value={field.value}
      onChange={(e) => field.onChange(e.target.value)}
      onCompositionStart={field.onCompositionStart}
      onCompositionEnd={(e) => field.onCompositionEnd(e.currentTarget.value)}
      onBlur={field.onBlur}
      aria-label={label}
      style={{ width }}
      className={`rounded-sm border-0 border-b-2 bg-transparent px-1 text-center text-foreground outline-none focus:border-primary ${
        verdictClass ?? 'border-muted-foreground/60'
      }`}
    />
  );
}

export function BlankField({
  blank,
  variant = 'slot',
  slotLayout = 'inline',
}: {
  blank: BlankSpec;
  variant?: 'slot' | 'cell';
  slotLayout?: 'inline' | 'gutter';
}) {
  const ctx = useTextbookTask();
  const t = useT();

  const getValue = useCallback(() => ctx!.store.getValue(blank.id), [ctx, blank.id]);
  const value = useSyncExternalStore(ctx!.store.subscribe, getValue, getValue);

  const getResult = useCallback(() => ctx!.store.getResult(), [ctx]);
  const result = useSyncExternalStore(ctx!.store.subscribe, getResult, getResult);

  const getSelected = useCallback(() => ctx!.selection.get() === blank.id, [ctx, blank.id]);
  const isSelected = useSyncExternalStore(ctx!.selection.subscribe, getSelected, getSelected);

  // A bank the content offers in the dialog (B ➌'s seat classes) is answered *at the blank*: the
  // tap opens the options rather than arming a pool beside the task.
  const inDialog = Boolean(blank.bank && bankInDialog(ctx!.task, blank.bank));
  const choice = useBlankChoice();

  const blankResult = result?.blanks.find((b) => b.blankId === blank.id);
  const reveal = result && blankResult && !blankResult.correct ? blank.answer : null;
  const label = blankLabel(blank);

  // ── Answered inside a mock app, never by a blank widget ──
  if (blank.kind === 'goal') return null;

  // ── Another task's pick, shown read-only (B ➏ carries B ➎'s pictures) ──
  if (blank.kind === 'carried') {
    return <CarriedSlot blank={blank} layout={slotLayout} />;
  }

  // ── Self-check: no input at all, just a reveal (C ➌) ──
  if (blank.kind === 'selfCheck') {
    return <SelfCheck blank={blank} />;
  }

  // ── Worked example: pre-filled by the workbook, not scored ──
  // A given blank that names an `optionSet` is the exception: it prints as an
  // illustration slot, so its worked-example picture is shown (and re-pickable)
  // by the picture-set branch below rather than as a letter here.
  //
  // A given blank whose bank is offered in the dialog is still **tappable**: the student may want
  // to see the options the worked answer was chosen from (B ➏'s ① A). It stays read-only — the
  // store refuses to write a given blank, and the dialog it opens is read-only too, with that
  // option marked eliminated — so the tap reveals the choices without offering a change.
  if (blank.kind === 'given' && !blank.optionSet) {
    const chipClass = `mx-0.5 inline-flex min-w-[2.5em] items-center justify-center gap-1 rounded border border-dashed border-muted-foreground/50 bg-muted/40 px-1.5 align-baseline text-foreground ${
      inDialog ? 'cursor-pointer transition-colors hover:bg-muted/70' : ''
    }`;
    const title = t('review.spell_correct_answer', { answer: blank.answer });
    if (inDialog) {
      return (
        <button
          type="button"
          onClick={() => choice?.open(blank.id)}
          aria-label={`${label} ${blank.answer}`}
          title={title}
          className={chipClass}
        >
          {blank.answer}
          {/* The same caret a blank with choices carries: it is the one sign that the worked
              example opens anything. */}
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      );
    }
    return (
      <span className={chipClass} title={title}>
        {blank.answer}
      </span>
    );
  }

  const verdictClass = blankResult
    ? blankResult.correct
      ? 'border-green-600 bg-green-500/10'
      : 'border-destructive bg-destructive/10'
    : null;

  // Tapping a bank blank always SELECTS it (unless it is a dialog blank, handled above). It never clears and never deselects: a
  // filled blank is re-answered by picking another option (which replaces it), and a blank a
  // stray second tap had deselected would silently swallow the next option tap — the student
  // taps a word and nothing appears, with no sign that the blank was disarmed. Re-tapping the
  // same blank is therefore a no-op rather than a toggle.
  const handleChoose = () => {
    if (inDialog) {
      choice?.open(blank.id);
      return;
    }
    ctx!.selection.set(blank.id);
  };

  // ── Typed entry ──
  if (blank.kind === 'type') {
    // The printed length is where the blank *starts*, not where it ends: it comes from
    // expectedLength, which defaults to the answer length and is set explicitly only for
    // dictation, where the workbook prints one box per expected character.
    const chars = Math.max(2, blank.expectedLength ?? blank.answer.length);
    return (
      <span className="mx-0.5 inline-flex items-baseline gap-1.5 align-baseline">
        <TypeBlankInput blank={blank} label={label} chars={chars} verdictClass={verdictClass} />
        {reveal && (
          <span className="text-sm font-medium text-green-600">
            {t('review.spell_correct_answer', { answer: reveal })}
          </span>
        )}
      </span>
    );
  }

  // A blank answering from a picture set is filled by tapping it and choosing a
  // picture, never by typing a letter. What the *shape* of that blank is depends on
  // what the workbook printed: a box for an illustration inside a passage (B ➎/➏), or
  // a small `( )` / `___` the answer's letter goes into (A ➊/➋/➌, C ➊/➋).
  if (blank.optionSet) {
    return variant === 'cell' ? (
      <PictureBlankCell blank={blank} value={value} result={blankResult} />
    ) : (
      <InlineImageSlot blank={blank} value={value} layout={slotLayout} />
    );
  }

  // ── Choose from a bank ──
  return (
    <span className="mx-0.5 inline-flex items-baseline gap-1.5 align-baseline">
      <button
        type="button"
        onClick={handleChoose}
        // A dialog blank's name says what tapping it does; a pool blank's is the question number,
        // which is how the workbook and the key refer to it.
        aria-label={inDialog ? `${label} ${value || t('msg.please_select_option')}` : label}
        // `min-h-6` is not decoration: the button is an empty `inline-flex` until it is answered,
        // and an empty flex box has no content height — so the whole tap target was the 2px
        // border, measured at 48×2. It matches the picture-cell blank's `h-6 min-w-9`, so every
        // kind of blank is now tappable over the same area.
        //
        // An empty dialog blank aligns the caret to its right edge rather than centring it: the
        // caret marks where the options come from, and centred it read as part of the blank's
        // content rather than as an affordance at the end of the line. An answered blank keeps its
        // answer centred — no caret, and a right-aligned word inside the underline looks misplaced.
        className={`inline-flex min-h-6 min-w-[3em] items-center gap-1 rounded-sm border-0 border-b-2 px-1.5 text-foreground transition-colors ${
          !value && inDialog ? 'justify-end' : 'justify-center'
        } ${
          verdictClass ??
          (isSelected
            ? 'border-primary bg-primary/10'
            : 'border-muted-foreground/60 hover:bg-muted/50')
        }`}
      >
        {/* Empty is empty: the blank's own bottom border is the line to write on, so a
            placeholder underscore inside it drew a second line over the first. */}
        {value}
        {/* A blank whose choices live in a dialog looks like an empty underline, and the pool
            that used to advertise them is gone — so an empty one carries a caret, and an
            answered one does not (its text is the affordance). */}
        {!value && inDialog && (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
        )}
      </button>
      {reveal && (
        <span className="text-sm font-medium text-green-600">
          {t('review.spell_correct_answer', { answer: reveal })}
        </span>
      )}
    </span>
  );
}
