'use client';

import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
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
 * interactive blanks. Returning null outside a task keeps the component's
 * existing behaviour untouched everywhere else.
 */
export function useTextbookTask(): TextbookTaskContextValue | null {
  return useContext(TextbookTaskContext);
}

export const TEXTBOOK_STORAGE_PREFIX = 'lp:textbook:';

/** A store that never notifies — used only to ask React whether hydration is done. */
const neverChanges = () => () => {};

/**
 * Whether the browser is past hydration.
 *
 * `false` for the server render *and* for the client's hydration render, `true`
 * immediately afterwards — and `true` on the very first render of a client-side
 * navigation, where there is no server HTML to disagree with, so resuming a task
 * shows the saved answers at once rather than flashing an empty task.
 *
 * `useSyncExternalStore` is what draws that line safely rather than by hand: React
 * renders hydration with the server snapshot and then re-renders with the client one,
 * instead of failing the hydration. This is the hook ADR-0044's save/restore has to go
 * through, because the state it restores exists on the device and not on the server.
 */
function usePastHydration(): boolean {
  return useSyncExternalStore(
    neverChanges,
    () => true,
    () => false,
  );
}

/**
 * Read a saved attempt from localStorage.
 *
 * ADR-0044 makes exercise state local-only, so this is the whole persistence
 * layer: no request, no account binding. localStorage is synchronous, which is
 * why the store can be built in one render.
 */
export function loadPersistedTask(
  taskId: string,
  contentVersion?: number,
  book?: BookMeta,
): PersistedTaskState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(TEXTBOOK_STORAGE_PREFIX + taskId);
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
          '[LP Web] Textbook: discarding legacy state for',
          taskId,
          `- ${answers} answer(s), attempt: ${parsed.attempt ? 'yes' : 'no'}`,
          `- saved under content version ${parsed.contentVersion}, book is ${contentVersion}`,
        );
        return null;
      }
      if (adopted.droppedBlankIds.length > 0) {
        log(
          '[LP Web] Textbook: dropped changed blank answers for',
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
        '[LP Web] Textbook: discarding state for',
        taskId,
        `- ${answers} answer(s), attempt: ${parsed.attempt ? 'yes' : 'no'}`,
        `- saved under content version ${parsed.contentVersion}, book is ${contentVersion}`,
      );
      return null;
    }
    return parsed;
  } catch (err) {
    log('[LP Web] Textbook: failed to read saved state for', taskId, err);
    return null;
  }
}

/**
 * Listeners told after this device's copy of a task is written.
 *
 * The TOC's progress lives in the `[bookId]` layout — a *sibling* of the task page — and it used
 * to recompute only when the route changed. Checking answers happens inside the task, so the tick
 * did not appear until the student navigated somewhere else, which reads as "my completion was
 * not recorded". A save is the moment the truth changes, so it is what the sidebar watches.
 */
const stateWriteListeners = new Set<(taskId: string) => void>();

export function subscribeToTaskStateWrites(listener: (taskId: string) => void): () => void {
  stateWriteListeners.add(listener);
  return () => {
    stateWriteListeners.delete(listener);
  };
}

export function savePersistedTask(state: PersistedTaskState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TEXTBOOK_STORAGE_PREFIX + state.taskId, JSON.stringify(state));
  } catch (err) {
    // Quota or private-mode failure: losing resume is not worth breaking the task.
    log('[LP Web] Textbook: failed to save state for', state.taskId, err);
    return;
  }
  for (const listener of stateWriteListeners) {
    try {
      listener(state.taskId);
    } catch (err) {
      log('[LP Web] Textbook: a task-state write listener failed', err);
    }
  }
}

interface TextbookTaskProviderProps {
  task: Task;
  book: BookMeta;
  children: React.ReactNode;
}

/**
 * Provides one task's response store to its subtree.
 *
 * The context value is created once per task and never changes identity during
 * an attempt, and per-blank state is read through `useSyncExternalStore`
 * subscriptions inside each blank rather than through this context. That is
 * deliberate: a context value that changed on every keystroke would re-render
 * every `TokenizedText` in the tree, which on mobile is a documented
 * multi-second JS-thread block.
 */
export function TextbookTaskProvider({ task, book, children }: TextbookTaskProviderProps) {
  const pastHydration = usePastHydration();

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
        log('[LP Web] Textbook: script-variant expansion failed', err);
      });
    return () => {
      cancelled = true;
    };
  }, [task, book.l2]);

  const value = useMemo<TextbookTaskContextValue>(() => {
    const store = new TaskResponseStore({
      task: prepared,
      contentVersion: book.contentVersion,
      // ADR-0044 keeps the attempt on the device, so it can only be read in the
      // browser — and reading it *during* render is what broke hydration: the server
      // has no localStorage and painted an unanswered task, while the client's
      // hydration render already had the saved answers, so React threw the tree away
      // with "Hydration failed because the server rendered text didn't match the
      // client" (A ➋'s ② came back as `?`, then appeared as `E`). Until hydration is
      // past, the store starts empty — which is exactly what the server rendered —
      // and adopts the saved attempt on the render that follows it.
      load: () => (pastHydration ? loadPersistedTask(prepared.id) : null),
      // Nothing is written before the attempt is adopted: the store holds no state of
      // its own yet, so persisting it would overwrite the saved attempt with an empty
      // one — the whole task's answers, not just the blank being typed.
      save: pastHydration ? savePersistedTask : undefined,
    });
    // Responses are persisted on every change, so rebuilding once when the expansion
    // lands re-reads them rather than losing them.
    return { task: prepared, book, store, selection: new BlankSelectionStore() };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prepared, book.contentVersion, pastHydration]);

  return <TextbookTaskContext.Provider value={value}>{children}</TextbookTaskContext.Provider>;
}
