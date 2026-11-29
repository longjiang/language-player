'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  bankChoiceOptions,
  bankInDialog,
  pickValues,
  pictureSetsIn,
  type PictureSetStimulus,
} from '@langplayer/textbooks';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useT } from '@/hooks/use-t';
import { useTextbookTask } from './task-provider';
import { useBlankPicker } from './blank-picker';
import { PictureOptionTile } from './picture-option-tile';
import { TextOptionRow } from './text-option-row';

interface BlankChoiceValue {
  /** Open the picture choices for a blank. */
  open: (blankId: string) => void;
}

const BlankChoiceContext = createContext<BlankChoiceValue | null>(null);

/** The task's blank-choice opener, or null outside a task. */
export function useBlankChoice(): BlankChoiceValue | null {
  return useContext(BlankChoiceContext);
}

/**
 * The choices for a blank, in a modal: a `pictureSet`'s pictures, or a bank whose options are
 * offered here rather than as a pool (`Bank.choicesInDialog`).
 *
 * Both are "answer at the blank": the options are the thing being compared, and for B ➌ — four
 * seat classes with photographs, asked about in the middle of a sentence — the pool alternative
 * puts the pictures a screen away from the question. A bank with pictures is a grid of the same
 * tiles a picture set uses; a bank with no pictures is a single column of statement rows
 * (`TextOptionRow`), so the student can read every statement before choosing one.
 *
 * The picture choices for a blank that answers from a `pictureSet`, in a modal.
 *
 * A blank is answered by tapping it — which opens this dialog — and then tapping a
 * picture, which fills the blank with that picture's letter. That replaces the
 * two-step "select the blank, then scroll down to the picture bank and tap a picture"
 * flow: the student decides at the blank, on a control the size of the space the
 * workbook prints for it, instead of one large enough to cover the map it sits on.
 *
 * One dialog serves the whole task and is rendered here, beside the task, rather than
 * by each blank: a task can carry thirty blanks, and thirty dialogs is thirty focus
 * traps waiting to be open at the same time.
 */
export function BlankChoiceProvider({ children }: { children: React.ReactNode }) {
  const ctx = useTextbookTask()!;
  const t = useT();
  const { pick } = useBlankPicker();
  // Which blank's choices are open. Deliberately not the same thing as `selection`
  // (which blank the tiles fill): closing the dialog must not clear the selection, and
  // selecting a blank must not open the dialog.
  const [openBlankId, setOpenBlankId] = useState<string | null>(null);

  const open = useCallback(
    (blankId: string) => {
      // Selecting is what arms `pick`, which the dialog's tiles fill through.
      ctx.selection.set(blankId);
      setOpenBlankId(blankId);
    },
    [ctx],
  );

  const value = useMemo<BlankChoiceValue>(() => ({ open }), [open]);

  const blank = openBlankId ? ctx.task.blanks?.[openBlankId] : undefined;
  const set: PictureSetStimulus | undefined = blank?.optionSet
    ? pictureSetsIn(ctx.task).get(blank.optionSet)
    : undefined;
  // A bank's options are its items — the class *is* the answer, unlike a picture set whose letter
  // is a marker for a picture — so the tiles are keyed by item.
  const bank =
    !set && blank?.bank && bankInDialog(ctx.task, blank.bank)
      ? (ctx.task.banks ?? []).find((b) => b.id === blank.bank)
      : undefined;
  const options: { letter: string; label: string; image?: string }[] = set
    ? set.items
    : bank
      ? bankChoiceOptions(bank)
      : [];
  const dialogOpen = Boolean(blank && (set || bank));

  // The whole response map, not just the open blank's value: a dialog bank has to know which
  // of its options another blank has already spent (`allowReuse: false`).
  const getResponses = useCallback(() => ctx.store.getResponsesSnapshot(), [ctx]);
  const responses = useSyncExternalStore(ctx.store.subscribe, getResponses, getResponses);
  const current = openBlankId ? (responses[openBlankId] ?? '') : '';

  // Which options are chosen. A `multiple` blank stores its picks in ONE string (`硬卧、软卧`), so
  // comparing that string to a single option highlights the first pick and then highlights nothing
  // at all once a second is added — which is what a student picking two sleeping berths saw.
  const chosen = useMemo(() => new Set(pickValues(current)), [current]);
  const isChosen = (value: string) => (blank?.multiple ? chosen.has(value) : current === value);

  /**
   * Options another blank has already used, when the bank does not allow reuse.
   *
   * The pool used to strike these out. Now that the pool is gone, the dialog has to: B ➏ asks
   * for six statements out of seven, and without this a student can put one statement in two
   * blanks and see nothing saying it is spent.
   *
   * A `given` blank **does** count: its answer is already placed, so it is eliminated from the
   * choices for every other blank in the bank (B ➊'s ① a and ② b, B ➋'s ① 快) — and it counts as
   * spent in its *own* dialog too, which is why the open blank is skipped only when it is not
   * given.
   */
  const spent = useMemo(() => {
    const out = new Set<string>();
    if (!bank || bank.allowReuse) return out;
    for (const [id, value] of Object.entries(responses)) {
      const other = ctx.task.blanks?.[id];
      if (!other || other.bank !== bank.id) continue;
      if (id === openBlankId && other.kind !== 'given') continue;
      for (const pick of pickValues(value)) out.add(pick);
    }
    return out;
  }, [bank, ctx.task, openBlankId, responses]);

  /**
   * A worked example opens the choices to be read, not answered: the student may want to see
   * what ① A was chosen from. The store already refuses to write a `given` blank; disabling the
   * tiles keeps the dialog from pretending a tap did something.
   */
  const readOnly = blank?.kind === 'given';

  /**
   * A worked-example **picture** dialog shows the prefilled picture as *picked*, and says why.
   *
   * The student tapped 西安's A to see which picture the letter stands for, so marking A as
   * spent/eliminated hides the very thing being shown. A bank's worked example keeps the
   * eliminated treatment: its options are shared with the other blanks, and the point there is
   * that the given answer is no longer available to them.
   */
  const givenPicture = readOnly && Boolean(set);
  const isSelected = (letter: string) => isChosen(letter) && (!readOnly || givenPicture);
  const isEliminated = (letter: string) =>
    spent.has(letter) && !(givenPicture && isChosen(letter));

  /**
   * A bank with no pictures at all is a list of statements, not a grid of tiles: one option
   * per row, the marker as the pick control and the statement tokenized beside it, so the
   * student can read every option before choosing. A picture set (and a bank whose options
   * carry pictures, like B ➌'s seat classes) stays the grid.
   */
  const textOnly = Boolean(bank) && options.every((option) => !option.image);

  /** Pick an option: a set stays open until Confirm, a single answer closes on the tap. */
  const choose = (letter: string) => {
    if (!openBlankId) return;
    if (blank?.multiple) {
      pick(letter);
      return;
    }
    // Tapping the answer already given takes it back. This dialog is the only place a
    // mis-pick can be undone, because tapping the blank itself now opens the dialog rather
    // than clearing it.
    ctx.store.setValue(openBlankId, current === letter ? '' : letter);
    setOpenBlankId(null);
  };

  return (
    <BlankChoiceContext.Provider value={value}>
      {children}

      <Dialog
        open={dialogOpen}
        onOpenChange={(next) => {
          if (!next) setOpenBlankId(null);
        }}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            {/* A picture set's title is the instruction the student tapped ("Tap to choose a
                picture"); a bank's options are words with pictures, so it asks for a choice
                rather than for a picture. A worked example is not asking for anything — it is
                being *read* — so its title names the given answer instead of inviting a pick. */}
            <DialogTitle>
              {set
                ? t('label.pick_illustration')
                : readOnly && blank
                  ? t('review.spell_correct_answer', { answer: blank.answer })
                  : t('msg.please_select_option')}
            </DialogTitle>
            {givenPicture && (
              <p className="text-sm text-muted-foreground">
                {t('msg.mock_app_example_prefilled')}
              </p>
            )}
          </DialogHeader>

          {dialogOpen &&
            (textOnly ? (
              <div className="flex flex-col gap-1">
                {options.map((item) => (
                  <TextOptionRow
                    key={item.letter}
                    item={item}
                    selected={isSelected(item.letter)}
                    used={isEliminated(item.letter)}
                    disabled={readOnly}
                    onPick={choose}
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {options.map((item) => (
                  <PictureOptionTile
                    key={item.letter}
                    item={item}
                    selected={isSelected(item.letter)}
                    used={isEliminated(item.letter)}
                    disabled={readOnly}
                    onPick={choose}
                  />
                ))}
              </div>
            ))}

          {/* A blank that takes several picks needs a way to say "done": each tap writes its
              pick, the dialog stays open, and this closes it. A single answer needs no button —
              the tap *is* the confirmation, and the dialog closes with it. */}
          {dialogOpen && blank?.multiple && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setOpenBlankId(null)}
                className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
              >
                {t('action.confirm')}
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </BlankChoiceContext.Provider>
  );
}
