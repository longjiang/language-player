import React, { useCallback, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { ICON_ON_PRIMARY } from '@/lib/theme-colors';
import { KeyboardAwareScrollView } from '@/components/ui/keyboard-aware-scroll-view';
import { TokenizedText } from '@/components/TokenizedText';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useT } from '@/hooks/use-t';
import { useRouter } from 'expo-router';
import { mobileTaskHref } from '@/lib/textbook-routes';
import { useResponsive } from '@/hooks/use-responsive';
import { useInstructionTranslation } from '@/hooks/use-instruction-translation';
import { useTaskSave } from './use-task-save';
import { useTextbookTask } from './task-provider';
import { WordBank } from './WordBank';
import {
  adjacentTasks,
  dialogBankIds,
  dialogPictureSetIds,
  inlineBankIds,
  isBlankScoreable,
  trailingIllustrationSlot,
} from '@langplayer/textbooks';
import { BlankChoiceProvider } from './BlankChoice';
import { BlankField } from './BlankField';
import { AudioPlayer } from './AudioPlayer';
import { TaskAudioProvider } from './TaskAudio';
import { TranscriptDialogProvider } from './TranscriptDialog';
import { RecallCard } from './RecallCard';
import { RecordField } from './RecordField';
import { PictureSet } from './PictureSet';
import { DataTable } from './DataTable';
import { OrderList } from './OrderList';
import { DialoguePassage } from './DialoguePassage';
import { BulletNotes } from './BulletNotes';
import { NumberedBlanks } from './NumberedBlanks';
import { ImageMap } from './ImageMap';
import { MockAppFrame } from './MockAppFrame';
import { Dictation } from './DictationField';
import { FreeWrite, NoteCards } from './FreeWrite';

/** How long the Save state stays in the saving phase, so the transition is perceivable. */
const SAVE_FEEDBACK_MS = 400;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The frame every task renders inside.
 *
 * This is the consistency anchor: the task number, tokenized instructions,
 * submit/reset controls and result banner are identical for every task, so a
 * heterogeneous set of activities reads as one product. A task's own stimulus
 * widgets render in the middle and are free to look however they must.
 */
export function TaskShell({ children }: { children?: React.ReactNode }) {
  const ctx = useTextbookTask()!;
  const { task, book } = ctx;
  const { l1Lang, l2Lang } = useLanguage();
  const { getL2 } = useSettingsContext();
  const t = useT();

  // Per-L2 display setting, shared with the readers — not a textbook-specific
  // toggle. When on, the L2 instructions get a machine translation underneath.
  const showTranslation = getL2(l2Lang.code).display.translation;
  const instructionTranslation = useInstructionTranslation(
    task.instructions,
    l1Lang.code,
    l2Lang.code,
    showTranslation,
  );

  const submitted = useSyncExternalStore(
    ctx.store.subscribe,
    useCallback(() => ctx.store.isSubmitted(), [ctx]),
    useCallback(() => ctx.store.isSubmitted(), [ctx]),
  );
  const result = useSyncExternalStore(
    ctx.store.subscribe,
    useCallback(() => ctx.store.getResult(), [ctx]),
    useCallback(() => ctx.store.getResult(), [ctx]),
  );
  const responses = useSyncExternalStore(
    ctx.store.subscribe,
    useCallback(() => ctx.store.getResponsesSnapshot(), [ctx]),
    useCallback(() => ctx.store.getResponsesSnapshot(), [ctx]),
  );

  const banks = task.banks ?? [];
  /** A mock app submits itself, from its own panel — see the controls below. */
  const hasMockApp = (task.body ?? []).some((s) => s.kind === 'mockApp');
  const hasBlanks = Object.keys(task.blanks ?? {}).length > 0;
  // Nothing to grade: every blank is a worked example, ungraded prose, a carried pick or a
  // self-check answer.
  const hasNothingToScore = !Object.values(task.blanks ?? {}).some(isBlankScoreable);
  /**
   * Whether the task asks for anything at all. A self-check task (C ➌) has no input, nothing
   * to grade and no attempt to submit — checking its answers records its completion — so
   * Submit is not rendered rather than shown and disabled.
   */
  const hasAnswerable = Object.values(task.blanks ?? {}).some(
    (b) => b.kind === 'choose' || b.kind === 'type' || b.kind === 'free',
  );
  /** A check-only task: questions to self-check, and nothing that could be submitted. */
  const isSelfCheckOnly =
    !hasAnswerable && Object.values(task.blanks ?? {}).some((b) => b.kind === 'selfCheck');
  /**
   * A read-only task (D ➍'s read-along, E ➌'s model post) asks nothing: no blanks, no mock app,
   * nothing to grade and nothing to reveal. It still has to resolve — a student who has listened
   * and read has done the task — so it is completed the same explicit way a self-check task is,
   * rather than through an ungated Next that would leave it unticked forever.
   */
  const isReadOnly = !hasAnswerable && !isSelfCheckOnly && !hasMockApp;
  /** A task whose completion the student records themselves: self-check, or nothing to answer. */
  const needsExplicitCompletion = isSelfCheckOnly || isReadOnly;
  const anyAnswer = Object.values(responses).some((v) => v.trim());
  /**
   * A task with answerable blanks but nothing to score: free writing, note cards, a recall
   * draft. It has no verdict to show, so its control saves the answers instead of checking
   * them (SPEC-095 § Task controls and moving on).
   */
  const saveOnly = hasAnswerable && hasNothingToScore;

  // ── Saving a task that has nothing to check ──
  const save = useTaskSave();
  const [saving, setSaving] = useState(false);
  const handleSave = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      // Keep the spinner visible even when the local write settles in the same tick: a
      // transition that lasts one frame is not feedback.
      await Promise.all([save(), sleep(SAVE_FEEDBACK_MS)]);
    } finally {
      setSaving(false);
    }
  }, [save, saving]);

  // ── Moving on ──
  const router = useRouter();
  const nextTask = adjacentTasks(book, task.id).next;
  /**
   * The task's attempt, as a primitive so it can be a store snapshot. A graded Check answers, a
   * save-only Save, a self-check's Mark as complete, a read-only task's Mark as complete and a
   * mock app's All Done! all write it, so this is "the task has been resolved" — which is what
   * enables Next. A recording-required task's completion additionally needs the take stored,
   * which is the TOC/picker's business (SPEC-111), not Next's.
   */
  const getAttemptState = useCallback(() => {
    const attempt = ctx.store.getAttempt();
    if (!attempt) return 'none';
    return attempt.result?.complete ? 'complete' : 'attempted';
  }, [ctx]);
  const attemptState = useSyncExternalStore(
    ctx.store.subscribe,
    getAttemptState,
    getAttemptState,
  );
  const completed = attemptState === 'complete';
  /**
   * Next waits for an attempt. Every task has a way to record one — Submit, Mark as complete
   * (self-check or read-only), or the mock app's own All Done! — so nothing advances without
   * the task it leaves behind having been resolved.
   */
  const canAdvance = attemptState !== 'none';
  /**
   * The task's own audio row is the scroll view's second child (after the
   * instructions) and is pinned with `stickyHeaderIndices`, so a long passage — B ➎'s
   * article runs past a screen and a half — cannot take the transport away with it.
   *
   * React Native has no sticky positioning outside a ScrollView's direct children, and
   * a bar nested in a passage block (A ➍, D ➊) cannot be hoisted without detaching it
   * from the item it plays, so those stay with their item. The index is only passed
   * when the row exists: `Children.toArray` drops a null child, which would shift the
   * index onto the stimulus and pin the whole task body instead.
   */
  const hasTaskAudio = (task.audio ?? []).length > 0;

  return (
    // The playback engine wraps the whole task, so the audio row at the top and the
    // inline controls inside the stimulus share one player and only one track can
    // play at a time. It is given the task, not `task.audio`, so an item's own
    // recording (A ➋/➌/➍) resolves just as the task-level row's does.
    <TaskAudioProvider task={task}>
    {/* One picture-choice dialog for the whole task: a blank opens it, and it is
        rendered here rather than by each blank so thirty blanks are not thirty
        modals. */}
    <BlankChoiceProvider>
    {/* The transcript dialog is the same shape as the picture choices for the same
        reason: one per task, opened by whichever audio control carries the recording. */}
    <TranscriptDialogProvider>
    {/* Task bodies put text fields inline — fill-in blanks inside a passage,
        dictation boxes, free-write areas — so the scroll view has to keep the
        focused one visible: a task can be far taller than the screen, and the
        keyboard covers the bottom of it. `keyboardShouldPersistTaps` so a tap
        on the next blank lands in the field instead of only dismissing the
        keyboard (SPEC-095, same convention as the review card in SPEC-066). */}
    <KeyboardAwareScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-5 pb-16"
      className="flex-1 bg-background"
      stickyHeaderIndices={hasTaskAudio ? [1] : undefined}
    >
      <View className="flex-row items-start gap-3">
        <View className="mt-0.5 h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10">
          <Text className="text-sm font-semibold text-primary">{task.number}</Text>
        </View>
        <View className="flex-1">
          {/* Instructions are L2 text rendered through TokenizedText, so they
              carry ruby and are tappable like any other L2 text. */}
          <TokenizedText text={task.instructions} l2Code={l2Lang.code} />
          {instructionTranslation && (
            <Text className="mt-1 text-sm text-muted-foreground">{instructionTranslation}</Text>
          )}
        </View>
      </View>

      <AudioPlayer tracks={task.audio ?? []} />

      {children}

      {/* Only the pools nothing prints inline. A passage that names a bank prints it under
          itself — A ➍'s summaries each carry their own three words — and printing it here as
          well would put the same pool on the page twice, where the second copy reads as a
          second, different pool. */}
      {banks
        .filter((bank) => !inlineBankIds(task).has(bank.id) && !dialogBankIds(task).has(bank.id))
        .map((bank) => (
          <WordBank key={bank.id} bank={bank} />
        ))}

      {/* A mock-app task submits from inside its own panel — one task at a time, with
          feedback at each step, and All Done! as the resolution that grades the task and
          records the attempt. Two submit controls for one task would be one too many, and
          the panel's is the one that knows which task is being answered. The result banner
          above reports the outcome.

          A self-check or read-only task has nothing to check: it gets Mark as complete
          instead, and the button says so once it has been recorded. Next sits beside
          whichever group applies, disabled until the task is resolved by an attempt. */}
      {submitted && result && !saveOnly && (
        <View
          accessibilityRole="alert"
          className={`rounded-md border px-4 py-3 ${
            result.complete ? 'border-green-600 bg-green-500/10' : 'border-destructive bg-destructive/10'
          }`}
        >
          <Text className="text-sm text-foreground">
            {result.complete ? t('review.answer_correct') : t('review.answer_incorrect')}
            <Text className="text-muted-foreground">
              {'  '}
              {result.correctCount} / {result.scoreableCount}
            </Text>
          </Text>
        </View>
      )}

      {(hasAnswerable || needsExplicitCompletion || nextTask) && (
        <View className="flex-row flex-wrap items-center gap-3">
          {!hasMockApp && hasAnswerable && (
            // A graded task is checked with this button, and re-answered at the blank: any
            // later edit clears the stored verdict (`setValue`), so the banner disappears and
            // the button re-enables. A task whose blanks are not scored saves instead — it has
            // no verdict to show.
            saveOnly ? (
              <Pressable
                onPress={handleSave}
                disabled={saving || submitted || (hasBlanks && !anyAnswer)}
                accessibilityRole="button"
                accessibilityState={{ disabled: saving || submitted || (hasBlanks && !anyAnswer) }}
                className={`flex-row items-center gap-2 rounded-md bg-primary px-4 py-2 ${
                  // Saving and Saved are active states, not unavailable ones: the button is
                  // disabled so it cannot be pressed twice, but it should not look greyed out.
                  !saving && !submitted && hasBlanks && !anyAnswer ? 'opacity-50' : ''
                }`}
              >
                {saving ? (
                  <>
                    <ActivityIndicator size="small" color={ICON_ON_PRIMARY} />
                    <Text className="text-sm font-medium text-primary-foreground">
                      {t('msg.saving')}
                    </Text>
                  </>
                ) : submitted ? (
                  <>
                    <Check size={16} color={ICON_ON_PRIMARY} />
                    <Text className="text-sm font-medium text-primary-foreground">
                      {t('label.answers_saved')}
                    </Text>
                  </>
                ) : (
                  <Text className="text-sm font-medium text-primary-foreground">{t('action.save')}</Text>
                )}
              </Pressable>
            ) : (
              <Pressable
                onPress={() => ctx.store.submit()}
                disabled={submitted || (hasBlanks && !anyAnswer)}
                accessibilityRole="button"
                accessibilityState={{ disabled: submitted || (hasBlanks && !anyAnswer) }}
                className={`rounded-md bg-primary px-4 py-2 ${
                  submitted || (hasBlanks && !anyAnswer) ? 'opacity-50' : ''
                }`}
              >
                <Text className="text-sm font-medium text-primary-foreground">
                  {t('action.check_answers')}
                </Text>
              </Pressable>
            )
          )}
          {!hasMockApp && needsExplicitCompletion && (
            <Pressable
              onPress={() => ctx.store.recordChecked()}
              disabled={completed}
              accessibilityRole="button"
              accessibilityState={{ disabled: completed }}
              className={`rounded-md bg-primary px-4 py-2 ${completed ? 'opacity-50' : ''}`}
            >
              <Text className="text-sm font-medium text-primary-foreground">
                {completed ? t('label.completed') : t('action.mark_complete')}
              </Text>
            </Pressable>
          )}
          {nextTask && (
            <Pressable
              onPress={() => router.push(mobileTaskHref(nextTask.id) as never)}
              disabled={!canAdvance}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canAdvance }}
              className={`rounded-md border border-border px-4 py-2 ${canAdvance ? '' : 'opacity-50'}`}
            >
              <Text className="text-sm text-foreground">{t('action.next')}</Text>
            </Pressable>
          )}
        </View>
      )}

      <Text className="text-xs text-muted-foreground">{book.title}</Text>
    </KeyboardAwareScrollView>
    </TranscriptDialogProvider>
    </BlankChoiceProvider>
    </TaskAudioProvider>
  );
}

/**
 * Renders the task's stimulus blocks, in authored order.
 *
 * An unknown kind renders nothing rather than throwing, so a content file from a
 * newer client cannot break an older one outright — the validator is what
 * catches genuinely broken content.
 */
export function TaskStimulus() {
  const ctx = useTextbookTask()!;
  const { l2Lang } = useLanguage();
  // A picture set a blank answers from is opened in the picture-choice dialog, not printed
  // here: the same pictures twice on one page was redundant, and the blank is where the
  // student decides. A set no blank answers from is the workbook's vocabulary (E ➊/➋) and
  // prints as a reference grid.
  const dialogPictureSets = dialogPictureSetIds(ctx.task);
  // B ➎'s illustration boxes print beside their paragraph on a wide screen, as the
  // workbook prints them. React Native has no `md:` classes, so the layout decides here.
  const { isMd } = useResponsive();

  return (
    <>
      {ctx.task.body.map((stimulus, i) => {
        switch (stimulus.kind) {
          case 'passage': {
            const slot = trailingIllustrationSlot(stimulus.text, ctx.task);
            return (
              <View key={i} className="gap-2">
                {stimulus.audio && stimulus.audio.length > 0 && (
                  <AudioPlayer tracks={stimulus.audio} />
                )}
                {slot.blank ? (
                  <View className={isMd ? 'flex-row items-start gap-6' : 'gap-3'}>
                    <View className="min-w-0 flex-1">
                      <TokenizedText text={slot.text} l2Code={l2Lang.code} leading={2} />
                    </View>
                    <View className={isMd ? 'w-44' : ''}>
                      <BlankField blank={slot.blank} slotLayout="gutter" />
                    </View>
                  </View>
                ) : (
                  <TokenizedText text={stimulus.text} l2Code={l2Lang.code} leading={2} />
                )}
                {/* The passage's own option pool, at the end of the item it belongs to. */}
                {(stimulus.banks ?? []).map((bankId) => {
                  const bank = (ctx.task.banks ?? []).find((b) => b.id === bankId);
                  return bank ? <WordBank key={bankId} bank={bank} /> : null;
                })}
              </View>
            );
          }
          case 'recall':
            return <RecallCard key={i} stimulus={stimulus} />;
          case 'record':
            return <RecordField key={i} stimulus={stimulus} />;
          case 'audio':
            return (
              <View key={i} className="gap-2">
                {stimulus.label ? (
                  <Text className="text-sm font-medium text-foreground">{stimulus.label}</Text>
                ) : null}
                <AudioPlayer tracks={stimulus.tracks} />
              </View>
            );
          case 'dialogue':
            return <DialoguePassage key={i} dialogue={stimulus} />;
          case 'bulletNotes':
            return <BulletNotes key={i} stimulus={stimulus} />;
          case 'dataTable':
            return <DataTable key={i} table={stimulus} />;
          case 'orderList':
            return <OrderList key={i} stimulus={stimulus} />;
          case 'pictureSet':
            return dialogPictureSets.has(stimulus.id) ? null : (
              <PictureSet key={i} set={stimulus} />
            );
          case 'numberedBlanks':
            return <NumberedBlanks key={i} ids={stimulus.ids} />;
          case 'imageMap':
            return <ImageMap key={i} map={stimulus} />;
          case 'mockApp':
            return <MockAppFrame key={i} stimulus={stimulus} />;
          case 'dictation':
            return <Dictation key={i} ids={stimulus.ids} />;
          case 'freeWrite':
            return <FreeWrite key={i} blankId={stimulus.blankId} rows={stimulus.rows} />;
          case 'noteCards':
            return <NoteCards key={i} cards={stimulus.cards} />;
          default:
            return null;
        }
      })}
    </>
  );
}
