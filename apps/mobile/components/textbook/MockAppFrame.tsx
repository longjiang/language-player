import { makeMobileSnippet } from '@/lib/saved-source-navigation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, TextInput, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import {
  BookA,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Lightbulb,
  X,
} from 'lucide-react-native';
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
import { ASSET_BASE_URL } from '@/lib/asset-url';
import { MOCK_APP_BASE_URL } from '@/lib/mock-app-url';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { useInstructionTranslation } from '@/hooks/use-instruction-translation';
import { log } from '@/lib/logger';
import { ICON_MUTED, ICON_ON_PRIMARY, ICON_PRIMARY } from '@/lib/theme-colors';
import { DictionaryPopup } from '@/components/dictionary/DictionaryPopup';
import { TokenizedText } from '@/components/TokenizedText';
import * as Dialog from '@/components/ui/dialog';
import { useTextbookTask } from './task-provider';

/**
 * Host for a self-contained mock app (SPEC-095, ADR-0045).
 *
 * The mobile counterpart of the web frame, and the same shape: the page carries a
 * launch button, the app opens in a panel over it — a bottom sheet below 768, a
 * centered dialog at or above (SPEC-052's policy, ADR-0042's container), and the host
 * asks one task at a time.
 *
 * Inside the panel the host owns the same five things the web frame does:
 *
 * - the paginator — `‹ Task 1/6 ✔ ›` — heading the task block, left-aligned above the
 *   prompt, with the controls under it;
 * - **Check answer**, which grades the current selection and disables until the
 *   selection changes; it never turns into Next;
 * - **Next** — or **All Done!** on the last task — the same bordered control the task
 *   shell uses, enabled once the task is done;
 * - help mode and hint, in the same row (hint withheld on the worked example);
 * - the prompt's L1 translation under it, when the display setting asks for it.
 *
 * The bridge LOGIC is identical to web — same message set, same validation, same
 * grading — but the transport is not: RN's WebView delivers messages as a string on
 * `onMessage` and receives them through `injectJavaScript`, where web uses structured
 * `postMessage` both ways. That difference is contained to `send` and `onMessage`.
 */
export function MockAppFrame({ stimulus }: { stimulus: MockAppStimulus }) {
  const ctx = useTextbookTask()!;
  const { l1Lang, l2Lang } = useLanguage();
  const t = useT();
  const { isMd } = useResponsive();
  const resolveAsset = useMemo(() => createAssetResolver(ASSET_BASE_URL), []);
  /** The goals that print a task, in the app's own order. */
  const questions = useMemo(
    () => stimulus.goals.flatMap((goal) => (goal.prompt ? [{ id: goal.id, prompt: goal.prompt }] : [])),
    [stimulus.goals],
  );

  const webRef = useRef<WebView | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setAttempt((n) => n + 1);
    setStatus('loading');
  };
  const [open, setOpen] = useState(false);
  /** Which task the header is on. */
  const [cursor, setCursor] = useState(0);
  /**
   * Tasks the student has checked correctly, in this sitting.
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
  /**
   * The transient verdict — RN has no toast stack, so the correct/incorrect toast is a
   * pill. Cleared by the next edit or navigation.
   */
  const [flash, setFlash] = useState<'correct' | 'incorrect' | null>(null);
  /** What the app has selected for each task, as it is toggled. The blank follows it. */
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [helpMode, setHelpMode] = useState(false);
  const [popup, setPopup] = useState<{
    word: string;
    lemma?: string;
    context?: string;
  } | null>(null);

  // The prompt is the panel's title, and it carries the same L1 translation the task
  // instructions do — under the L2 line, when the display setting asks for it.
  const { getL2 } = useSettingsContext();
  const showTranslation = getL2(l2Lang.code).display.translation;
  const currentIndex = Math.min(cursor, Math.max(0, questions.length - 1));
  const current = questions[currentIndex];
  const promptTranslation = useInstructionTranslation(
    current?.prompt ?? '',
    l1Lang.code,
    l2Lang.code,
    showTranslation,
  );

  /** Deliver a host message to the app: RN has no postMessage, so inject a call. */
  const send = useCallback((message: Record<string, unknown>) => {
    const json = JSON.stringify(message);
    webRef.current?.injectJavaScript(
      `window.dispatchEvent(new MessageEvent('message', { data: ${json} })); true;`,
    );
  }, []);

  const sendInit = useCallback(() => {
    send({
      v: 1,
      type: 'init',
      payload: { l1: l1Lang.code, l2: l2Lang.code, helpMode },
    });
  }, [send, l1Lang.code, l2Lang.code, helpMode]);

  useEffect(() => {
    sendInit();
    // Only on mount / language change; help mode has its own message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [l1Lang.code, l2Lang.code]);

  /**
   * Tokenize the app's strings with this app's own lemmatizer, which has an
   * offline fallback chain — so help mode still works without the server here,
   * unlike web.
   */
  const handleTokenize = useCallback(
    async (texts: string[]) => {
      const { lemmatizeText } = await import('@/lib/tokenizer');
      const entries = await Promise.all(
        texts.map(async (text) => {
          try {
            const tokens = await lemmatizeText(text, l2Lang.code);
            return [text, tokens] as const;
          } catch (err) {
            log('[LP Mobile] MockApp: tokenize failed for', text, err);
            return [text, []] as const;
          }
        }),
      );
      send({ v: 1, type: 'tokens', payload: { map: Object.fromEntries(entries) } });
    },
    [send, l2Lang.code],
  );

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let data: unknown;
      try {
        data = JSON.parse(event.nativeEvent.data);
      } catch {
        return; // Not our protocol.
      }
      if (!isAppToHostMessage(data)) return;
      if (!protocolCompatible(data.v)) {
        log('[LP Mobile] MockApp: incompatible protocol version', data.v);
        setStatus('failed');
        return;
      }

      switch (data.type) {
        case 'ready':
          setStatus('ready');
          break;
        case 'tokenize':
          void handleTokenize(data.payload.texts);
          break;
        case 'lookup':
          setPopup({
            word: data.payload.text,
            lemma: data.payload.lemma,
            context: data.payload.sentence,
          });
          break;
        case 'selection': {
          // The app reports what is *selected*; the host grades it. Writing the blank here
          // is what makes the store the one answer: the final grade and the restore on the
          // next visit both read it.
          const link = stimulus.goals.find((g) => g.id === data.payload.goalId);
          if (!link) {
            log('[LP Mobile] MockApp: unknown goal id', data.payload.goalId);
            break;
          }
          setSelections((byGoal) => ({ ...byGoal, [link.id]: data.payload.picks }));
          // Changing the selection is editing the answer: it re-arms Check answer and
          // un-does the task's tick, exactly as a blank edit clears the shell's verdict.
          setCheckedGoalIds((ids) => ids.filter((id) => id !== link.id));
          setCorrectGoalIds((ids) => ids.filter((id) => id !== link.id));
          setFlash(null);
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
            log('[LP Mobile] MockApp: unknown goal id', data.payload.goalId);
            break;
          }
          ctx.store.setValue(link.blankId, data.payload.answer);
          break;
        }
        case 'resize':
          // Deliberately unused here: the panel is a fixed-height sheet or dialog and
          // the WebView fills it, so the app's own scrolling handles content taller
          // than the panel. Web sizes its iframe to this height instead, because its
          // panel scrolls around the frame rather than inside it.
          break;
        default:
          break;
      }
    },
    [ctx.store, stimulus.goals, handleTokenize],
  );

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
   * Check one task's answer.
   *
   * The student's **selection is the answer**, and the content grades it — the same
   * comparison the final grade uses. So a task can be checked wrong, which is the point:
   * an empty selection, a single train where the task asks for all of them, or a train the
   * task does not name all read as incorrect.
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
    // The verdict is a toast for both outcomes — the same acknowledgement for right and
    // wrong, so a wrong press never reads as a missing press.
    setFlash(correct ? 'correct' : 'incorrect');
    setTimeout(() => setFlash(null), 1800);
    if (!correct) return;

    setCorrectGoalIds((ids) => (ids.includes(current.id) ? ids : [...ids, current.id]));
  };

  const goTo = (index: number) => {
    // Revisiting a task puts the panel back in that task's state: its answer is restored
    // by `focus`, and its Check answer is available again rather than still disabled.
    setFlash(null);
    setCheckedGoalIds([]);
    setCursor(index);
  };

  /**
   * Keep the app on the task the panel is showing, and holding that task's selection.
   *
   * The app cannot know either on its own — the tasks live in the content and the answers in
   * the store — so every move is announced. A task the student has already answered comes
   * back with its picks; one they have not reached arrives empty, which is what stops a
   * selection following them from task to task. The worked example comes back with its
   * prefilled answer, because that is the state the panel shows for it.
   */
  const sendFocus = useCallback(
    (goalId: string | undefined, blankId: string | undefined) => {
      if (!goalId || !blankId) return;
      const picks = pickValues(ctx.store.getValue(blankId));
      send({ v: 1, type: 'focus', payload: { goalId, picks } });
    },
    [send, ctx.store],
  );

  /** All Done!: grade the whole task and record the attempt, which is what marks it done. */
  const finishTask = () => {
    ctx.store.submit();
    setOpen(false);
  };

  if (status === 'failed' && !open) {
    // Never let a broken app block the exercise: fall back to the workbook
    // screenshot so the questions stay answerable.
    return (
      <View className="gap-2">
        <Text className="text-xs text-muted-foreground">{t('msg.app_unavailable')}</Text>
        <Pressable
          onPress={retry}
          accessibilityRole="button"
          className="self-start rounded-md border border-border bg-background px-2.5 py-1.5"
        >
          <Text className="text-xs text-foreground">{t('action.retry')}</Text>
        </Pressable>
        {stimulus.fallbackImage && (
          <Image
            source={{ uri: resolveAsset(stimulus.fallbackImage) }}
            resizeMode="contain"
            style={{ width: '100%', aspectRatio: 3 / 4 }}
            className="rounded-lg border border-border"
          />
        )}
        {stimulus.goals.map((goal) => (
          <View key={goal.id} className="flex-row items-center gap-2">
            <Text className="flex-1 text-sm text-foreground">{goal.prompt}</Text>
            <TextInput
              value={ctx.store.getValue(goal.blankId)}
              onChangeText={(v) => ctx.store.setValue(goal.blankId, v)}
              autoCapitalize="characters"
              autoCorrect={false}
              className="w-28 rounded border border-border px-2 py-1 text-foreground"
            />
          </View>
        ))}
      </View>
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
    <View className="flex-row justify-end">
      <Pressable
        onPress={() => setOpen(false)}
        accessibilityRole="button"
        accessibilityLabel={t('action.close')}
        className="rounded-md p-1.5"
      >
        <X size={16} color={ICON_MUTED} />
      </Pressable>
    </View>
  );

  const title = current ? (
    <Dialog.Title className="text-sm font-normal leading-relaxed text-foreground">
      <TokenizedText ctx={{source:makeMobileSnippet('textbook')}} text={current.prompt} l2Code={l2Lang.code} />
    </Dialog.Title>
  ) : null;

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
   * matches the Check answer control. Its close control turns the mode off.
   */
  const helpBanner = (
    <View className="relative h-8 shrink-0 flex-row items-center justify-center bg-primary px-10">
      <Text
        numberOfLines={1}
        className="text-sm font-medium text-primary-foreground"
      >
        {t('msg.popup_dictionary_enabled')}
      </Text>
      <Pressable
        onPress={toggleHelp}
        accessibilityRole="button"
        accessibilityLabel={t('action.close')}
        hitSlop={8}
        className="absolute top-0 right-1 bottom-0 justify-center px-1"
      >
        <X size={14} color={ICON_ON_PRIMARY} />
      </Pressable>
    </View>
  );

  const appPane = (
    <View className="flex-1 overflow-hidden rounded-lg border border-border bg-card">
      {helpMode && helpBanner}
      {status === 'failed' ? (
        // The panel keeps the failure visible where the app was, so the student is not
        // left wondering why the screen went blank; closing it reveals the workbook
        // fallback behind, which is what keeps the task answerable.
        <View className="items-start gap-2 p-4">
          <Text className="text-xs text-muted-foreground">{t('msg.app_unavailable')}</Text>
          <Pressable
            onPress={retry}
            accessibilityRole="button"
            className="flex-row items-center gap-1.5 self-start rounded-md border border-border bg-background px-2.5 py-1.5"
          >
            <Text className="text-xs text-foreground">{t('action.retry')}</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {status === 'loading' && (
            <View className="absolute inset-0 z-10 items-center justify-center">
              <ActivityIndicator />
              <Text className="mt-2 text-sm text-muted-foreground">{t('msg.loading')}</Text>
            </View>
          )}
          <WebView
            // Remounting with a new key is how a failed WebView is retried.
            key={`${stimulus.app}:${attempt}`}
            ref={webRef}
            source={{ uri: mockAppHref(MOCK_APP_BASE_URL, stimulus.app) }}
            originWhitelist={['*']}
            javaScriptEnabled
            // The bridge is the only channel; no native file access.
            allowFileAccess={false}
            allowFileAccessFromFileURLs={false}
            allowUniversalAccessFromFileURLs={false}
            onMessage={onMessage}
            onError={() => setStatus('failed')}
            onHttpError={() => setStatus('failed')}
            onLoadEnd={() => {
              // `init` is delivered by injecting script, which needs a live document:
              // the mount-time send races this WebView coming up, so re-announce on
              // load, as web does. `init` is idempotent, and so is `focus`.
              sendInit();
              sendFocus(current?.id, currentBlankId);
              // A frame that loads but never says 'ready' is broken; give it a beat
              // rather than leaving the student on a spinner.
              setTimeout(() => {
                setStatus((s) => (s === 'loading' ? 'failed' : s));
              }, 4000);
            }}
            style={{ flex: 1 }}
          />
        </>
      )}
    </View>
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
    <View className="gap-2 border-t border-border pt-3">
      {current && (
        <View className="gap-1">
          {/* The paginator heads the task: which one this is, how far through the six, and
              how to reach the rest. Left-aligned, directly above the prompt it navigates.
              Back is always available — reviewing a task you have done is not a mistake —
              while forward waits for the task to be done, so the six are worked in order.
              A done task carries the same tick the task list does. */}
          <View className="flex-row items-center gap-1">
            <Pressable
              onPress={() => goTo(Math.max(0, currentIndex - 1))}
              disabled={currentIndex === 0}
              accessibilityRole="button"
              accessibilityLabel={t('action.previous')}
              accessibilityState={{ disabled: currentIndex === 0 }}
              className={`rounded-md p-1 ${currentIndex === 0 ? 'opacity-40' : ''}`}
            >
              <ChevronLeft size={18} color={ICON_MUTED} />
            </Pressable>
            <Text
              className="text-xs text-muted-foreground"
              accessibilityLabel={
                currentComplete ? `${paginatorLabel}, ${t('label.completed')}` : undefined
              }
            >
              {paginatorLabel}
            </Text>
            {currentComplete && <Check size={14} color={ICON_PRIMARY} />}
            <Pressable
              onPress={() => goTo(currentIndex + 1)}
              disabled={!currentComplete || isLast}
              accessibilityRole="button"
              accessibilityLabel={t('action.next')}
              accessibilityState={{ disabled: !currentComplete || isLast }}
              className={`rounded-md p-1 ${!currentComplete || isLast ? 'opacity-40' : ''}`}
            >
              <ChevronRight size={18} color={ICON_MUTED} />
            </Pressable>
          </View>
          {title}
          {promptTranslation && (
            <Text className="text-sm text-muted-foreground">{promptTranslation}</Text>
          )}
          {exampleNote && <Text className="text-xs text-muted-foreground">{exampleNote}</Text>}
        </View>
      )}

      <View className="flex-row flex-wrap items-center gap-2">
        <Pressable
          onPress={toggleHelp}
          accessibilityRole="button"
          accessibilityState={{ selected: helpMode }}
          accessibilityLabel={t('label.enable_popup_dictionary')}
          className={`items-center rounded-md border p-2 ${
            helpMode ? 'border-primary bg-primary/10' : 'border-border'
          }`}
        >
          <BookA size={16} color={helpMode ? ICON_PRIMARY : ICON_MUTED} />
        </Pressable>
        {/* The worked example arrives answered, so a hint would point at the row that is
            already selected and say nothing. It is withheld rather than disabled. */}
        {!isExample(current?.id) && (
          <Pressable
            onPress={() => send({ v: 1, type: 'hint' })}
            accessibilityRole="button"
            className="flex-row items-center gap-1.5 rounded-md border border-border px-3 py-1.5"
          >
            <Lightbulb size={14} color={ICON_MUTED} />
            <Text className="text-xs text-foreground">{t('action.hint')}</Text>
          </Pressable>
        )}

        <View className="ml-auto flex-row flex-wrap items-center gap-2">
          <Pressable
            onPress={checkTask}
            disabled={!current || currentChecked}
            accessibilityRole="button"
            accessibilityState={{ disabled: !current || currentChecked }}
            className={`rounded-md bg-primary px-4 py-1.5 ${currentChecked ? 'opacity-50' : ''}`}
          >
            <Text className="text-sm font-medium text-primary-foreground">
              {t('action.check_answer')}
            </Text>
          </Pressable>
          {isLast ? (
            // All Done! is the last task's Next: it grades the whole task, records the
            // attempt and closes the panel. Bordered like the shell's Next, so the row
            // has one primary control.
            <Pressable
              onPress={finishTask}
              disabled={!currentComplete}
              accessibilityRole="button"
              accessibilityState={{ disabled: !currentComplete }}
              className={`rounded-md border border-border px-4 py-1.5 ${
                currentComplete ? '' : 'opacity-50'
              }`}
            >
              <Text className="text-sm text-foreground">{t('msg.all_done')}</Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={() => goTo(currentIndex + 1)}
              disabled={!currentComplete}
              accessibilityRole="button"
              accessibilityState={{ disabled: !currentComplete }}
              className={`rounded-md border border-border px-4 py-1.5 ${
                currentComplete ? '' : 'opacity-50'
              }`}
            >
              <Text className="text-sm text-foreground">{t('action.next')}</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );

  /** The app itself is only mounted here, so it cannot load before the host listens. */
  const currentBlankId = blankIdFor(current?.id);
  useEffect(() => {
    if (open) sendFocus(current?.id, currentBlankId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, current?.id, currentBlankId]);

  const panel = (
    <View className="flex-1 gap-3">
      {/* RN has no toast stack, so the verdict toast is a pill over the panel — the same
          shape `SettingsDialog` uses. Both outcomes get one, in their own colours. */}
      {flash && (
        <View
          className={`absolute top-1 right-1 z-50 rounded-full px-3 py-1.5 ${
            flash === 'correct' ? 'bg-primary/90' : 'bg-destructive/90'
          }`}
        >
          <Text
            className={`text-xs font-medium ${
              flash === 'correct' ? 'text-primary-foreground' : 'text-destructive-foreground'
            }`}
          >
            {flash === 'correct'
              ? `✓ ${t('review.answer_correct')}`
              : `✗ ${t('review.answer_incorrect')}`}
          </Text>
        </View>
      )}
      {topBar}
      {appPane}
      {bottomBar}
    </View>
  );

  return (
    <View className="gap-2">
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        className="flex-row items-center gap-2 self-start rounded-lg bg-primary px-5 py-3"
      >
        <ExternalLink size={20} color={ICON_ON_PRIMARY} />
        <Text className="text-base font-medium text-primary-foreground">
          {t('action.launch_mini_app')}
        </Text>
      </Pressable>

      <Dialog.Root
        open={open}
        onOpenChange={(next) => {
          if (!next) setOpen(false);
        }}
      >
        <Dialog.Portal>
          {isMd ? (
            <Dialog.Content
              containerClassName="px-4"
              className="h-[85%] w-full max-w-2xl gap-0 rounded-xl border border-border bg-background p-4"
            >
              <View className="flex-1">{panel}</View>
            </Dialog.Content>
          ) : (
            <Dialog.SheetContent className="h-[85%]">
              <View className="flex-1">{panel}</View>
            </Dialog.SheetContent>
          )}
        </Dialog.Portal>
      </Dialog.Root>

      {popup && (
        <DictionaryPopup
          visible
          word={popup.word}
          lemma={popup.lemma}
          context={popup.context}
          ctx={{source:makeMobileSnippet('textbook')}}
          onClose={() => setPopup(null)}
        />
      )}
    </View>
  );
}
