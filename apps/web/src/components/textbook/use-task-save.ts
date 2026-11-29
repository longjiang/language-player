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
 * A task whose blanks are not scored — free writing, note cards, a recall draft — carries a
 * secondary **Save**. The answers are already written to the device store on every keystroke,
 * so saving again means **drain the task-sync queue** when signed in, so what has been typed is
 * on the server before the button says so. Signed out, the device copy is the whole feature and
 * there is nothing to flush.
 *
 * **Save does not resolve the task, and deliberately does not record an attempt.** It used to:
 * the attempt it wrote had no scored blanks, so it left the task merely *attempted* and never
 * ticked, which is the wrong meaning for a note-taking exercise. Resolution is
 * **Mark as complete** (`TaskResponseStore.recordChecked()`), which is the student's statement
 * that they are done — and that is what the TOC tick reads.
 *
 * A failed drain keeps the ops in the durable queue for the next trigger, so a "Saved" button
 * never means an answer was lost, only that the background retry owns the upload.
 */
export function useTaskSave(): () => Promise<void> {
  const ctx = useTextbookTask();
  const { data: session, status } = useSession();

  const token = status === 'authenticated' ? accessTokenOf(session) : null;
  const userId = sessionUserId(session);

  return useCallback(async () => {
    if (!ctx?.store) return;

    // Nothing to submit: the responses are persisted as they are typed, and completion is a
    // separate, explicit act (Mark as complete). This only pushes what is already saved.
    if (!userId || !token) return;
    const result = await flushTaskSyncOps(userId, (ops) => pushTaskOps(ops, token));
    if (result === 'failed' || result === 'auth') {
      // Not an error the student needs: the answer is in the durable outbox, and the next
      // flush (debounce, focus, reconnect, next open) retries it.
      log('[LP Web] Textbook: manual save left ops in the sync queue:', result);
    }
  }, [ctx, userId, token]);
}
