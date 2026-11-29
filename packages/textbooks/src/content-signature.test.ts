import { describe, expect, it } from 'vitest';
import {
  adoptedTaskState,
  blankSignature,
  sameBlankSignatures,
  signatureMatches,
  stampedTaskState,
  taskBlankSignatures,
  taskContentDigest,
} from './content-signature';
import { expandAcceptedVariants } from './grading';
import { statesForProgress } from './progress';
import { mergeRemoteTaskState } from './task-sync';
import { TaskResponseStore } from './store';
import { buildTocTree } from './loaders';
import type { BookMeta, Task } from './types';
import type { PersistedTaskState } from './store';

const task: Task = {
  id: 'tblt-hsk4.u06.B.t2',
  number: '➋',
  instructions: '填词',
  body: [{ kind: 'passage', text: '{{b1}}{{b2}}' }],
  blanks: {
    b1: { id: 'b1', kind: 'given', answer: '快' },
    b2: { id: 'b2', kind: 'choose', answer: '新', bank: 'w1' },
  },
  banks: [{ id: 'w1', items: ['新', '快'] }],
};

const attempt = {
  taskId: task.id,
  contentVersion: 5,
  responses: { b1: '快', b2: '新' },
  result: {
    taskId: task.id,
    blanks: [],
    correctCount: 1,
    scoreableCount: 1,
    complete: true,
  },
  submittedAt: 1_000,
};

const saved = (over: Partial<PersistedTaskState> = {}): PersistedTaskState => ({
  taskId: task.id,
  contentVersion: 5,
  responses: { b1: '快', b2: '新' },
  attempt,
  updatedAt: { b1: 10, b2: 20 },
  blankSignatures: taskBlankSignatures(task),
  contentDigest: taskContentDigest(task),
  ...over,
});

describe('blankSignature', () => {
  it('changes when the answer, kind or set-ness changes', () => {
    const base = blankSignature(task.blanks!.b2!);
    expect(blankSignature({ ...task.blanks!.b2!, answer: '快' })).not.toBe(base);
    expect(blankSignature({ ...task.blanks!.b2!, kind: 'type' })).not.toBe(base);
    expect(blankSignature({ ...task.blanks!.b2!, multiple: true })).not.toBe(base);
  });

  it('ignores accept[] entirely, so the app’s script-variant expansion cannot move it', () => {
    // Both apps rewrite `accept` for zh at load time (`expandAcceptedVariants` adds the
    // traditional form) while the TOC digest is computed server-side from the authored task.
    // With `accept` in the signature those disagreed for every Chinese task, and every saved
    // attempt was reported as "content changed" (2026-11-29).
    const a = blankSignature({ ...task.blanks!.b2!, accept: ['甲', '乙'] });
    const b = blankSignature({ ...task.blanks!.b2!, accept: ['乙', '甲'] });
    const none = blankSignature({ ...task.blanks!.b2!, accept: undefined });
    expect(a).toBe(b);
    expect(a).toBe(none);
  });

  it('the task digest does not change when the task is expanded for zh', () => {
    const expanded = expandAcceptedVariants(task, (answer) => `${answer}（繁）`);
    expect(taskContentDigest(expanded)).toBe(taskContentDigest(task));
  });

  it('understands a v1 signature, which carried accept[] as a fourth field', () => {
    const blank = task.blanks!.b2!;
    const v1 = ['choose', 'single', blank.answer, '旧式'].join('\u0001');
    expect(signatureMatches(v1, blank)).toBe(true);
    // …and still notices a v1 signature whose answer moved.
    expect(signatureMatches(['choose', 'single', '别的', ''].join('\u0001'), blank)).toBe(false);
  });
});

describe('adoptedTaskState', () => {
  it('keeps everything when the task is unchanged', () => {
    const adopted = adoptedTaskState(task, saved());
    expect(adopted.responses).toEqual({ b1: '快', b2: '新' });
    expect(adopted.attempt?.submittedAt).toBe(1_000);
    expect(adopted.droppedBlankIds).toEqual([]);
    expect(adopted.hadSignatures).toBe(true);
  });

  it('drops only the blank whose answer changed, and the attempt with it', () => {
    // b2's correct answer moved. Its saved answer is no longer an answer to this question; the
    // rest of the student's work is untouched (ADR-0057).
    const changed: Task = {
      ...task,
      blanks: { ...task.blanks!, b2: { ...task.blanks!.b2!, answer: '免费Wi-Fi' } },
    };
    const adopted = adoptedTaskState(changed, saved());
    expect(adopted.responses).toEqual({ b1: '快' });
    expect(adopted.droppedBlankIds).toEqual(['b2']);
    expect(adopted.attempt).toBeNull();
  });

  it('keeps every existing answer when a blank was added, but not the old attempt', () => {
    const grown: Task = {
      ...task,
      body: [{ kind: 'passage', text: '{{b1}}{{b2}}{{b3}}' }],
      blanks: { ...task.blanks!, b3: { id: 'b3', kind: 'type', answer: '舒适' } },
    };
    const adopted = adoptedTaskState(grown, saved());
    expect(adopted.responses).toEqual({ b1: '快', b2: '新' });
    // The task gained a question, so the saved verdict does not describe it any more.
    expect(adopted.attempt).toBeNull();
  });

  it('drops an answer whose blank no longer exists', () => {
    const shrunk: Task = {
      ...task,
      body: [{ kind: 'passage', text: '{{b1}}' }],
      blanks: { b1: task.blanks!.b1! },
    };
    const adopted = adoptedTaskState(shrunk, saved());
    expect(adopted.responses).toEqual({ b1: '快' });
    expect(adopted.droppedBlankIds).toEqual(['b2']);
  });

  it('keeps legacy state wholesale, flagged as having no signatures', () => {
    const legacy = saved({ blankSignatures: undefined, contentDigest: undefined });
    const adopted = adoptedTaskState(task, legacy);
    expect(adopted.responses).toEqual({ b1: '快', b2: '新' });
    expect(adopted.attempt).not.toBeNull();
    expect(adopted.hadSignatures).toBe(false);
  });
});

describe('stampedTaskState', () => {
  it('stamps a legacy state with signatures and a digest, filtered to the current blanks', () => {
    const legacy = saved({
      blankSignatures: undefined,
      contentDigest: undefined,
      responses: { b1: '快', b2: '新', b9: '旧' },
    });
    const stamped = stampedTaskState(task, legacy);
    expect(stamped.blankSignatures).toEqual(taskBlankSignatures(task));
    expect(stamped.contentDigest).toBe(taskContentDigest(task));
    expect(stamped.responses).toEqual({ b1: '快', b2: '新' });
  });
});

describe('taskContentDigest', () => {
  it('is stable for the same content and changes when a blank moves', () => {
    expect(taskContentDigest(task)).toBe(taskContentDigest({ ...task }));
    expect(taskContentDigest(task)).not.toBe(
      taskContentDigest({ ...task, blanks: { ...task.blanks!, b2: { ...task.blanks!.b2!, answer: '快' } } }),
    );
  });

  it('is what sameBlankSignatures would say, in a form a TOC can carry', () => {
    expect(sameBlankSignatures(saved().blankSignatures, taskBlankSignatures(task))).toBe(true);
  });
});

describe('statesForProgress', () => {
  const book: BookMeta = {
    id: 'tblt-hsk4',
    title: 'Tasks',
    l2: 'zh',
    contentVersion: 5,
    units: [{ id: 'u06', number: 6, title: '交通', lessons: [{ id: 'B', letter: 'B', title: 'B', tasks: [task] }] }],
  };
  const tree = buildTocTree(book);

  it('drops an attempt whose digest no longer matches, without touching the answers', () => {
    // A *comparable* stale digest: an old-format one is deliberately not read as a change.
    const states = new Map([[task.id, saved({ contentDigest: 'v2:deadbeefdeadbeef' })]]);
    const forProgress = statesForProgress(tree, states);
    expect(forProgress.get(task.id)?.attempt).toBeNull();
    // The persisted copy the caller holds is not the one that was filtered.
    expect(states.get(task.id)?.attempt).not.toBeNull();
  });

  it('keeps an attempt whose digest matches, and passes legacy state through', () => {
    expect(statesForProgress(tree, new Map([[task.id, saved()]])).get(task.id)?.attempt).not.toBeNull();
    const legacy = saved({ contentDigest: undefined });
    expect(statesForProgress(tree, new Map([[task.id, legacy]])).get(task.id)?.attempt).not.toBeNull();
  });
});

describe('the store across a structural content change', () => {
  it('keeps the answers of unchanged blanks when the book version moves incompatibly', () => {
    // This is the case the book-wide gate used to make catastrophic: one blank re-answered (a
    // structural bump, NOT declared compatible) now costs that blank and the attempt, not the
    // student's other work.
    const savedWithSignatures = saved({ contentVersion: 3 });
    const changed: Task = {
      ...task,
      blanks: { ...task.blanks!, b2: { ...task.blanks!.b2!, answer: '免费Wi-Fi' } },
    };
    const store = new TaskResponseStore({
      task: changed,
      contentVersion: 5,
      load: () => savedWithSignatures,
    });

    expect(store.getValue('b1')).toBe('快');
    // b2 is the changed question: its saved answer is gone, and the verdict with it.
    expect(store.getValue('b2')).toBe('');
    expect(store.getAttempt()).toBeNull();
  });

  it('stamps the signatures on the next save, so the task becomes self-describing', () => {
    const store = new TaskResponseStore({
      task,
      contentVersion: 5,
      load: () => saved({ blankSignatures: undefined, contentDigest: undefined }),
    });
    expect(store.snapshot().blankSignatures).toEqual(taskBlankSignatures(task));
    expect(store.snapshot().contentDigest).toBe(taskContentDigest(task));
  });
});

describe('merging the server copy', () => {
  it('keeps the state self-describing', async () => {
    // The TOC writes a merged state back to the device. If that write dropped the signatures,
    // the next read would fall back to the coarse version gate — the failure this change exists
    // to remove (ADR-0057).
    const local = saved();
    const merged = mergeRemoteTaskState(
      task.id,
      5,
      local,
      { responses: { b2: { value: '新', updatedAt: 99 } }, attempt: null },
    );
    expect(merged.state.blankSignatures).toEqual(local.blankSignatures);
    expect(merged.state.contentDigest).toBe(local.contentDigest);
  });
});
