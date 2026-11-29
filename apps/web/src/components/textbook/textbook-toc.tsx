'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { log } from '@/lib/logger';
import { ChevronDown } from 'lucide-react';
import {
  bookProgress,
  liveRecordingSlotsByTask,
  mergeRemoteTaskState,
  statesForProgress,
  remoteStateForTask,
  taskHref,
  type BookProgress,
  type LessonProgress,
  type TaskProgress,
  type TocTree,
} from '@langplayer/textbooks';
import { loadPersistedTask, savePersistedTask, subscribeToTaskStateWrites } from './task-provider';
import { TaskTypeIcon } from './task-type-icon';
import { useT } from '@/hooks/use-t';
import { fetchTaskState } from '@/lib/task-sync-client';
import { sessionToken as accessTokenOf } from '@/lib/session-token';

interface TextbookTocProps {
  tree: TocTree;
  l1: string;
  l2: string;
  /** Called after a task link is chosen (used to close a mobile drawer). */
  onNavigate?: () => void;
}

/**
 * Units → lessons → tasks navigation.
 *
 * Mirrors the docs sidebar (`apps/web/src/app/docs/doc-sidebar.tsx`): a group is
 * collapsed by default and expanded when it contains the active item. Units and
 * lessons are the two collapsible levels; tasks are the leaves.
 */
/**
 * The task the current URL points at, or undefined on a route that is not a task.
 *
 * Read from the URL rather than from route params because the TOC lives in the
 * `[bookId]` layout, which never receives the child route's params. Exported so the
 * sidebar can ask the same question — whether this route is a task view at all.
 */
export function useCurrentTaskId(tree: TocTree, l1: string, l2: string): string | undefined {
  const pathname = usePathname();
  return useMemo(
    () =>
      tree.units
        .flatMap((u) => u.lessons.flatMap((l) => l.tasks))
        .map((task) => task.id)
        .find((id) => pathname === taskHref(l1, l2, id)),
    [tree, l1, l2, pathname],
  );
}

/**
 * Per-task saved state for a whole book, rolled up through its own hierarchy
 * (ADR-0044). Recomputed when the route changes, which is when a student could next
 * see it — the layout that renders the TOC persists across task navigations, so
 * nothing else would tell it that a task was just finished.
 *
 * Shared by the sidebar and the book's landing list: both show progress, and two
 * copies of this effect would be two things to keep in step.
 */
export function useBookProgress(tree: TocTree): BookProgress | null {
  const pathname = usePathname();
  const { data: session, status } = useSession();
  const token = status === 'authenticated' ? accessTokenOf(session) : null;
  const [progress, setProgress] = useState<BookProgress | null>(null);

  const ids = useMemo(
    () => tree.units.flatMap((u) => u.lessons.flatMap((l) => l.tasks)).map((task) => task.id),
    [tree],
  );
  /** Live recording slots from the last `/tasks/state` sweep, kept across device-only repaints. */
  const liveRef = useRef<Map<string, Set<string>>>(new Map());
  const idsRef = useRef(new Set(ids));
  idsRef.current = new Set(ids);

  /** Read the device copy and paint. No network, no writes: safe to call on every task save. */
  const paintFromDevice = useCallback(() => {
    const states = new Map(
      ids.map((id) => [id, loadPersistedTask(id, tree.contentVersion)] as const),
    );
    const rolled = statesForProgress(tree, states);
    for (const [taskId, state] of states) {
      // A state whose content digest no longer matches the task keeps its answers but loses its
      // attempt (ADR-0057). Say so: otherwise a silently untickable task looks like lost work.
      if (state?.attempt && !rolled.get(taskId)?.attempt) {
        log('[LP Web] Textbook: attempt not counted, the task content changed', taskId);
      }
    }
    setProgress(bookProgress(tree, rolled, liveRef.current));
  }, [ids, tree]);

  // The task page writes the attempt on Check answers / Mark as complete. It is a sibling of this
  // layout, so nothing re-renders it: without this the tick only appeared after a navigation.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeToTaskStateWrites((taskId) => {
      if (!idsRef.current.has(taskId)) return;
      // Coalesce a burst of saves (a note writes on each pause) into one repaint.
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        paintFromDevice();
      }, 60);
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [paintFromDevice]);

  useEffect(() => {
    // Paint from the device first: a student with no network still sees progress.
    paintFromDevice();
    if (!token) return;
    const states = new Map(ids.map((id) => [id, loadPersistedTask(id, tree.contentVersion)] as const));

    let cancelled = false;
    void (async () => {
      // A task that requires a take is only complete once the file store holds it
      // (SPEC-111), so the live slots come from the server in `/tasks/state`
      // batches. A failed batch leaves those tasks gated rather than assumed done.
      const liveByTask = new Map<string, Set<string>>();
      for (let index = 0; index < ids.length; index += 20) {
        const batch = ids.slice(index, index + 20);
        const result = await fetchTaskState(batch, token);
        if (!result.ok) continue;
        for (const [taskId, slots] of liveRecordingSlotsByTask(result.state)) {
          liveByTask.set(taskId, slots);
        }
        // Which tasks the file store reports a take for — the completion gate for D ➐ — so a
        // missing tick can be traced to the files rather than guessed at (SPEC-111).
        log('[LP Web] Task sync: state batch', {
          tasks: result.state.files.length,
          withRecording: [...liveRecordingSlotsByTask(result.state).keys()],
        });
        // Completion is the attempt's, so the roll-up needs the server's attempt
        // too: a task finished on another device is otherwise unticked here.
        for (const taskId of batch) {
          const local = states.get(taskId) ?? null;
          const merged = mergeRemoteTaskState(
            taskId,
            tree.contentVersion,
            local,
            remoteStateForTask(taskId, result.state, tree.contentVersion),
          );
          if (!merged.changed) continue;
          states.set(taskId, merged.state);
          savePersistedTask(merged.state);
        }
      }
      if (cancelled) return;
      liveRef.current = liveByTask;
      setProgress(bookProgress(tree, statesForProgress(tree, states), liveByTask));
    })();

    return () => {
      cancelled = true;
    };
  }, [tree, pathname, token, ids, paintFromDevice]);

  return progress;
}

/** The same roll-up, indexed for lookup by lesson key and task id. */
export function useProgressIndex(progress: BookProgress | null) {
  return useMemo(() => {
    const lessons = new Map<string, LessonProgress>();
    const tasks = new Map<string, TaskProgress>();
    for (const unit of progress?.units ?? []) {
      for (const lesson of unit.lessons) {
        lessons.set(`${unit.unitId}/${lesson.lessonId}`, lesson);
        for (const task of lesson.tasks) tasks.set(task.taskId, task);
      }
    }
    return { lessons, tasks };
  }, [progress]);
}

export function TextbookToc({ tree, l1, l2, onNavigate }: TextbookTocProps) {
  const t = useT();
  const lessonProgress = useProgressIndex(useBookProgress(tree));
  const currentTaskId = useCurrentTaskId(tree, l1, l2);
  const activeLessonKey = currentTaskId
    ? tree.units
        .flatMap((u) => u.lessons.map((l) => ({ unitId: u.id, lessonId: l.id, tasks: l.tasks })))
        .find((l) => l.tasks.some((task) => task.id === currentTaskId))
    : undefined;

  const activeUnitId = activeLessonKey?.unitId;

  const [openUnits, setOpenUnits] = useState<Record<string, boolean>>(
    activeUnitId ? { [activeUnitId]: true } : {},
  );
  const [openLessons, setOpenLessons] = useState<Record<string, boolean>>(
    activeLessonKey ? { [`${activeLessonKey.unitId}/${activeLessonKey.lessonId}`]: true } : {},
  );

  const isUnitOpen = (unitId: string) => openUnits[unitId] ?? unitId === activeUnitId;
  const isLessonOpen = (unitId: string, lessonId: string) =>
    openLessons[`${unitId}/${lessonId}`] ??
    (unitId === activeLessonKey?.unitId && lessonId === activeLessonKey?.lessonId);

  return (
    <nav aria-label={tree.bookTitle} className="flex flex-col gap-1 text-sm">
      <p className="px-2 pb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {tree.bookTitle}
      </p>

      {tree.units.map((unit) => {
        const unitOpen = isUnitOpen(unit.id);
        return (
          <div key={unit.id}>
            <button
              type="button"
              onClick={() => setOpenUnits((s) => ({ ...s, [unit.id]: !unitOpen }))}
              aria-expanded={unitOpen}
              className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-foreground hover:bg-muted"
            >
              <ChevronDown
                size={14}
                className={`shrink-0 text-muted-foreground transition-transform ${unitOpen ? '' : '-rotate-90'}`}
              />
              <span className="font-medium">
                {unit.number}. {unit.title}
              </span>
            </button>

            {unitOpen && (
              <div className="ml-3 flex flex-col">
                {unit.lessons.map((lesson) => {
                  const lessonOpen = isLessonOpen(unit.id, lesson.id);
                  const lessonStat = lessonProgress.lessons.get(`${unit.id}/${lesson.id}`);
                  return (
                    <div key={lesson.id}>
                      <button
                        type="button"
                        onClick={() =>
                          setOpenLessons((s) => ({
                            ...s,
                            [`${unit.id}/${lesson.id}`]: !lessonOpen,
                          }))
                        }
                        aria-expanded={lessonOpen}
                        className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-foreground hover:bg-muted"
                      >
                        <ChevronDown
                          size={14}
                          className={`shrink-0 text-muted-foreground transition-transform ${lessonOpen ? '' : '-rotate-90'}`}
                        />
                        <span className="flex-1">
                          {lesson.letter}. {lesson.title}
                        </span>
                        {lessonStat && lessonStat.attempted > 0 && (
                          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                            {lessonStat.complete}/{lessonStat.total}
                          </span>
                        )}
                      </button>

                      {lessonOpen && (
                        <ul className="ml-4 flex flex-col">
                          {lesson.tasks.map((task) => {
                            const active = task.id === currentTaskId;
                            return (
                              <li key={task.id}>
                                <Link
                                  href={taskHref(l1, l2, task.id)}
                                  onClick={onNavigate}
                                  aria-current={active ? 'page' : undefined}
                                  className={`flex items-center gap-2 rounded px-2 py-1.5 transition-colors ${
                                    active
                                      ? 'bg-primary/10 font-medium text-primary'
                                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                                  }`}
                                >
                                  {/* The workbook's own numeral, preceded by a localized
                                      "Task" so the row reads as a task and not as a stray
                                      dingbat. The whole label is one message, because word
                                      order differs by language. */}
                                  <span>
                                    {t('label.task_number', { number: task.number })}
                                  </span>
                                  <TaskTypeIcon
                                    type={task.type}
                                    className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                                  />
                                  <TaskMark progress={lessonProgress.tasks.get(task.id)} />
                                </Link>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

/**
 * A task's state in the TOC: a tick once it is fully correct, a dot once attempted,
 * nothing otherwise. Attempted-but-not-complete is deliberately distinguishable —
 * "I tried this" is the thing a student wants to find again.
 *
 * Exported for the book's landing list, which shows the same marks.
 */
export function TaskMark({ progress }: { progress?: TaskProgress }) {
  if (!progress?.attempted) return null;
  return (
    <span
      className="ml-auto shrink-0 text-xs"
      title={progress.complete ? 'complete' : 'attempted'}
      aria-label={progress.complete ? 'complete' : 'attempted'}
    >
      {progress.complete ? (
        <span className="text-primary" aria-hidden>
          ✓
        </span>
      ) : (
        <span className="text-muted-foreground" aria-hidden>
          •
        </span>
      )}
    </span>
  );
}
