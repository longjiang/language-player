import { describe, expect, it, vi } from 'vitest';
import { TaskResponseStore } from './store';
import type { PersistedTaskState } from './store';
import type { Task } from './types';

const task: Task = {
  id: 'tblt-hsk4.u06.B.t2',
  number: '➋',
  instructions: '填词',
  body: [{ kind: 'passage', text: '{{b1}}{{b2}}{{b3}}' }],
  blanks: {
    b1: { id: 'b1', kind: 'given', answer: '快' },
    b2: { id: 'b2', kind: 'choose', answer: '新', bank: 'w1' },
    b3: { id: 'b3', kind: 'choose', answer: '免费Wi-Fi', bank: 'w1' },
  },
  banks: [{ id: 'w1', items: ['新', '免费Wi-Fi'] }],
};

const make = (over: Partial<ConstructorParameters<typeof TaskResponseStore>[0]> = {}) =>
  new TaskResponseStore({ task, contentVersion: 1, ...over });

describe('TaskResponseStore', () => {
  it('pre-fills given blanks and leaves the rest empty', () => {
    const store = make();
    expect(store.getValue('b1')).toBe('快');
    expect(store.getValue('b2')).toBe('');
  });

  it("seeds a free blank's prefill, and a saved response wins over it", () => {
    const notes: Task = {
      ...task,
      blanks: {
        b1: { id: 'b1', kind: 'free', answer: '', prefill: '• 分三条线\n• 用地图APP查路线' },
      },
    };
    const seeded = new TaskResponseStore({ task: notes, contentVersion: 1 });
    expect(seeded.getValue('b1')).toBe('• 分三条线\n• 用地图APP查路线');

    // Editing replaces it like any other free response.
    seeded.setValue('b1', '我自己的笔记');
    expect(seeded.getValue('b1')).toBe('我自己的笔记');

    // A saved answer — including a deliberately emptied one — is not re-seeded.
    const persisted: PersistedTaskState = {
      taskId: notes.id,
      contentVersion: 1,
      responses: { b1: '' },
      attempt: null,
    };
    const restored = new TaskResponseStore({ task: notes, contentVersion: 1, load: () => persisted });
    expect(restored.getValue('b1')).toBe('');
  });

  it('refuses to edit a given blank', () => {
    const store = make();
    store.setValue('b1', '别的');
    expect(store.getValue('b1')).toBe('快');
  });

  it('notifies subscribers on change and only once for a no-op', () => {
    const store = make();
    const listener = vi.fn();
    store.subscribe(listener);
    store.setValue('b2', '新');
    expect(listener).toHaveBeenCalledTimes(1);
    store.setValue('b2', '新');
    expect(listener).toHaveBeenCalledTimes(1); // unchanged value
  });

  it('stops notifying after unsubscribe', () => {
    const store = make();
    const listener = vi.fn();
    const off = store.subscribe(listener);
    off();
    store.setValue('b2', '新');
    expect(listener).not.toHaveBeenCalled();
  });

  it('grades on submit and excludes given blanks from the score', () => {
    const store = make();
    store.setValue('b2', '新');
    store.setValue('b3', '免费Wi-Fi');
    const result = store.submit();
    expect(result.scoreableCount).toBe(2);
    expect(result.correctCount).toBe(2);
    expect(result.complete).toBe(true);
    expect(store.isSubmitted()).toBe(true);
    expect(store.getResult()).toBe(result);
  });

  it('clears the verdict when an answer changes after submit', () => {
    const store = make();
    store.setValue('b2', '新');
    store.setValue('b3', '免费Wi-Fi');
    store.submit();
    store.setValue('b3', '充电口');
    expect(store.isSubmitted()).toBe(false);
    expect(store.getResult()).toBeNull();
  });

  it('counts answered blanks for progress', () => {
    const store = make();
    expect(store.getAnsweredCount()).toBe(0);
    expect(store.getScoreableCount()).toBe(2);
    store.setValue('b2', '新');
    expect(store.getAnsweredCount()).toBe(1);
  });

  it('keeps ONE attempt and replaces it on every submit', () => {
    const store = make();
    store.setValue('b2', '新');
    store.setValue('b3', '免费Wi-Fi');
    const first = store.submit();
    const firstAt = store.getAttempt()!.submittedAt;
    store.setValue('b3', '充电口');
    const second = store.submit();
    const secondAt = store.getAttempt()!.submittedAt;

    // The second submit replaces the first: there is no second row to inspect.
    const attempt = store.getAttempt();
    expect(attempt).not.toBeNull();
    expect(attempt!.responses.b3).toBe('充电口');
    expect(attempt!.result).toBe(second);
    expect(secondAt).toBeGreaterThanOrEqual(firstAt);
    // The earlier result object survives only through the caller's reference.
    expect(first.complete).toBe(true);
    expect(second.complete).toBe(false);
  });

  it('restores persisted responses', () => {
    const persisted: PersistedTaskState = {
      taskId: task.id,
      contentVersion: 1,
      responses: { b2: '新', b3: '免费Wi-Fi' },
      attempt: null,
    };
    const store = make({ load: () => persisted });
    expect(store.getValue('b2')).toBe('新');
    expect(store.getValue('b3')).toBe('免费Wi-Fi');
    expect(store.getValue('b1')).toBe('快'); // still pre-filled
  });

  it('discards responses saved against an incompatible content version', () => {
    // 0 is not in the 4/5 compatibility group: this is the re-authored-task case, not the
    // additive one (ADR-0057 still discards state whose blanks may have moved).
    const stale: PersistedTaskState = {
      taskId: task.id,
      contentVersion: 0,
      responses: { b2: '旧答案' },
      attempt: null,
    };
    const store = make({ load: () => stale });
    expect(store.getValue('b2')).toBe('');
  });

  it('persists after every change and on submit', () => {
    const save = vi.fn();
    const store = make({ save });
    store.setValue('b2', '新');
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![0].responses.b2).toBe('新');
    store.submit();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]![0].attempt).not.toBeNull();
  });

  it('stamps each blank edit and persists the timestamps', () => {
    const store = make();
    store.setValue('b2', '新');
    const at = store.getUpdatedAt('b2');
    expect(at).toBeGreaterThan(0);
    expect(store.snapshot().updatedAt?.b2).toBe(at);
    // A blank never edited has no timestamp.
    expect(store.getUpdatedAt('b3')).toBe(0);
  });

  it('adopts a newer remote answer per blank, ignoring an older one', () => {
    const store = make();
    store.setValue('b2', '本地');
    const localAt = store.getUpdatedAt('b2');
    store.adoptRemote({
      responses: {
        b2: { value: '旧远端', updatedAt: localAt - 1 },
        b3: { value: '远端新', updatedAt: localAt + 1000 },
      },
    });
    expect(store.getValue('b2')).toBe('本地');
    expect(store.getValue('b3')).toBe('远端新');
    expect(store.getUpdatedAt('b3')).toBe(localAt + 1000);
  });

  it('adopts a newer remote attempt, and not an older or tied one', () => {
    const store = make();
    store.adoptRemote({
      attempt: {
        taskId: task.id,
        contentVersion: 1,
        responses: {},
        result: { taskId: task.id, blanks: [], complete: true, correctCount: 1, scoreableCount: 1 },
        submittedAt: 500,
      },
    });
    expect(store.getAttempt()?.submittedAt).toBe(500);
    store.adoptRemote({
      attempt: {
        taskId: task.id,
        contentVersion: 1,
        responses: {},
        result: { taskId: task.id, blanks: [], complete: false, correctCount: 0, scoreableCount: 1 },
        submittedAt: 500,
      },
    });
    expect(store.getAttempt()?.result?.complete).toBe(true);
    store.adoptRemote({
      attempt: {
        taskId: task.id,
        contentVersion: 1,
        responses: {},
        result: { taskId: task.id, blanks: [], complete: false, correctCount: 0, scoreableCount: 1 },
        submittedAt: 900,
      },
    });
    expect(store.getAttempt()?.submittedAt).toBe(900);
  });

  it('does not persist when a remote snapshot has nothing newer', () => {
    const save = vi.fn();
    const store = make({ save });
    store.setValue('b2', '本地');
    save.mockClear();
    store.adoptRemote({ responses: { b2: { value: '旧', updatedAt: 1 } } });
    expect(save).not.toHaveBeenCalled();
  });

  it('snapshots defensively (mutating the copy cannot corrupt state)', () => {
    const store = make();
    const snap = store.snapshot();
    snap.responses.b2 = '篡改';
    expect(store.getValue('b2')).toBe('');
  });
});

/**
 * B ➎'s 插图一: a `given` blank that names a picture set, so it prints as an
 * illustration slot. The worked example is the picture the box starts with, and the
 * student answers at the box like any other slot — while the blank is still excluded
 * from scoring exactly as a letter-printing `given` blank is.
 */
describe('TaskResponseStore — a given illustration slot', () => {
  const slotTask: Task = {
    id: 'tblt-hsk4.u06.B.t5',
    number: '➎',
    instructions: '读文章，把插图放回文章里。',
    body: [
      { kind: 'passage', text: '正文一（ ）{{b1}}' },
      {
        kind: 'pictureSet',
        id: 'illustrations',
        items: [
          { letter: 'A', label: '插图一', image: 'tblt-hsk4/u06/b5-illustration-a.jpg' },
          { letter: 'C', label: '插图三', image: 'tblt-hsk4/u06/b5-illustration-c.jpg' },
        ],
      },
    ],
    blanks: {
      b1: { id: 'b1', kind: 'given', answer: 'A', optionSet: 'illustrations' },
    },
  };
  const slotStore = (over: Partial<ConstructorParameters<typeof TaskResponseStore>[0]> = {}) =>
    new TaskResponseStore({ task: slotTask, contentVersion: 1, ...over });

  it('starts on its worked-example picture', () => {
    expect(slotStore().getValue('b1')).toBe('A');
  });

  it('accepts a re-pick at the box, because that is where a slot is answered', () => {
    const store = slotStore();
    store.setValue('b1', 'C');
    expect(store.getValue('b1')).toBe('C');
  });

  it('restores a re-pick, and lets the student clear the box', () => {
    const persisted: PersistedTaskState = {
      taskId: slotTask.id,
      contentVersion: 1,
      responses: { b1: 'C' },
      attempt: null,
    };
    expect(slotStore({ load: () => persisted }).getValue('b1')).toBe('C');

    const cleared: PersistedTaskState = { ...persisted, responses: { b1: '' } };
    expect(slotStore({ load: () => cleared }).getValue('b1')).toBe('');
  });

  it('is still never scored — a re-pick cannot earn or lose a mark', () => {
    const store = slotStore();
    store.setValue('b1', 'C');
    const result = store.submit();
    expect(result.scoreableCount).toBe(0);
    expect(result.correctCount).toBe(0);
  });
});

/**
 * B ➏'s carried slots show B ➎'s pictures. The value belongs to ➎'s saved state, so
 * this store must never hold, accept or grade one: a copy here would go stale the moment
 * the student re-picked a picture in ➎.
 */
describe('TaskResponseStore — a carried slot', () => {
  const carriedTask: Task = {
    id: 'tblt-hsk4.u06.B.t6',
    number: '➏',
    instructions: '填词',
    body: [{ kind: 'passage', text: '正文{{b1}}{{b2}}' }],
    blanks: {
      b1: { id: 'b1', kind: 'choose', answer: 'B', bank: 'w1' },
      b2: {
        id: 'b2',
        kind: 'carried',
        answer: '',
        carriedFrom: { taskId: 'tblt-hsk4.u06.B.t5', blankId: 'b1' },
      },
    },
    banks: [{ id: 'w1', items: ['B'] }],
  };
  const carriedStore = (over: Partial<ConstructorParameters<typeof TaskResponseStore>[0]> = {}) =>
    new TaskResponseStore({ task: carriedTask, contentVersion: 1, ...over });

  it('never holds a value of its own', () => {
    expect(carriedStore().getValue('b2')).toBe('');
  });

  it('refuses to be edited here — it is answered in the task it came from', () => {
    const store = carriedStore();
    store.setValue('b2', 'A');
    expect(store.getValue('b2')).toBe('');
  });

  it('ignores a persisted value; the pick is read from the earlier task at render', () => {
    const persisted: PersistedTaskState = {
      taskId: carriedTask.id,
      contentVersion: 1,
      responses: { b1: 'B', b2: 'A' },
      attempt: null,
    };
    expect(carriedStore({ load: () => persisted }).getValue('b2')).toBe('');
  });

  it('is never scored, so it cannot change what "complete" means', () => {
    const store = carriedStore();
    store.setValue('b1', 'B');
    const result = store.submit();
    expect(result.scoreableCount).toBe(1);
    expect(result.correctCount).toBe(1);
  });
});

/**
 * C ➌ is check-only: the student reveals the model answer for each question and never types
 * anything. The reveal is stored like any other response (so it survives a reload), and the
 * task's completion is recorded when the last one is checked — there is no submit to do it.
 */
describe('TaskResponseStore — a check-only task', () => {
  const checkTask: Task = {
    id: 'tblt-hsk4.u06.C.t3',
    number: '➌',
    instructions: '听录音，回答问题。',
    body: [{ kind: 'passage', text: '① 问{{b1}}\n\n② 问{{b2}}' }],
    blanks: {
      b1: { id: 'b1', kind: 'selfCheck', answer: '答案一' },
      b2: { id: 'b2', kind: 'selfCheck', answer: '答案二' },
    },
  };
  const checkStore = (over: Partial<ConstructorParameters<typeof TaskResponseStore>[0]> = {}) =>
    new TaskResponseStore({ task: checkTask, contentVersion: 1, ...over });

  it('stores the reveal flag and restores it', () => {
    const save = vi.fn();
    const store = checkStore({ save });
    store.setValue('b1', '1');
    expect(store.getValue('b1')).toBe('1');
    expect(save.mock.calls[0]![0].responses.b1).toBe('1');

    const persisted: PersistedTaskState = {
      taskId: checkTask.id,
      contentVersion: 1,
      responses: { b1: '1' },
      attempt: null,
    };
    expect(checkStore({ load: () => persisted }).getValue('b1')).toBe('1');
    expect(checkStore({ load: () => persisted }).getValue('b2')).toBe('');
  });

  it('records completion without setting a result, so no banner can appear', () => {
    const store = checkStore();
    store.recordChecked();
    expect(store.getResult()).toBeNull();
    expect(store.isSubmitted()).toBe(false);

    const attempt = store.getAttempt();
    expect(attempt).not.toBeNull();
    expect(attempt!.result?.complete).toBe(true);
    expect(attempt!.result?.scoreableCount).toBe(0);
  });

  it('records completion once, however many times the last answer is re-checked', () => {
    const store = checkStore();
    store.recordChecked();
    const first = store.getAttempt();
    store.recordChecked();
    // Idempotent: re-checking does not rewrite the record.
    expect(store.getAttempt()).toEqual(first);
    expect(store.getAttempt()!.result?.complete).toBe(true);
  });

  it('never scores a self-check answer', () => {
    const store = checkStore();
    store.setValue('b1', '1');
    store.setValue('b2', '1');
    const result = store.submit();
    expect(result.scoreableCount).toBe(0);
    expect(result.correctCount).toBe(0);
  });
});
