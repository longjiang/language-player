'use client';
import { useStudySurface } from '@/lib/study-time';

import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { loadBook, type BookMeta, type Task } from '@langplayer/textbooks';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { log } from '@/lib/logger';
import { TextbookTaskProvider } from './task-provider';
import { TaskSyncBridge } from './task-sync-bridge';
import { TaskShell, TaskStimulus } from './task-shell';

/**
 * Renders one task: provider (response store + persistence) → shell (frame,
 * instructions, controls) → stimuli (the task's own body).
 *
 * **It is given the route's ids, not the book.** The page used to render
 * `<TaskView book={book} task={task} />`, which serialised the whole book — every task's body,
 * every blank's answer, every transcript — into the client payload of *every* task page
 * (measured: 277 KB per page, containing other lessons' text). That defeated the per-unit lazy
 * loader the content is split for, and on the dev server it made Next's RSC revival throw
 * `Maximum call stack size exceeded`, so the page fell back to client rendering — dev-only noise
 * that hid a real problem in the same console.
 *
 * Loading the book here instead is what `apps/mobile/components/textbook/TaskView.tsx` already
 * does; the payload for a task page is now the route plus the app shell. The cost is a brief
 * loading state on a cold navigation, which the mobile app has always had.
 *
 * A stripped "navigation book" was the tempting alternative and it does not work: a carried slot
 * resolves its source task's picture set from `ctx.book` (`CarriedSlot` → `findTask` →
 * `pictureSetsIn`), so the full content is genuinely needed on the client.
 */
export function TaskView({
  bookId,
  unitId,
  lessonId,
  taskId,
}: {
  bookId: string;
  unitId: string;
  lessonId: string;
  taskId: string;
}) {
  const { l2 } = useLanguage();
  const t = useT();
  const [resolved, setResolved] = useState<{ book: BookMeta; task: Task } | null>(null);
  const [failed, setFailed] = useState(false);
  useStudySurface('lesson',l2.code,!!resolved&&!failed);

  const fullTaskId = `${bookId}.${unitId}.${lessonId}.${taskId}`;

  useEffect(() => {
    let cancelled = false;
    setResolved(null);
    setFailed(false);
    void loadBook(bookId)
      .then((book) => {
        if (cancelled) return;
        // A book is only served under the L2 it teaches (SPEC-095 § Initial L2 scope). The page
        // checks this on the server; this is the same guard for a client-side navigation.
        if (!book || book.l2 !== l2.code) {
          setFailed(true);
          return;
        }
        const task = book.units
          .find((unit) => unit.id === unitId)
          ?.lessons.find((lesson) => lesson.id === lessonId)
          ?.tasks.find((candidate) => candidate.id === fullTaskId);
        if (!task) {
          log('[LP Web] Textbook: task not found after load', { bookId, fullTaskId });
          setFailed(true);
          return;
        }
        setResolved({ book, task });
      })
      .catch((err) => {
        log('[LP Web] Textbook: failed to load the book', bookId, err);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [bookId, unitId, lessonId, fullTaskId, l2.code]);

  if (failed) {
    return <p className="py-10 text-center text-sm text-muted-foreground">{t('msg.no_results')}</p>;
  }

  if (!resolved) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-10">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-hidden />
        <p className="text-sm text-muted-foreground">{t('msg.loading')}</p>
      </div>
    );
  }

  return (
    <TextbookTaskProvider task={resolved.task} book={resolved.book}>
      {/* Server sync lives inside the provider so it can adopt into its store. */}
      <TaskSyncBridge />
      <TaskShell>
        <TaskStimulus />
      </TaskShell>
    </TextbookTaskProvider>
  );
}
