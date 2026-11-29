// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, act } from '@testing-library/react';
import {
  buildTocTree,
  expandAcceptedVariants,
  findTask,
  loadBook,
  TaskResponseStore,
  type BookMeta,
  type TocTree,
} from '@langplayer/textbooks';
import { savePersistedTask, subscribeToTaskStateWrites } from './task-provider';
import { useBookProgress } from './textbook-toc';

vi.mock('next/navigation', () => ({ usePathname: () => '/en/zh/tasks/tblt-hsk4/u06/E/t1' }));
// Signed out: the hook then paints from the device copy only, which is what this test is about.
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: null, status: 'unauthenticated' }) }));
vi.mock('@/lib/session-token', () => ({ sessionToken: () => null }));

beforeEach(() => window.localStorage.clear());

/** Renders the roll-up and prints its `complete` count, so a repaint is observable. */
function Progress({ tree }: { tree: TocTree }) {
  const progress = useBookProgress(tree);
  return <span data-testid="complete">{progress ? progress.complete : -1}</span>;
}

const completed = async (): Promise<string> => document.querySelector('[data-testid="complete"]')!.textContent ?? '';

/**
 * The TOC's progress lives in the `[bookId]` layout — a sibling of the task page. It used to
 * recompute only on a route change, so checking a task's answers left the sidebar stale until the
 * student navigated away; that reads as "my completion was not recorded", which is exactly how
 * E ➊/➋ were reported.
 */
describe('the TOC progress', () => {
  it('repaints when a task of this book is written', async () => {
    const book = (await loadBook('tblt-hsk4')) as BookMeta;
    const tree = buildTocTree(book);
    const task = findTask(book, 'tblt-hsk4.u06.E.t1')!;

    render(<Progress tree={tree} />);
    await act(async () => {});
    expect(await completed()).toBe('0');

    // What Check answers writes: one attempt, complete.
    savePersistedTask({
      taskId: task.id,
      contentVersion: book.contentVersion,
      responses: { b1: '我需要在北京转机。' },
      attempt: {
        taskId: task.id,
        contentVersion: book.contentVersion,
        responses: { b1: '我需要在北京转机。' },
        result: {
          taskId: task.id,
          blanks: [{ blankId: 'b1', correct: true, answer: '我需要在北京转机。' }],
          correctCount: 1,
          scoreableCount: 1,
          complete: true,
        },
        submittedAt: 1_000,
      },
      updatedAt: { b1: 1_000 },
    });

    // The hook coalesces a burst of saves, so give it its window.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
    });

    expect(await completed()).toBe('1');
  });

  it('counts a completion written by a store whose task was expanded for zh', async () => {
    // The tree digest comes from the *authored* book (server-side); the store's snapshot comes
    // from the task after `expandAcceptedVariants` rewrote `accept` for zh. Those must agree, or
    // every Chinese task's attempt is reported as "content changed" and the tick never appears.
    const book = (await loadBook('tblt-hsk4')) as BookMeta;
    const tree = buildTocTree(book);
    const authored = findTask(book, 'tblt-hsk4.u06.E.t1')!;
    const expanded = expandAcceptedVariants(authored, (answer) => `${answer}（繁）`);
    const store = new TaskResponseStore({ task: expanded, contentVersion: book.contentVersion });

    render(<Progress tree={tree} />);
    await act(async () => {});
    expect(await completed()).toBe('0');

    store.setValue('b1', '我需要在北京转机。');
    store.setValue('b2', '博物馆门票多少钱？');
    store.setValue('b3', '十字路口站着一个交警。');
    store.setValue('b4', '路上有加油站吗？');
    store.submit();
    savePersistedTask(store.snapshot());

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
    });

    expect(await completed()).toBe('1');
  });

  it('ignores a write that belongs to another book', async () => {
    const seen: string[] = [];
    const unsubscribe = subscribeToTaskStateWrites((taskId) => seen.push(taskId));
    savePersistedTask({ taskId: 'other-book.u01.A.t1', contentVersion: 1, responses: {}, attempt: null });
    unsubscribe();
    expect(seen).toEqual(['other-book.u01.A.t1']);
  });
});
