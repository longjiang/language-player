import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  BlankSelectionStore,
  TaskResponseStore,
  type BookMeta,
  type PersistedTaskState,
  type Task,
} from '@langplayer/textbooks';
import {
  adoptedTaskState,
  expandAcceptedVariants,
  findTask,
  isCompatibleContentVersion,
  normalisePersistedTaskState,
  taskBlankSignatures,
  taskContentDigest,
} from '@langplayer/textbooks';
import { toTraditional } from '@/lib/chinese-script';
import { log } from '@/lib/logger';

export interface TextbookTaskContextValue {
  task: Task;
  book: BookMeta;
  store: TaskResponseStore;
  /** Which blank the option bank fills next. */
  selection: BlankSelectionStore;
}

const TextbookTaskContext = createContext<TextbookTaskContextValue | null>(null);

/**
 * Read the current textbook task, or null when not inside one.
 *
 * `TokenizedText` uses this to decide whether to render `{{bN}}` markers as
 * interactive blanks, so it stays behaviourally unchanged everywhere else.
 */
export function useTextbookTask(): TextbookTaskContextValue | null {
  return useContext(TextbookTaskContext);
}

export const TEXTBOOK_STORAGE_PREFIX = 'lp:textbook:';

/**
 * Read a saved attempt.
 *
 * AsyncStorage is asynchronous, unlike web's localStorage, so the caller loads
 * this *before* mounting the provider and passes the result in — that keeps
 * `TaskResponseStore` synchronous and identical on both platforms.
 */
export async function loadPersistedTask(
  taskId: string,
  contentVersion?: number,
  book?: BookMeta,
): Promise<PersistedTaskState | null> {
  try {
    const raw = await AsyncStorage.getItem(TEXTBOOK_STORAGE_PREFIX + taskId);
    if (!raw) return null;
    // One migration point: legacy `attempts[]` state is collapsed here, so the
    // store never sees the old shape (SPEC-111).
    const parsed = normalisePersistedTaskState(JSON.parse(raw));
    if (!parsed || parsed.taskId !== taskId) return null;

    // ── The per-blank gate (ADR-0057) ──
    // Where the caller has the book, a saved answer is checked against the blank it answers:
    // a changed question loses its answer, and nothing else does. This is the rule the store
    // applies too; doing it here as well means the readers — the recall card, a carried slot,
    // the sync mirror — cannot show answers the task itself would have dropped.
    const task = book ? findTask(book, taskId) : null;
    if (task) {
      const adopted = adoptedTaskState(task, parsed);
      // State saved before signatures existed has no per-blank evidence, so the version gate is
      // the whole decision for it — exactly as the store treats it. (Self-describing state is
      // filtered per blank below and does not depend on the version at all.)
      if (
        !adopted.hadSignatures &&
        contentVersion !== undefined &&
        !isCompatibleContentVersion(parsed.contentVersion, contentVersion)
      ) {
        const answers = Object.values(parsed.responses ?? {}).filter((value) => value.trim())
          .length;
        log(
          '[LP Mobile] Textbook: discarding legacy state for',
          taskId,
          `- ${answers} answer(s), attempt: ${parsed.attempt ? 'yes' : 'no'}`,
          `- saved under content version ${parsed.contentVersion}, book is ${contentVersion}`,
        );
        return null;
      }
      if (adopted.droppedBlankIds.length > 0) {
        log(
          '[LP Mobile] Textbook: dropped changed blank answers for',
          taskId,
          `- ${adopted.droppedBlankIds.join(', ')}`,
          `(kept ${Object.keys(adopted.responses).length})`,
        );
      }
      const upgraded: PersistedTaskState = {
        taskId,
        contentVersion: parsed.contentVersion,
        responses: adopted.responses,
        attempt: adopted.attempt,
        updatedAt: adopted.updatedAt,
        blankSignatures: taskBlankSignatures(task),
        contentDigest: taskContentDigest(task),
      };
      // Progressive migration: state written before signatures existed (or whose blanks have
      // since changed) is rewritten filtered and stamped, so the device copy becomes
      // self-describing without the student having to edit the task.
      if (!adopted.hadSignatures || adopted.droppedBlankIds.length > 0) {
        savePersistedTask(upgraded);
      }
      return upgraded;
    }

    // ── The content-version gate, for readers that have no task (legacy state, the TOC) ──
    // A version that only added tasks is compatible (ADR-0057), so this is not an equality
    // check: state saved before an additive change still applies.
    if (
      contentVersion !== undefined &&
      !isCompatibleContentVersion(parsed.contentVersion, contentVersion)
    ) {
      const answers = Object.values(parsed.responses ?? {}).filter((value) => value.trim()).length;
      log(
        '[LP Mobile] Textbook: discarding state for',
        taskId,
        `- ${answers} answer(s), attempt: ${parsed.attempt ? 'yes' : 'no'}`,
        `- saved under content version ${parsed.contentVersion}, book is ${contentVersion}`,
      );
      return null;
    }
    return parsed;
  } catch (err) {
    log('[LP Mobile] Textbook: failed to read saved state for', taskId, err);
    return null;
  }
}

export function savePersistedTask(state: PersistedTaskState): void {
  void AsyncStorage.setItem(TEXTBOOK_STORAGE_PREFIX + state.taskId, JSON.stringify(state)).catch(
    (err) => {
      // Losing resume is not worth interrupting the task.
      log('[LP Mobile] Textbook: failed to save state for', state.taskId, err);
    },
  );
}

interface TextbookTaskProviderProps {
  task: Task;
  book: BookMeta;
  /** State loaded by the caller before mount (AsyncStorage is async). */
  initialState?: PersistedTaskState | null;
  children: React.ReactNode;
}

/**
 * Provides one task's response store to its subtree.
 *
 * The context value is created once per task and never changes identity during
 * an attempt, and per-blank state is read through per-blank subscriptions
 * inside each blank rather than through this context. That is deliberate: a
 * context value that changed on every keystroke would re-render every
 * `TokenizedText` in the tree, and re-rendering a token tree on this platform is
 * a documented multi-second JS-thread block.
 */
export function TextbookTaskProvider({
  task,
  book,
  initialState,
  children,
}: TextbookTaskProviderProps) {
  // A student may type either script: a traditional form of the answer has to count.
  // OpenCC is lazy-loaded, so the expansion is asynchronous and starts from the
  // unexpanded task — an L2 with no script pair never triggers the load at all.
  const [prepared, setPrepared] = useState<Task>(task);

  useEffect(() => {
    let cancelled = false;
    if (book.l2 !== 'zh') {
      setPrepared(task);
      return;
    }
    // `expandAcceptedVariants` returns the task **synchronously** when nothing has to change —
    // a task with no blanks (E ➌, D ➍) returns before any conversion — and a promise only when
    // the converter is asynchronous. `Promise.resolve` normalises both: calling `.then` on the
    // bare return value is a runtime error, which is how a read-only task used to fail to load.
    void Promise.resolve(expandAcceptedVariants(task, toTraditional))
      .then((expanded) => {
        if (!cancelled) setPrepared(expanded);
      })
      .catch((err) => {
        log('[LP Mobile] Textbook: script-variant expansion failed', err);
      });
    return () => {
      cancelled = true;
    };
  }, [task, book.l2]);

  const value = useMemo<TextbookTaskContextValue>(() => {
    const store = new TaskResponseStore({
      task: prepared,
      contentVersion: book.contentVersion,
      load: () => initialState ?? null,
      save: savePersistedTask,
    });
    // The caller-supplied initial state is reused on rebuild, so responses the
    // student already typed survive the expansion landing.
    return { task: prepared, book, store, selection: new BlankSelectionStore() };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prepared, book.contentVersion]);

  return (
    <TextbookTaskContext.Provider value={value}>{children}</TextbookTaskContext.Provider>
  );
}
