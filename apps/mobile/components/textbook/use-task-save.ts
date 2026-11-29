import { useCallback } from 'react';
import { runSyncNow } from '@/lib/sync-engine';
import { useTextbookTask } from './task-provider';

/**
 * Save the open task's written answers now (SPEC-095 § Task controls and moving on).
 *
 * A task whose blanks are not scored — free writing, note cards, a recall draft — carries a
 * secondary **Save**. The answers are already written to the device store on every keystroke,
 * so saving again drains the sync outbox so what has been typed reaches the server before the
 * button says so.
 *
 * **Save does not resolve the task, and deliberately does not record an attempt.** It used to:
 * the attempt it wrote had no scored blanks, so it left the task merely *attempted* and never
 * ticked, which is the wrong meaning for a note-taking exercise. Resolution is
 * **Mark as complete** (`TaskResponseStore.recordChecked()`), the student's statement that they
 * are done — and that is what the TOC tick reads.
 *
 * `runSyncNow` is the sync engine's own trigger: it does nothing when signed out, offline,
 * or already running, and a failed cycle leaves the rows in the durable outbox for the next
 * trigger — so "Saved" never means an answer was lost, only that the upload is still queued.
 */
export function useTaskSave(): () => Promise<void> {
  const ctx = useTextbookTask();

  return useCallback(async () => {
    if (!ctx?.store) return;

    // Nothing to submit: the responses are persisted as they are typed, and completion is a
    // separate, explicit act (Mark as complete). This only pushes what is already saved.
    await runSyncNow();
  }, [ctx]);
}
