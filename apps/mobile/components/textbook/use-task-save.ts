import { useCallback } from 'react';
import { runSyncNow } from '@/lib/sync-engine';
import { useTextbookTask } from './task-provider';

/**
 * Save the open task's written answers now (SPEC-095 § Task controls and moving on).
 *
 * A task whose blanks are not scored — free writing, note cards, a recall draft — has no
 * verdict to show, so its control is **Save** rather than "Check answers". The answers are
 * already written to the device store on every keystroke; saving again means recording the
 * task's attempt (what makes Next and the TOC's attempted dot work, exactly as the old
 * Submit did) and draining the sync outbox so the answers and the attempt reach the server
 * before the button says so.
 *
 * `runSyncNow` is the sync engine's own trigger: it does nothing when signed out, offline,
 * or already running, and a failed cycle leaves the rows in the durable outbox for the next
 * trigger — so "Saved" never means an answer was lost, only that the upload is still queued.
 */
export function useTaskSave(): () => Promise<void> {
  const ctx = useTextbookTask();

  return useCallback(async () => {
    const store = ctx?.store;
    if (!store) return;

    // Writes the attempt and the snapshot to the device store.
    store.submit();
    await runSyncNow();
  }, [ctx]);
}
