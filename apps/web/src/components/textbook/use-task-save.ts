'use client';

import { useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { sessionToken as accessTokenOf, sessionUserId } from '@/lib/session-token';
import { pushTaskOps } from '@/lib/task-sync-client';
import { flushTaskSyncOps } from '@/lib/task-sync-queue';
import { log } from '@/lib/logger';
import { useTextbookTask } from './task-provider';

/**
 * Save the open task's written answers now (SPEC-095 § Task controls and moving on).
 *
 * A task whose blanks are not scored — free writing, note cards, a recall draft — has no
 * verdict to show, so its control is **Save** rather than "Check answers". The answers are
 * already written to the device store on every keystroke; saving again means:
 *
 * 1. **Record the task's attempt.** That is what makes the task resolved for Next and for
 *    the TOC's attempted dot, exactly as the old Submit did. The attempt has nothing
 *    scored in it (`gradeTask` finds no scoreable blanks), which is correct.
 * 2. **Drain the task-sync queue** when signed in, so the saved answers and the attempt are
 *    on the server before the button says so. Signed out, the device copy is the whole
 *    feature and there is nothing to flush.
 *
 * The store persists synchronously inside `submit()`, and a failed drain keeps the ops in
 * the durable queue for the next trigger — so a "Saved" button never means an answer was
 * lost, only that the background retry owns the upload.
 */
export function useTaskSave(): () => Promise<void> {
  const ctx = useTextbookTask();
  const { data: session, status } = useSession();

  const token = status === 'authenticated' ? accessTokenOf(session) : null;
  const userId = sessionUserId(session);

  return useCallback(async () => {
    const store = ctx?.store;
    if (!store) return;

    // Writes the attempt and the snapshot to the device store.
    store.submit();

    if (!userId || !token) return;
    const result = await flushTaskSyncOps(userId, (ops) => pushTaskOps(ops, token));
    if (result === 'failed' || result === 'auth') {
      // Not an error the student needs: the answer is in the durable outbox, and the next
      // flush (debounce, focus, reconnect, next open) retries it.
      log('[LP Web] Textbook: manual save left ops in the sync queue:', result);
    }
  }, [ctx, userId, token]);
}
