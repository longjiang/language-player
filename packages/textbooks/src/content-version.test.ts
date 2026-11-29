import { describe, expect, it } from 'vitest';
import { COMPATIBLE_CONTENT_VERSIONS, isCompatibleContentVersion } from './content-version';
import { TaskResponseStore } from './store';
import type { PersistedTaskState } from './store';
import { remoteStateForTask } from './task-sync';
import type { Task } from './types';

const task: Task = {
  id: 'tblt-hsk4.u06.C.t4',
  number: '➍',
  instructions: '填词',
  body: [{ kind: 'passage', text: '{{b1}}' }],
  blanks: { b1: { id: 'b1', kind: 'type', answer: '那' } },
  banks: [],
};

describe('isCompatibleContentVersion', () => {
  it('matches a version against itself', () => {
    expect(isCompatibleContentVersion(5, 5)).toBe(true);
  });

  it('treats an additive bump as compatible in both directions', () => {
    // 5 added lesson C's ➎–➐ and changed no existing task, so state saved under either
    // version still describes the same blanks.
    expect(isCompatibleContentVersion(4, 5)).toBe(true);
    expect(isCompatibleContentVersion(5, 4)).toBe(true);
  });

  it('rejects a version that is not in the group', () => {
    expect(isCompatibleContentVersion(3, 4)).toBe(false);
    expect(isCompatibleContentVersion(5, 6)).toBe(false);
    expect(isCompatibleContentVersion(0, 5)).toBe(false);
  });

  it('keeps every group symmetric', () => {
    for (const group of COMPATIBLE_CONTENT_VERSIONS) {
      for (const a of group) {
        for (const b of group) expect(isCompatibleContentVersion(a, b)).toBe(true);
      }
    }
  });
});

describe('the store loads state from a compatible version', () => {
  const saved = (contentVersion: number): PersistedTaskState => ({
    taskId: task.id,
    contentVersion,
    responses: { b1: '那' },
    attempt: {
      taskId: task.id,
      contentVersion,
      responses: { b1: '那' },
      result: {
        taskId: task.id,
        blanks: [{ blankId: 'b1', correct: true, answer: '那' }],
        correctCount: 1,
        scoreableCount: 1,
        complete: true,
      },
      submittedAt: 1_000,
    },
    updatedAt: { b1: 1_000 },
  });

  it('adopts answers and the attempt saved under 4 in a book now at 5', () => {
    // The failure this guards: adding tasks bumped the book to 5, and the equality check threw
    // away every saved answer and completion for every student (ADR-0057).
    const store = new TaskResponseStore({
      task,
      contentVersion: 5,
      load: () => saved(4),
    });
    expect(store.getValue('b1')).toBe('那');
    expect(store.getAttempt()?.result?.complete).toBe(true);
  });

  it('still discards state from a re-authored task’s version', () => {
    const store = new TaskResponseStore({
      task,
      contentVersion: 6,
      load: () => saved(5),
    });
    expect(store.getValue('b1')).toBe('');
    expect(store.getAttempt()).toBeNull();
  });
});

describe('server rows from a compatible version', () => {
  const state = {
    responses: [
      { taskId: task.id, blankId: 'b1', contentVersion: 4, value: '那', updatedAt: 1_000 },
      { taskId: 'tblt-hsk4.u06.C.t5', blankId: 'b1', contentVersion: 4, value: 'x', updatedAt: 1 },
    ],
    attempts: [
      {
        taskId: task.id,
        contentVersion: 4,
        responses: { b1: '那' },
        result: null,
        submittedAt: 1_000,
      },
    ],
    files: [],
  };

  it('are adopted by a book at 5, per task', () => {
    const remote = remoteStateForTask(task.id, state, 5);
    expect(remote.responses?.b1).toEqual({ value: '那', updatedAt: 1_000 });
    expect(remote.attempt?.submittedAt).toBe(1_000);
  });

  it('are ignored by a book whose version is not in the group', () => {
    const remote = remoteStateForTask(task.id, state, 6);
    expect(remote.responses).toEqual({});
    expect(remote.attempt).toBeNull();
  });
});
