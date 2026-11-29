import { describe, expect, it } from 'vitest';
import { taskControlMode } from './controls';
import { tbltHsk4 } from './content/tblt-hsk4/book';
import { allTasks } from './loaders';
import type { Task } from './types';

const task = (over: Partial<Task>): Task => ({
  id: 'tblt-hsk4.u06.test.t1',
  number: '➊',
  instructions: '指示',
  body: [],
  blanks: {},
  ...over,
});

const byId = new Map(allTasks(tbltHsk4).map((t) => [t.id, t]));

describe('taskControlMode', () => {
  it('is graded when a blank can be right or wrong', () => {
    expect(
      taskControlMode(
        task({ blanks: { b1: { id: 'b1', kind: 'choose', answer: 'A', bank: 'w1' } } }),
      ),
    ).toBe('graded');
  });

  it('marks written work complete, with Save as its secondary control', () => {
    // A written task is typed into but has nothing to score: the student's "done" is what
    // resolves it, and Save only pushes what has been typed (SPEC-095).
    expect(taskControlMode(task({ blanks: { b1: { id: 'b1', kind: 'free', answer: '' } } }))).toBe(
      'written',
    );
  });

  it('completes a read-only task and a self-check task explicitly', () => {
    expect(taskControlMode(task({}))).toBe('complete');
    expect(
      taskControlMode(task({ blanks: { b1: { id: 'b1', kind: 'selfCheck', answer: '答案' } } })),
    ).toBe('complete');
    expect(
      taskControlMode(task({ body: [{ kind: 'patternNotes', items: [] }] })),
    ).toBe('complete');
  });

  it('is resolved by a mock app, whatever else it declares', () => {
    expect(
      taskControlMode(
        task({
          body: [{ kind: 'mockApp', app: 'railway-12306', goals: [] }],
          blanks: { b1: { id: 'b1', kind: 'choose', answer: 'A', bank: 'w1' } },
        }),
      ),
    ).toBe('mockApp');
  });

  it('completes a role-play explicitly instead of offering Save', () => {
    // The requirements are typed, which used to mean "written task" — but there is no
    // submission: the practice is the chat, and only the student knows when they are done.
    expect(
      taskControlMode(
        task({
          body: [
            {
              kind: 'roleplay',
              requirements: [{ prompt: '你现在在哪里', blankId: 'b1' }],
              chats: [
                {
                  id: '1',
                  label: '你是乘客，AI是售票员',
                  studentRole: '乘客',
                  aiRole: '售票员',
                  blankId: 'b2',
                },
              ],
            },
          ],
          blanks: {
            b1: { id: 'b1', kind: 'free', answer: '' },
            b2: { id: 'b2', kind: 'chat', answer: '' },
          },
        }),
      ),
    ).toBe('complete');
  });
});

describe('taskControlMode over the shipped book', () => {
  it('every authored task resolves to a control group', () => {
    for (const t of allTasks(tbltHsk4)) {
      expect(['mockApp', 'graded', 'written', 'complete'], t.id).toContain(taskControlMode(t));
    }
  });

  it('matches the control table for known tasks', () => {
    expect(taskControlMode(byId.get('tblt-hsk4.u06.A.t2')!)).toBe('graded');
    expect(taskControlMode(byId.get('tblt-hsk4.u06.B.t4')!)).toBe('mockApp');
    expect(taskControlMode(byId.get('tblt-hsk4.u06.C.t3')!)).toBe('complete');
    expect(taskControlMode(byId.get('tblt-hsk4.u06.D.t4')!)).toBe('complete');
    // Written tasks: note cards (D ➎) and free writing (E ➍).
    expect(taskControlMode(byId.get('tblt-hsk4.u06.D.t5')!)).toBe('written');
    expect(taskControlMode(byId.get('tblt-hsk4.u06.D.t6')!)).toBe('written');
    expect(taskControlMode(byId.get('tblt-hsk4.u06.E.t4')!)).toBe('written');
    // The Focus on Form spread: read, tag, practise.
    expect(taskControlMode(byId.get('tblt-hsk4.u06.C.t5')!)).toBe('complete');
    expect(taskControlMode(byId.get('tblt-hsk4.u06.C.t6')!)).toBe('graded');
    expect(taskControlMode(byId.get('tblt-hsk4.u06.C.t7')!)).toBe('complete');
  });
});
