import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { X } from 'lucide-react-native';
import {
  bankChoiceOptions,
  bankInDialog,
  pickValues,
  pictureSetsIn,
  type PictureSetStimulus,
} from '@langplayer/textbooks';
import { useT } from '@/hooks/use-t';
import { ICON_MUTED } from '@/lib/theme-colors';
import { useTextbookTask } from './task-provider';
import { useBlankPicker } from './blank-picker';
import { PictureOptionTile } from './PictureOptionTile';
import { TextOptionRow } from './TextOptionRow';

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
 * The choices for a blank, in a dialog: a `pictureSet`'s pictures, or a bank whose options are
 * offered here rather than as a pool (`Bank.choicesInDialog`).
 *
 * Both are "answer at the blank": the options are the thing being compared, and for B ➌ — four
 * seat classes with photographs, asked about in the middle of a sentence — the pool alternative
 * puts the pictures a screen away from the question. A bank with pictures is a grid of the same
 * tiles a picture set uses; a bank with no pictures is a single column of statement rows
 * (`TextOptionRow`), so the student can read every statement before choosing one.
 *
 * The picture choices for a blank that answers from a `pictureSet`, in a dialog.
 *
 * A blank is answered by tapping it — which opens this dialog — and then tapping a
 * picture, which fills the blank with that picture's letter. That replaces the
 * two-step "select the blank, then scroll down to the picture bank and tap a picture"
 * flow: the student decides at the blank, on a control the size of the space the
 * workbook prints for it, instead of one large enough to cover the map it sits on.
 *
 * One dialog serves the whole task and is rendered here, beside the task, rather than
 * by each blank: a task can carry thirty blanks, and thirty modals is thirty focus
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
  const options = set ? set.items : bank ? bankChoiceOptions(bank) : [];
  const dialogOpen = Boolean(blank && (set || bank));

  // The whole response map, not just the open blank's value: a dialog bank has to know which
  // of its options another blank has already spent (`allowReuse: false`).
  const getResponses = useCallback(() => ctx.store.getResponsesSnapshot(), [ctx]);
  const responses = useSyncExternalStore(ctx.store.subscribe, getResponses, getResponses);
  const current = openBlankId ? (responses[openBlankId] ?? '') : '';

  // Which options are chosen. A `multiple` blank stores its picks in ONE string (`硬卧、软卧`), so
  // comparing that string to a single option highlights the first pick and then highlights nothing
  // at all once a second is added.
  const chosen = useMemo(() => new Set(pickValues(current)), [current]);
  const isChosen = (value: string) => (blank?.multiple ? chosen.has(value) : current === value);

  /**
   * Options another blank has already used, when the bank does not allow reuse.
   *
   * The pool used to strike these out; now the pool is gone, the dialog does — otherwise one
   * statement can be placed in two blanks with nothing saying it is spent. A `given` blank
   * **does** count: its answer is already placed, so it is eliminated from the choices for every
   * other blank in the bank, and in its own dialog too (which only skips the open blank when it
   * is not given).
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
   * The student tapped the example's cell to see which picture its letter stands for, so
   * marking it spent/eliminated hides the very thing being shown. A bank's worked example
   * keeps the eliminated treatment: its options are shared with the other blanks.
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

  const close = () => setOpenBlankId(null);

  return (
    <BlankChoiceContext.Provider value={value}>
      {children}

      <Modal
        visible={dialogOpen}
        transparent
        animationType="fade"
        onRequestClose={close}
      >
        <View className="flex-1 items-center justify-center bg-black/50 p-4">
          <View className="max-h-[85%] w-full max-w-2xl gap-3 rounded-xl bg-popover p-4">
            <View className="flex-row items-start gap-2">
              {/* A picture set's title is the instruction the student tapped ("Tap to choose a
                  picture"); a bank's options are words with pictures, so it asks for a choice
                  rather than for a picture. A worked example is not asking for anything — it is
                  being *read* — so its title names the given answer instead of inviting a pick. */}
              <View className="flex-1 gap-1">
                <Text className="text-base font-semibold text-foreground">
                  {set
                    ? t('label.pick_illustration')
                    : readOnly && blank
                      ? t('review.spell_correct_answer', { answer: blank.answer })
                      : t('msg.please_select_option')}
                </Text>
                {givenPicture ? (
                  <Text className="text-sm text-muted-foreground">
                    {t('msg.mock_app_example_prefilled')}
                  </Text>
                ) : null}
              </View>
              <Pressable
                onPress={close}
                accessibilityRole="button"
                accessibilityLabel={t('action.close')}
                hitSlop={10}
                className="h-8 w-8 items-center justify-center rounded-md border border-border"
              >
                <X size={16} color={ICON_MUTED} />
              </Pressable>
            </View>

            <ScrollView contentContainerClassName={textOnly ? 'gap-1' : 'flex-row flex-wrap gap-3'}>
              {options.map((item) =>
                textOnly ? (
                  <TextOptionRow
                    key={item.letter}
                    item={item}
                    selected={isSelected(item.letter)}
                    used={isEliminated(item.letter)}
                    disabled={readOnly}
                    onPick={choose}
                  />
                ) : (
                  // `h-full`: a wrapped row's items stretch to the line's height, and the
                  // tile fills its wrapper — so a row of choices shares one height.
                  <View key={item.letter} className="w-[46%] h-full">
                    <PictureOptionTile
                      item={item}
                      selected={isSelected(item.letter)}
                      used={isEliminated(item.letter)}
                      disabled={readOnly}
                      onPick={choose}
                    />
                  </View>
                ),
              )}
            </ScrollView>

            {/* A blank that takes several picks needs a way to say "done": each tap writes its
                pick, the dialog stays open, and this closes it. A single answer needs no button —
                the tap *is* the confirmation, and the dialog closes with it. */}
            {dialogOpen && blank?.multiple && (
              <Pressable
                onPress={close}
                accessibilityRole="button"
                className="items-center rounded-md bg-primary px-4 py-2"
              >
                <Text className="text-sm font-medium text-primary-foreground">
                  {t('action.confirm')}
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      </Modal>
    </BlankChoiceContext.Provider>
  );
}
