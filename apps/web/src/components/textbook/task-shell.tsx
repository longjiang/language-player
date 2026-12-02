'use client';

import React, { useCallback, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Loader2 } from 'lucide-react';
import { TokenizedText } from '@/components/tokenized-text';
import { useLanguage } from '@/providers/language-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { useT } from '@/hooks/use-t';
import { useTextbookTask } from './task-provider';
import { WordBank } from './word-bank';
import {
  adjacentTasks,
  dialogBankIds,
  dialogPictureSetIds,
  inlineBankIds,
  isBlankScoreable,
  isLastTaskOfLesson,
  lessonForTask,
  taskControlMode,
  taskHref,
  trailingIllustrationSlot,
} from '@langplayer/textbooks';
import { BlankChoiceProvider } from './blank-choice';
import { BlankField } from './blank-field';
import { AudioPlayer } from './audio-player';
import { TaskAudioProvider } from './task-audio';
import { TranscriptDialogProvider } from './transcript-dialog';
import { RecallCard } from './recall-card';
import { RecordField } from './record-field';
import { PictureSet } from './picture-set';
import { DataTable } from './data-table';
import { OrderList } from './order-list';
import { DialoguePassage } from './dialogue-passage';
import { BulletNotes } from './bullet-notes';
import { NumberedBlanks } from './numbered-blanks';
import { ImageMap } from './image-map';
import { MockAppFrame } from './mock-app-frame';
import { useInstructionTranslation } from './use-instruction-translation';
import { useTaskSave } from './use-task-save';
import { Dictation } from './dictation-field';
import { FreeWrite, NoteCards } from './free-write';
import { PatternNotes } from './pattern-notes';
import { SectionMatch } from './section-match';
import { Roleplay } from './roleplay';
import { FocusOnFormSection } from '@/components/grammar/focus-on-form';
import { CanDoSection } from './can-do-section';
import { TaskFeedbackProvider } from './task-feedback';
import { CorrectiveFeedbackDialog } from '@/components/reader/corrective-feedback-dialog';

/** How long the Save state stays in the saving phase, so the transition is perceivable. */
const SAVE_FEEDBACK_MS = 400;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The frame every task renders inside.
 *
 * This is the consistency anchor: the task number, type, tokenized
 * instructions, submit/reset controls and result banner are identical for every
 * task, so a heterogeneous set of activities reads as one product. A task's own
 * stimulus widgets render in the middle and are free to look however they must.
 */
export function TaskShell({ children }: { children?: React.ReactNode }) {
  const ctx = useTextbookTask()!;
  const { task, book } = ctx;
  const { l1, l2 } = useLanguage();
  const { getL2 } = useSettingsContext();
  const t = useT();

  // Per-L2 display setting, shared with the readers — not a textbook-specific
  // toggle. When on, the L2 instructions get a machine translation underneath.
  const showTranslation = getL2(l2.code).display.translation;
  const instructionTranslation = useInstructionTranslation(
    task.instructions,
    l1.code,
    l2.code,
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
  /**
   * The lesson this task closes, when it is the lesson's last task (SPEC-123).
   *
   * Resolved from the book rather than passed in, because the task page deliberately sends only
   * the route ids (SPEC-095 § The task page sends ids, not the book) and the shell already holds
   * the loaded book. `isLastTaskOfLesson` owns the rule so web and mobile cannot disagree about
   * which task ends a lesson.
   */
  const canDoLesson = isLastTaskOfLesson(book, task.id)
    ? lessonForTask(book, task.id)?.lesson ?? null
    : null;
  /**
   * Which control group this task resolves with (SPEC-095 § Task controls and moving on).
   *
   * One rule in `packages/textbooks` rather than the five booleans this shell used to derive:
   * the role-play task (C ➐) is typed into and has nothing to score, which used to read as a
   * written task and offer a Save that would claim a submission the student never made.
   */
  const mode = taskControlMode(task);
  /** A mock app submits itself, from its own panel — see the controls below. */
  const hasMockApp = mode === 'mockApp';
  // Nothing to grade: every blank is a worked example, ungraded prose, a carried pick, a
  // self-check answer or a conversation id. Kept for the banner's neutral styling.
  const hasNothingToScore = !Object.values(task.blanks ?? {}).some(isBlankScoreable);
  /** A task whose completion the student records themselves: nothing is submitted or checked. */
  const needsExplicitCompletion = mode === 'complete';
  const answersOnPage = Object.values(task.blanks ?? {}).filter((b) => b.kind !== 'given').length;
  /**
   * A task with written answers and no verdict: **Mark as complete** resolves it, and a
   * secondary **Save** pushes what has been typed without resolving anything (SPEC-095).
   */
  const written = mode === 'written';
  /** A task with answerable blanks and a verdict, resolved by **Check answers**. */
  const gradable = mode === 'graded';

  // ── Saving a written task ──
  const save = useTaskSave();
  const [saving, setSaving] = useState(false);
  /**
   * The responses snapshot the last save left behind. *Saved* shows while the store still holds
   * exactly that snapshot, so the next edit brings *Save* back — the label reports the save of
   * the text that was on screen, which is now the whole of what Save means (it no longer writes
   * an attempt, so `submitted` cannot carry this state).
   */
  const [savedSnapshot, setSavedSnapshot] = useState<Record<string, string> | null>(null);
  /** The text a per-area Feedback button asked to review (null = closed). */
  const [feedbackText, setFeedbackText] = useState<string | null>(null);
  const saved = savedSnapshot !== null && savedSnapshot === responses;
  const hasSomethingWritten = answersOnPage === 0 || Object.values(responses).some((v) => v.trim());
  const handleSave = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      // Keep the spinner visible even when the local write settles in the same tick: a
      // transition that lasts one frame is not feedback.
      await Promise.all([save(), sleep(SAVE_FEEDBACK_MS)]);
      setSavedSnapshot(responses);
    } finally {
      setSaving(false);
    }
  }, [save, saving, responses]);

  // ── Moving on ──
  const router = useRouter();
  const nextTask = adjacentTasks(book, task.id).next;
  /**
   * The task's attempt, as a primitive so it can be a store snapshot. A graded Check answers, a
   * save-only Save, a self-check's Mark as complete, a read-only task's Mark as complete and a
   * mock app's All Done! all write it, so this is "the task has been resolved" — which is what
   * enables Next. Completion of a *recording-required* task additionally needs the take stored,
   * and that is the TOC/picker's business (SPEC-111), not Next's.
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

  return (
    // The playback engine wraps the whole task, so the audio row at the top and the
    // inline controls inside the stimulus share one media element and only one
    // track can play at a time. It is given the task, not `task.audio`, so an item's
    // own recording (A ➋/➌/➍) resolves just as the task-level row's does.
    <TaskAudioProvider task={task}>
    {/* One picture-choice dialog for the whole task: a blank opens it, and it is
        rendered here rather than by each blank so thirty blanks are not thirty
        dialogs. The transcript dialog is the same shape for the same reason — one per
        task, opened by whichever audio control carries the recording. */}
    <BlankChoiceProvider>
    <TranscriptDialogProvider>
    <TaskFeedbackProvider value={setFeedbackText}>
    <article className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-1 pb-16">
      <header className="flex items-start gap-3">
        <span
          className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary"
          aria-hidden
        >
          {task.number}
        </span>
        {/* `min-w-0` is load-bearing, not decoration. A flex item's automatic minimum
            size is its min-content width, and for this text that is huge: a run of
            adjacent `<ruby>` elements offers the engine no line-break opportunity
            (verified in Chromium — with no punctuation between them, a whole line of
            ruby renders as one unbreakable box), so min-content is a full run and not
            one character. Without `min-w-0` the item refuses to shrink to the column
            and the passage paints past the article — measured at 774px inside a 760px
            container, overflowing the pane by 54px. */}
        <div className="min-w-0 flex-1">
          {/* Instructions are L2 text rendered through TokenizedText, so they
              carry ruby and are tappable like any other L2 text. */}
          <div className="text-base text-foreground">
            <TokenizedText text={task.instructions} l2Code={l2.code} />
          </div>
          {instructionTranslation && (
            <p className="mt-1 text-sm text-muted-foreground">{instructionTranslation}</p>
          )}
        </div>
      </header>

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
          beside them reports the outcome.

          A self-check or read-only task has nothing to check: it gets Mark as complete
          instead, and the button says so once it has been recorded. Next sits beside
          whichever group applies, disabled until the task is resolved by an attempt. */}
      {/* The task's grammar points come **before** the controls (SPEC-121): the section is
          part of what the student works through, so the buttons that resolve the task stay at
          the very end of the page, after the reference they may want before checking. Absent
          for a task that declares no points, so the footer keeps its old place everywhere
          else. */}
      {task.focusOnForm && task.focusOnForm.length > 0 && (
        <FocusOnFormSection points={task.focusOnForm} />
      )}

      {/* The lesson's CAN-DO statement closes the page on its last task (SPEC-123): after the
          grammar reference, before the controls, so the buttons that resolve the task and move
          on stay last — the placement SPEC-121 established. */}
      {canDoLesson && <CanDoSection lesson={canDoLesson} />}

      {/* The verdict sits with the controls it came from, below the grammar section: a
          student who presses Check answers at the foot of the page must see the result there,
          not somewhere above the reference (SPEC-121 moved the buttons down). */}
      {submitted && result && !written && (
        <div
          role="status"
          className={`rounded-md border px-4 py-3 text-sm ${
            hasNothingToScore
              ? 'border-border bg-muted/30 text-foreground'
              : result.complete
                ? 'border-green-600 bg-green-500/10 text-foreground'
                : 'border-destructive bg-destructive/10 text-foreground'
          }`}
        >
          {result.complete ? t('review.answer_correct') : t('review.answer_incorrect')}
          <span className="ml-2 text-muted-foreground">
            {result.correctCount} / {result.scoreableCount}
          </span>
        </div>
      )}

      {(gradable || written || needsExplicitCompletion || nextTask) && (
        <div className="flex flex-wrap items-center gap-3">
          {/* A graded task is checked with this button, and re-answered at the blank: any
              later edit clears the stored verdict (`setValue`), so the banner disappears and
              the button re-enables. */}
          {!hasMockApp && gradable && (
            <button
              type="button"
              onClick={() => ctx.store.submit()}
              disabled={submitted || !hasSomethingWritten}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {t('action.check_answers')}
            </button>
          )}

          {/* Completion is the student's statement, so it is the primary control of a written
              task — and of a self-check or read-only one, which have nothing else to press. */}
          {!hasMockApp && (written || needsExplicitCompletion) && (
            <button
              type="button"
              onClick={() => ctx.store.recordChecked()}
              disabled={completed}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {completed ? t('label.completed') : t('action.mark_complete')}
            </button>
          )}

          {/* Save is secondary to completion: it pushes what has been typed (the device copy
              already has it) and reports *Saved*, and it resolves nothing. */}
          {!hasMockApp && written && (
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || !hasSomethingWritten}
              className={`inline-flex items-center gap-2 rounded-md border border-border px-4 py-2 text-sm text-foreground transition-colors hover:bg-muted disabled:opacity-50`}
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  {t('msg.saving')}
                </>
              ) : saved ? (
                <>
                  <Check className="h-4 w-4" aria-hidden />
                  {t('label.answers_saved')}
                </>
              ) : (
                t('action.save')
              )}
            </button>
          )}
          {nextTask && (
            <button
              type="button"
              onClick={() => router.push(taskHref(l1.code, l2.code, nextTask.id))}
              disabled={!canAdvance}
              className="rounded-md border border-border px-4 py-2 text-sm text-foreground transition-colors hover:bg-muted disabled:opacity-50"
            >
              {t('action.next')}
            </button>
          )}
        </div>
      )}

      {/* The source is whichever text area's button was pressed. */}
      <CorrectiveFeedbackDialog
        open={feedbackText !== null}
        onOpenChange={(next) => {
          if (!next) setFeedbackText(null);
        }}
        source={{ kind: 'text', text: feedbackText ?? '' }}
      />

      <p className="text-xs text-muted-foreground" aria-hidden>
        {book.title}
      </p>
    </article>
    </TaskFeedbackProvider>
    </TranscriptDialogProvider>
    </BlankChoiceProvider>
    </TaskAudioProvider>
  );
}

/**
 * Renders the task's stimulus blocks, in authored order.
 *
 * Every kind in the `Stimulus` union has a widget here — a task whose stimulus is
 * not rendered is a task the student cannot answer, which is what A ➊ was before
 * the image map was wired in. An unknown kind renders nothing rather than
 * throwing, so a content file authored for a newer client cannot break an older
 * one outright; the validator is what catches genuinely broken content.
 *
 * The one kind this deliberately skips is a `pictureSet` a blank answers from: its
 * pictures are the blank's choices, and they are opened at the blank, so printing them
 * again here is the same option list twice (SPEC-095 § Picture choices).
 */
export function TaskStimulus() {
  const ctx = useTextbookTask()!;
  const { l2 } = useLanguage();
  const dialogPictureSets = dialogPictureSetIds(ctx.task);

  return (
    <>
      {ctx.task.body.map((stimulus, i) => {
        switch (stimulus.kind) {
          case 'passage': {
            // B ➎ prints one illustration box per tip, at the tip's end. On a wide screen
            // the box belongs in the margin *beside* the paragraph, as the workbook prints
            // it — a box inside the running text cannot be moved out of that line's flow, so
            // the trailing marker is split out and the slot rendered as a column. Below
            // `md` the two stack, which keeps the box where it was: after the paragraph.
            const slot = trailingIllustrationSlot(stimulus.text, ctx.task);
            return (
              <div key={i} className="flex flex-col gap-2">
                {stimulus.audio && stimulus.audio.length > 0 && (
                  <AudioPlayer tracks={stimulus.audio} />
                )}
                {slot.blank ? (
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:gap-6">
                    <div className="min-w-0 flex-1 text-lg leading-loose text-foreground">
                      <TokenizedText text={slot.text} l2Code={l2.code} />
                    </div>
                    <div className="md:w-44 md:shrink-0">
                      <BlankField blank={slot.blank} slotLayout="gutter" />
                    </div>
                  </div>
                ) : (
                  <div className="text-lg leading-loose text-foreground">
                    <TokenizedText text={stimulus.text} l2Code={l2.code} />
                  </div>
                )}
                {/* The passage's own option pool, at the end of the item it belongs to. */}
                {(stimulus.banks ?? []).map((bankId) => {
                  const bank = (ctx.task.banks ?? []).find((b) => b.id === bankId);
                  return bank ? <WordBank key={bankId} bank={bank} /> : null;
                })}
              </div>
            );
          }
          case 'recall':
            return <RecallCard key={i} stimulus={stimulus} />;
          case 'record':
            return <RecordField key={i} stimulus={stimulus} />;
          case 'audio':
            return (
              <div key={i} className="flex flex-col gap-2">
                {stimulus.label && (
                  <p className="text-sm font-medium text-foreground">{stimulus.label}</p>
                )}
                <AudioPlayer tracks={stimulus.tracks} />
              </div>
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
            // A set a blank answers from is opened in the picture-choice dialog, not printed:
            // the same pictures twice on one page was redundant, and the blank is where the
            // student decides. A set no blank answers from is the workbook's vocabulary
            // (E ➊/➋) and prints as a reference grid.
            return dialogPictureSets.has(stimulus.id) ? null : <PictureSet key={i} set={stimulus} />;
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
          case 'patternNotes':
            return <PatternNotes key={i} stimulus={stimulus} />;
          case 'sectionMatch':
            return <SectionMatch key={i} stimulus={stimulus} />;
          case 'roleplay':
            return <Roleplay key={i} stimulus={stimulus} />;
          default:
            return null;
        }
      })}
    </>
  );
}
