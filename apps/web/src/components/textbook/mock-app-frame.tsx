'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createAssetResolver,
  isAppToHostMessage,
  isBlankCorrect,
  mockAppHref,
  PICK_SEPARATOR,
  pickValues,
  protocolCompatible,
  type BlankSpec,
  type MockAppStimulus,
} from '@langplayer/textbooks';
import {
  BookA,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Lightbulb,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { ASSET_BASE_URL, MOCK_APP_BASE_URL } from '@/lib/asset-url';
import { useLanguage } from '@/providers/language-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { useT } from '@/hooks/use-t';
import { useMediaQuery } from '@/hooks/use-media-query';
import { RetryIcon } from './retry-icon';
import { log } from '@/lib/logger';
import { DictionaryPopup } from '@/components/dictionary-popup';
import type { LemmatizedToken } from '@langplayer/shared';
import { useTextbookTask } from './task-provider';
import { TokenizedText } from '@/components/tokenized-text';
import { useInstructionTranslation } from './use-instruction-translation';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';

/** SPEC-052's small/large boundary: a sheet below it, a centered modal at or above. */
const WIDE = '(min-width: 768px)';

/**
 * Host for a self-contained mock app (SPEC-095, ADR-0045).
 *
 * The app is not embedded in the page. The page carries one control — the launch
 * button — and the app opens in a panel over it: a bottom sheet on a narrow screen, a
 * centered modal on a wide one, which is the container policy SPEC-052 and ADR-0042
 * already set out.
 *
 * Inside the panel the host owns five things, and the app owns its screen:
 *
 * - **Which task is being asked**, as the paginator — `‹ Task 1/6 ✔ ›` — heading the
 *   task block, left-aligned above the prompt and the controls. Six tasks in one app is
 *   only followable if the student is told which one they are on, and how far through
 *   the set they are.
 * - **Check answer**, which grades the current selection against the content and
 *   disables until the selection changes. It never turns into Next: a wrong
 *   answer has to stay checkable, and an edit is what re-arms it.
 * - **Next** — or **All Done!** on the last task — the same bordered control the
 *   task shell uses, enabled once the task is done. All Done! grades the whole
 *   task, records the attempt, and closes the panel.
 * - **Help mode and Hint**, in the same row, because they act on the app. Hint is
 *   withheld on the worked example, where the answer is already selected.
 * - **The selection**: the app reports what the student ticked and the host writes it into
 *   the linked blank, so the store holds the answer and the content grades it. A buggy or
 *   malicious app cannot mark itself correct — it never reports a verdict at all.
 *
 * The worked example (`given`) is a demonstration, not a task to perform: its answer
 * is prefilled in the store and in the app, it counts as done from the moment the panel
 * opens, and its `note` says why that answer is the only one.
 *
 * The host deliberately knows nothing about the app's UI. Adding a mock app adds no
 * host code.
 *
 * Sandboxed WITHOUT `allow-same-origin`: the app runs on an opaque origin, and
 * `postMessage` is the only channel. That is why tokens are pushed in rather than
 * fetched by the app.
 */
export function MockAppFrame({ stimulus }: { stimulus: MockAppStimulus }) {
  const ctx = useTextbookTask()!;
  const { l1, l2 } = useLanguage();
  const t = useT();
  const wide = useMediaQuery(WIDE);
  const resolveAsset = useMemo(() => createAssetResolver(ASSET_BASE_URL), []);
  /** The goals that print a task, in the app's own order. */
  const questions = useMemo(
    () => stimulus.goals.flatMap((goal) => (goal.prompt ? [{ id: goal.id, prompt: goal.prompt }] : [])),
    [stimulus.goals],
  );

  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  // Remounting the frame with a new key is the only reliable retry for an iframe
  // that failed to load.
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setAttempt((n) => n + 1);
    setStatus('loading');
  };
  const [open, setOpen] = useState(false);
  /** Which task the panel is on. */
  const [cursor, setCursor] = useState(0);
  /**
   * Tasks the student has submitted correctly, in this sitting.
   *
   * A `given` worked example counts as done from the start — its answer is prefilled —
   * so this is only the performed tasks; see `goalComplete`.
   */
  const [correctGoalIds, setCorrectGoalIds] = useState<string[]>([]);
  /**
   * Tasks whose Check answer has been pressed since they were last edited or revisited.
   *
   * Check answer disables once it has graded the answers on screen, exactly as the task
   * shell's does, and an edit — a selection change — re-arms it. Navigation clears it,
   * so coming back to a finished task finds the control available again.
   */
  const [checkedGoalIds, setCheckedGoalIds] = useState<string[]>([]);
  /** Set when Check answer found the task not done or not right; cleared on navigation. */
  const [note, setNote] = useState<'incorrect' | null>(null);
  /** What the app has selected for each task, as it is toggled. The blank follows it. */
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [helpMode, setHelpMode] = useState(false);
  const [height, setHeight] = useState(420);
  /**
   * The frame is rendered after mount, never in the server HTML.
   *
   * A frame in the server HTML starts loading while the client bundle is still
   * arriving, and the app announces itself the moment it has run — so its whole
   * handshake can be over before this component is hydrated and listening. Measured
   * on this page: the app posted `ready`, its first `progress` and its first `resize`
   * at 1161ms, and the first `message` listener here was attached at 1272ms. All three
   * went to nobody. `ready` is never re-sent, so the frame sat on 'loading' for good.
   *
   * The panel is only rendered once it is open, which is after mount by construction,
   * so the listener and the `load` handler always exist before the app can speak.
   */
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [popup, setPopup] = useState<{
    token: LemmatizedToken;
    position: { x: number; y: number; width?: number; height?: number };
    sentence?: string;
  } | null>(null);

  // The prompt is the panel's title, and it carries the same L1 translation the task
  // instructions do — under the L2 line, when the display setting asks for it.
  const { getL2 } = useSettingsContext();
  const showTranslation = getL2(l2.code).display.translation;
  const currentIndex = Math.min(cursor, Math.max(0, questions.length - 1));
  const current = questions[currentIndex];
  const promptTranslation = useInstructionTranslation(
    current?.prompt ?? '',
    l1.code,
    l2.code,
    showTranslation,
  );

  const send = useCallback((message: Record<string, unknown>) => {
    // Same-origin is not available on a sandboxed frame, so target '*'; the app
    // validates what it receives and this side validates what comes back.
    frameRef.current?.contentWindow?.postMessage(message, '*');
  }, []);

  // Tell the app about the environment.
  const sendInit = useCallback(() => {
    send({
      v: 1,
      type: 'init',
      payload: { l1: l1.code, l2: l2.code, helpMode },
    });
  }, [send, l1.code, l2.code, helpMode]);

  // The language pair can change while the frame is up, so it is announced again; on
  // mount this is a no-op, because there is no frame yet and the frame's own `load`
  // below is what greets the first document — and the document a retry mounts.
  useEffect(() => {
    sendInit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [l1.code, l2.code]);

  /**
   * Tell the app which task is being asked, and what is already selected for it.
   *
   * The picks come from the store, so going back to a task shows the answer that was
   * submitted for it and a task not yet reached shows nothing — the selection is per task
   * rather than one selection the student drags around with them. A `given` worked example
   * is included: it is demonstrated, not performed, so the app opens ① with its prefilled
   * answer already ticked.
   */
  const sendFocus = useCallback(
    (goalId: string | undefined, blankId: string | undefined) => {
      if (!goalId || !blankId) return;
      const picks = pickValues(ctx.store.getValue(blankId));
      send({ v: 1, type: 'focus', payload: { goalId, picks } });
    },
    [send, ctx.store],
  );

  /**
   * Tokenize the app's strings via the app's OWN lemmatize pipeline.
   *
   * `enqueueLemmatize` is the same batched queue `TokenizedText` uses, so the
   * app's text shares the cache and the batch instead of issuing its own calls.
   */
  const handleTokenize = useCallback(
    async (texts: string[]) => {
      const { enqueueLemmatize } = await import('@/lib/lemmatize-queue');
      const entries = await Promise.all(
        texts.map(async (text) => {
          try {
            const tokens = await enqueueLemmatize(text, l2.code);
            return [text, tokens] as const;
          } catch (err) {
            log('[LP Web] MockApp: tokenize failed for', text, err);
            return [text, []] as const;
          }
        }),
      );
      send({
        v: 1,
        type: 'tokens',
        payload: { map: Object.fromEntries(entries) },
      });
    },
    [send, l2.code],
  );

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // Only accept messages from this frame.
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data;
      if (!isAppToHostMessage(data)) return;
      if (!protocolCompatible(data.v)) {
        log('[LP Web] MockApp: incompatible protocol version', data.v);
        setStatus('failed');
        return;
      }

      switch (data.type) {
        case 'ready':
          setStatus('ready');
          log('[LP Web] MockApp ready:', data.payload.app, data.payload.goals.length, 'goals');
          break;
        case 'tokenize':
          void handleTokenize(data.payload.texts);
          break;
        case 'lookup': {
          const rect = data.payload.rect;
          // Frame-relative rect → host viewport, so the popup lands on the token.
          const frame = frameRef.current?.getBoundingClientRect();
          setPopup({
            token: {
              text: data.payload.text,
              lemmas: data.payload.lemma ? [{ lemma: data.payload.lemma }] : [],
            } as LemmatizedToken,
            position: {
              x: (frame?.left ?? 0) + rect.x,
              y: (frame?.top ?? 0) + rect.y,
              width: rect.width,
              height: rect.height,
            },
            sentence: data.payload.sentence,
          });
          break;
        }
        case 'selection': {
          // The app reports what is *selected*; the host grades it. Writing the blank here
          // is what makes the store the one answer: the final grade and the restore on the
          // next visit both read it.
          const link = stimulus.goals.find((g) => g.id === data.payload.goalId);
          if (!link) {
            log('[LP Web] MockApp: unknown goal id', data.payload.goalId);
            break;
          }
          setSelections((byGoal) => ({ ...byGoal, [link.id]: data.payload.picks }));
          // Changing the selection is editing the answer: it re-arms Check answer and
          // un-does the task's tick, exactly as a blank edit clears the shell's verdict.
          setCheckedGoalIds((ids) => ids.filter((id) => id !== link.id));
          setCorrectGoalIds((ids) => ids.filter((id) => id !== link.id));
          setNote(null);
          ctx.store.setValue(link.blankId, data.payload.picks.join(PICK_SEPARATOR));
          break;
        }
        case 'progress':
          // The app's own view of which goals its selections satisfy (ADR-0045 §3). The
          // panel grades from the store instead, so this is accepted and not acted on.
          break;
        case 'complete': {
          // Kept for an app that reports a goal without a selection model — it writes the
          // same blank a selection would.
          const link = stimulus.goals.find((g) => g.id === data.payload.goalId);
          if (!link) {
            log('[LP Web] MockApp: unknown goal id', data.payload.goalId);
            break;
          }
          ctx.store.setValue(link.blankId, data.payload.answer);
          break;
        }
        case 'resize':
          // Capped so one pathological report cannot make the panel scroll forever; a
          // seven-row result list is ~1200px, so 900 was clipping this app and giving it
          // an inner scrollbar on top of the panel's.
          setHeight(Math.max(220, Math.min(1600, data.payload.height)));
          break;
        default:
          break;
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [ctx.store, stimulus.goals, handleTokenize]);

  const toggleHelp = () => {
    const next = !helpMode;
    setHelpMode(next);
    send({ v: 1, type: 'help-mode', payload: { on: next } });
  };

  const isLast = currentIndex === questions.length - 1;

  const blankIdFor = (goalId: string | undefined) =>
    stimulus.goals.find((g) => g.id === goalId)?.blankId;

  /**
   * Whether what the student selected for this task is the expected answer.
   *
   * `isBlankCorrect` answers "does this count toward the score", and a `given` worked example
   * always does: it is pre-filled and excluded from scoring. That is the wrong question for a
   * step the student performs — and ① is now demonstrated rather than performed, so its
   * prefilled answer *is* the selection the panel shows. Relabelled for this comparison only;
   * the answer key and the set rule stay the blank's own.
   */
  const selectionIsRight = (blank: BlankSpec, picks: string[]) =>
    isBlankCorrect(
      blank.kind === 'given' ? { ...blank, kind: 'goal' } : blank,
      picks.join(PICK_SEPARATOR),
    );

  /** The picks for a goal: what the app reported, else what the store already holds. */
  const picksFor = (goalId: string): string[] => {
    const reported = selections[goalId];
    if (reported) return reported;
    const blankId = blankIdFor(goalId);
    return blankId ? pickValues(ctx.store.getValue(blankId)) : [];
  };

  const blankFor = (goalId: string | undefined): BlankSpec | undefined => {
    const blankId = blankIdFor(goalId);
    return blankId ? ctx.task.blanks?.[blankId] : undefined;
  };

  /**
   * A worked example: the goal the workbook pre-fills.
   *
   * It is demonstrated rather than performed — the answer arrives selected, the task counts
   * as done from the moment the panel opens, and the hint (which would point at an already
   * selected row) is withheld.
   */
  const isExample = (goalId: string | undefined) => blankFor(goalId)?.kind === 'given';

  /**
   * Whether the task is done: checked correct, or the prefilled example, whose answer is
   * right by construction. Only a performed task can be wrong before it is checked, so
   * reading the example's selection here cannot reveal an unchecked verdict.
   */
  const goalComplete = (goalId: string | undefined): boolean => {
    if (!goalId) return false;
    if (correctGoalIds.includes(goalId)) return true;
    if (!isExample(goalId)) return false;
    const blank = blankFor(goalId);
    return Boolean(blank) && selectionIsRight(blank!, picksFor(goalId));
  };

  const currentComplete = goalComplete(current?.id);
  const currentChecked = current ? checkedGoalIds.includes(current.id) : false;
  /**
   * The paginator's label: `Task 1/6`, with `(Example)` on the prefilled worked example —
   * it is a demonstration, and the label says so rather than leaving the student to infer
   * it from the tick.
   */
  const paginatorLabel = current
    ? `${t('label.task_number', { number: `${currentIndex + 1}/${questions.length}` })}${
        isExample(current.id) ? ` (${t('label.example')})` : ''
      }`
    : '';

  /**
   * Keep the app on the task the panel is showing, and holding that task's selection.
   *
   * The app cannot know either on its own — the tasks live in the content and the answers
   * live in the store — so every move is announced. A task the student has already answered
   * comes back with its picks; one they have not reached arrives empty, which is what stops
   * a selection following them from task to task. The worked example comes back with its
   * prefilled answer, because that is the state the panel shows for it.
   */
  const currentBlankId = blankIdFor(current?.id);
  useEffect(() => {
    if (open) sendFocus(current?.id, currentBlankId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, current?.id, currentBlankId]);

  /**
   * Check one task's answer.
   *
   * The student's **selection is the answer**, and the content grades it — the same
   * `isBlankCorrect` comparison the final grade uses. So a task can be checked wrong,
   * which is the point: an empty selection, a single train where the task asks for all of
   * them, or a train the task does not name all read as incorrect.
   *
   * The selection is graded rather than the blank, because a `given` worked example is
   * pre-filled and not writable: reading the blank back would tell a student who ticked the
   * wrong train that they were right. Non-`given` blanks agree either way, since ticking
   * writes them.
   */
  const checkTask = () => {
    if (!current) return;
    const goal = stimulus.goals.find((g) => g.id === current.id);
    const blank = goal ? ctx.task.blanks?.[goal.blankId] : undefined;
    const picks = picksFor(current.id);
    const correct =
      Boolean(blank && goal) && picks.length > 0 && selectionIsRight(blank!, picks);

    // Checked either way: the button disables until the answer is edited, so a wrong
    // answer cannot be re-checked by pressing the same button again.
    setCheckedGoalIds((ids) => (ids.includes(current.id) ? ids : [...ids, current.id]));
    setNote(correct ? null : 'incorrect');
    if (!correct) return;

    setCorrectGoalIds((ids) => (ids.includes(current.id) ? ids : [...ids, current.id]));
    toast.success(t('review.answer_correct'));
  };

  const goTo = (index: number) => {
    // Revisiting a task puts the panel back in that task's state: its answer is restored
    // by `focus`, and its Check answer is available again rather than still disabled.
    setNote(null);
    setCheckedGoalIds([]);
    setCursor(index);
  };

  /** All Done!: grade the whole task and record the attempt, which is what marks it done. */
  const finishTask = () => {
    ctx.store.submit();
    setOpen(false);
  };

  if (status === 'failed' && !open) {
    // Never let a broken app block the exercise: fall back to the workbook
    // screenshot so the questions stay answerable.
    return (
      <div className="flex flex-col gap-2">
        <p className="text-xs text-muted-foreground">{t('msg.app_unavailable')}</p>
        <button
          type="button"
          onClick={retry}
          className="inline-flex w-fit items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground hover:bg-muted"
        >
          <RetryIcon />
          {t('action.retry')}
        </button>
        {stimulus.fallbackImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={resolveAsset(stimulus.fallbackImage)}
            alt=""
            className="w-full rounded-lg border border-border"
          />
        )}
        {stimulus.goals.map((goal) => (
          <label key={goal.id} className="flex items-center gap-2 text-sm text-foreground">
            <span className="flex-1">{goal.prompt}</span>
            <input
              type="text"
              value={ctx.store.getValue(goal.blankId)}
              onChange={(e) => ctx.store.setValue(goal.blankId, e.target.value)}
              className="w-28 rounded border border-border bg-transparent px-2 py-1"
            />
          </label>
        ))}
      </div>
    );
  }

  /**
   * The top bar is the close affordance and nothing else.
   *
   * Which task this is lives with the prompt it describes — the paginator heads the
   * bottom bar — so naming the step here would be the same label twice. No rule under
   * it either: it separates nothing (ADR-0042's close affordance stays visible either
   * way).
   */
  const topBar = (
    <div className="flex justify-end">
      <button
        type="button"
        onClick={() => setOpen(false)}
        aria-label={t('action.close')}
        className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );

  const title = current
    ? wide
      ? <DialogTitle className="text-sm leading-relaxed font-normal">
          <TokenizedText text={current.prompt} l2Code={l2.code} />
        </DialogTitle>
      : <SheetTitle className="text-sm leading-relaxed font-normal">
          <TokenizedText text={current.prompt} l2Code={l2.code} />
        </SheetTitle>
    : null;

  /**
   * The worked example's explanation: the UI sentence that says the answer is prefilled,
   * then the content's own note on why it is the only right one.
   */
  const exampleGoal = current ? stimulus.goals.find((g) => g.id === current.id) : undefined;
  const exampleNote = current
    ? [
        isExample(current.id) ? t('msg.mock_app_example_prefilled') : null,
        exampleGoal?.note,
      ]
        .filter(Boolean)
        .join(' ')
    : '';

  /**
   * The help-mode banner, inside the app frame and above the app itself.
   *
   * It is a banner rather than a colour swap: the app is pushed down under it, so no part
   * of the screen is covered, the mode is stated in words instead of implied by a
   * restyled screen, and the app keeps the colours its own design gives it. The height
   * matches the Check answer control it shares a bar width with. Its close control turns
   * the mode off.
   */
  const helpBanner = (
    <div className="relative flex h-8 shrink-0 items-center justify-center bg-primary px-10 text-sm font-medium text-primary-foreground">
      <span className="truncate">{t('msg.popup_dictionary_enabled')}</span>
      <button
        type="button"
        onClick={toggleHelp}
        aria-label={t('action.close')}
        className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-primary-foreground/80 hover:bg-primary-foreground/10 hover:text-primary-foreground"
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  );

  const app = (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card">
      {helpMode && helpBanner}
      {/* The app scrolls under the banner, so the mode stays stated however far down the
          screen the student has scrolled. */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {status === 'loading' && (
          <p className="p-4 text-sm text-muted-foreground">{t('msg.loading')}</p>
        )}
        {status === 'failed' ? (
          <div className="flex flex-col items-start gap-2 p-4">
            <p className="text-xs text-muted-foreground">{t('msg.app_unavailable')}</p>
            <button
              type="button"
              onClick={retry}
              className="inline-flex w-fit items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground hover:bg-muted"
            >
              <RetryIcon />
              {t('action.retry')}
            </button>
          </div>
        ) : (
          mounted && (
            <iframe
              // Remounting with a new key is the only reliable retry for a frame
              // that failed to load.
              key={attempt}
              ref={frameRef}
              title={stimulus.app}
              src={mockAppHref(MOCK_APP_BASE_URL, stimulus.app)}
              // No allow-same-origin: the app must not reach host storage or the DOM.
              sandbox="allow-scripts"
              onLoad={() => {
                // The frame has a document now, which is the first moment it can
                // hear anything — and the moment a retry's new document needs its
                // own `init`. `init` is idempotent, and so is `focus`.
                sendInit();
                sendFocus(current?.id, currentBlankId);
                // A frame that loads but never says 'ready' is broken; give it a beat.
                window.setTimeout(() => {
                  setStatus((s) => (s === 'loading' ? 'failed' : s));
                }, 4000);
              }}
              onError={() => setStatus('failed')}
              style={{ height, width: '100%', border: 0 }}
            />
          )
        )}
      </div>
    </div>
  );

  /**
   * The bottom bar, top to bottom: the paginator, the prompt (with its translation and
   * the worked example's note), then the controls.
   *
   * Check answer never becomes Next. It grades the selection and disables until the
   * selection is edited, which is the same contract the task shell's Check answers has;
   * moving on is the separate Next (or All Done! on the last task) beside it. Help mode
   * is icon-only: the banner over the app states that it is on, so the label was noise
   * next to the controls it shares the row with. It keeps its accessible name.
   */
  const bottomBar = (
    <div className="flex flex-col gap-2 border-t border-border pt-3">
      {current && (
        <div className="flex flex-col gap-1">
          {/* The paginator heads the task: which one this is, how far through the six, and
              how to reach the rest. Left-aligned, directly above the prompt it navigates.
              Back is always available — reviewing a task you have done is not a mistake —
              while forward waits for the task to be done, so the six are worked in order.
              A done task carries the same tick the task list does. */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => goTo(Math.max(0, currentIndex - 1))}
              disabled={currentIndex === 0}
              aria-label={t('action.previous')}
              className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </button>
            <span className="text-xs text-muted-foreground tabular-nums">{paginatorLabel}</span>
            {currentComplete && (
              <>
                <Check className="h-3.5 w-3.5 text-primary" aria-hidden />
                <span className="sr-only">{t('label.completed')}</span>
              </>
            )}
            <button
              type="button"
              onClick={() => goTo(currentIndex + 1)}
              disabled={!currentComplete || isLast}
              aria-label={t('action.next')}
              className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <ChevronRight className="h-4 w-4" aria-hidden />
            </button>
          </div>
          {title}
          {promptTranslation && (
            <p className="text-sm text-muted-foreground">{promptTranslation}</p>
          )}
          {exampleNote && <p className="text-xs text-muted-foreground">{exampleNote}</p>}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={toggleHelp}
          aria-pressed={helpMode}
          aria-label={t('label.enable_popup_dictionary')}
          title={t('label.enable_popup_dictionary')}
          className={`inline-flex items-center rounded-md border p-2 transition-colors ${
            helpMode
              ? 'border-primary bg-primary/10 text-primary'
              : 'border-border text-foreground hover:bg-muted'
          }`}
        >
          <BookA className="h-4 w-4" aria-hidden />
        </button>
        {/* The worked example arrives answered, so a hint would point at the row that is
            already selected and say nothing. It is withheld rather than disabled. */}
        {!isExample(current?.id) && (
          <button
            type="button"
            onClick={() => send({ v: 1, type: 'hint' })}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs text-foreground hover:bg-muted"
          >
            <Lightbulb className="h-3.5 w-3.5" aria-hidden />
            {t('action.hint')}
          </button>
        )}

        {/* A wrong check is acknowledged without a toast, so the student knows the press
            registered and the control is now disabled until they change the answer. */}
        {note === 'incorrect' && (
          <span role="status" className="text-xs text-muted-foreground">
            {t('review.answer_incorrect')}
          </span>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={checkTask}
            disabled={!current || currentChecked}
            className="rounded-md bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {t('action.check_answer')}
          </button>
          {isLast ? (
            // All Done! is the last task's Next: it grades the whole task, records the
            // attempt and closes the panel. Bordered like the shell's Next, so the row
            // has one primary control.
            <button
              type="button"
              onClick={finishTask}
              disabled={!currentComplete}
              className="rounded-md border border-border px-4 py-1.5 text-sm text-foreground transition-colors hover:bg-muted disabled:opacity-50"
            >
              {t('msg.all_done')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => goTo(currentIndex + 1)}
              disabled={!currentComplete}
              className="rounded-md border border-border px-4 py-1.5 text-sm text-foreground transition-colors hover:bg-muted disabled:opacity-50"
            >
              {t('action.next')}
            </button>
          )}
        </div>
      </div>
    </div>
  );

  const panel = (
    <>
      {topBar}
      {app}
      {bottomBar}
    </>
  );

  return (
    <section className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex w-fit items-center gap-2 rounded-lg bg-primary px-5 py-3 text-base font-medium text-primary-foreground transition-colors hover:bg-primary/90"
      >
        <ExternalLink className="h-5 w-5" aria-hidden />
        {t('action.launch_mini_app')}
      </button>

      {wide ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent
            showCloseButton={false}
            className="flex max-h-[85vh] min-h-0 w-[min(32rem,92vw)] max-w-none flex-col gap-3 p-4"
          >
            {panel}
          </DialogContent>
        </Dialog>
      ) : (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent
            side="bottom"
            showCloseButton={false}
            className="flex max-h-[88vh] min-h-0 flex-col gap-3 rounded-t-2xl p-4"
          >
            {panel}
          </SheetContent>
        </Sheet>
      )}

      {popup && (
        <DictionaryPopup
          token={popup.token}
          l1Code={l1.code}
          l2Code={l2.code}
          position={popup.position}
          // `form` is the surface the word was tapped in; `text` is the L2
          // sentence it sat in, which is what a saved word should carry.
          context={
            popup.sentence
              ? { text: popup.sentence, form: popup.token.text }
              : undefined
          }
          onClose={() => setPopup(null)}
        />
      )}
    </section>
  );
}
