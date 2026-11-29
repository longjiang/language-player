// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';
import { findTask, loadBook, type BookMeta, type Task } from '@langplayer/textbooks';
import { TextbookTaskProvider, TEXTBOOK_STORAGE_PREFIX } from './task-provider';
import { TaskShell, TaskStimulus } from './task-shell';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
// The save control asks whether the student is signed in (it flushes the sync queue when
// they are); these tests exercise the signed-out path, where the device copy is the save.
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: null, status: 'unauthenticated' }) }));

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: 'zh', name: 'Chinese' } }),
}));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({ getL2: () => ({ display: { translation: false } }) }),
}));
// The instructions are tokenized in the app; this test is about the control group, so the
// tokenizer is replaced by its text.
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text }: { text: string }) => <span data-tokenized="">{text}</span>,
}));
// jsdom has no media stack; D ➍ carries a recording, and the player pauses it on unmount.
HTMLMediaElement.prototype.pause = vi.fn();
HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve()) as unknown as HTMLMediaElement['play'];

beforeEach(() => {
  window.localStorage.clear();
  push.mockClear();
});

const buttons = () => [...document.querySelectorAll('button')] as HTMLButtonElement[];
/**
 * The labelled buttons, in DOM order. The audio pill's play / transcript / replay controls are
 * icon-only (their names are accessible labels, not text), so they carry no text and are left
 * out — this test is about the control group's labels.
 */
const labels = () => buttons().map((b) => b.textContent ?? '').filter(Boolean);
const button = (label: string) => buttons().find((b) => b.textContent === label);

/** The task's attempt in its own save slot (one per task, SPEC-111). */
const savedAttempt = (taskId: string) =>
  (JSON.parse(window.localStorage.getItem(TEXTBOOK_STORAGE_PREFIX + taskId) ?? 'null') as
    | { attempt: { result: { complete: boolean } } | null }
    | null)?.attempt ?? null;

async function renderTask(
  taskId: string,
  withStimulus = false,
): Promise<{ book: BookMeta; task: Task }> {
  const book = await loadBook('tblt-hsk4');
  const task = book && findTask(book, taskId);
  if (!book || !task) throw new Error(`task ${taskId} did not resolve`);
  render(
    <TextbookTaskProvider task={task} book={book}>
      <TaskShell>{withStimulus ? <TaskStimulus /> : null}</TaskShell>
    </TextbookTaskProvider>,
  );
  await act(async () => {});
  return { book, task };
}

/**
 * D ➍ is the pilot's read-only task: a read-along shadowing exercise — a recording, its
 * transcript, and no blanks at all. Nothing can be submitted or checked, so the student records
 * the completion themselves with Mark as complete (as on C ➌), and Next waits for it.
 */
describe('a read-only task’s controls', () => {
  it('offers Mark as complete instead of Submit, with Next waiting for it', async () => {
    await renderTask('tblt-hsk4.u06.D.t4');

    expect(labels()).toEqual(['action.mark_complete', 'action.next']);
    expect(button('action.next')!.disabled).toBe(true);
    expect(savedAttempt('tblt-hsk4.u06.D.t4')).toBeNull();
  });

  it('records one complete attempt, turns the button into Completed, and enables Next', async () => {
    await renderTask('tblt-hsk4.u06.D.t4');

    await act(async () => {
      button('action.mark_complete')!.click();
    });

    expect(button('label.completed')).toBeTruthy();
    expect(button('label.completed')!.disabled).toBe(true);
    expect(button('action.next')!.disabled).toBe(false);

    expect(savedAttempt('tblt-hsk4.u06.D.t4')?.result.complete).toBe(true);
    // Nothing was submitted, so the task reports no result banner — there is no score.
    expect(document.querySelector('[role="status"]')).toBeNull();
  });

  it('does not append a second attempt when the button is pressed again', async () => {
    await renderTask('tblt-hsk4.u06.D.t4');

    await act(async () => {
      button('action.mark_complete')!.click();
    });
    await act(async () => {
      button('label.completed')!.click();
    });

    expect(savedAttempt('tblt-hsk4.u06.D.t4')).not.toBeNull();
  });

  it('moves to the next task once completed', async () => {
    await renderTask('tblt-hsk4.u06.D.t4');

    await act(async () => {
      button('action.mark_complete')!.click();
    });
    await act(async () => {
      button('action.next')!.click();
    });

    expect(push).toHaveBeenCalledWith('/en/zh/tasks/tblt-hsk4/u06/D/t5');
  });

  it('gives the book’s other read-only task the same controls', async () => {
    // E ➌ is the model social-media post: a recording and a passage, again no blanks.
    await renderTask('tblt-hsk4.u06.E.t3');

    expect(labels()).toEqual(['action.mark_complete', 'action.next']);
    await act(async () => {
      button('action.mark_complete')!.click();
    });
    expect(button('label.completed')).toBeTruthy();
    expect(button('action.next')!.disabled).toBe(false);
  });
});

/**
 * A graded task is checked, not "submitted": the control says Check answers, and checking
 * disables it until an answer changes — the store clears `submitted` on any edit.
 *
 * Retrying is done at the blank, so the shell has no Try again control to lose every other
 * answer with (SPEC-095 § Task controls and moving on).
 */
describe('a graded task’s controls', () => {
  it('offers Check answers only, with no Mark as complete and no Try again', async () => {
    await renderTask('tblt-hsk4.u06.C.t4');

    expect(labels()).toEqual(['action.check_answers', 'action.next']);
    expect(button('action.next')!.disabled).toBe(true);
  });

  it('disables Check answers once checked, and re-enables it when an answer changes', async () => {
    await renderTask('tblt-hsk4.u06.C.t2', true);

    // ② is a picture blank whose options open in the dialog (the picture set is not printed).
    const blank = () =>
      [...document.querySelectorAll('button[aria-label="label.pick_illustration"]')][0] as
        | HTMLButtonElement
        | undefined;
    const dialogTile = (prefix: string) =>
      [...document.querySelectorAll('[role="dialog"] button[aria-label]')].find((b) =>
        b.getAttribute('aria-label')?.startsWith(prefix),
      ) as HTMLButtonElement | undefined;

    await act(async () => blank()!.click());
    await act(async () => dialogTile('C.')!.click());
    expect(button('action.check_answers')!.disabled).toBe(false);

    await act(async () => button('action.check_answers')!.click());
    expect(button('action.check_answers')!.disabled).toBe(true);

    // Change the answer: the stored verdict is cleared, so the control comes back.
    const filled = [...document.querySelectorAll('button[aria-label^="C. "]')][0] as HTMLButtonElement;
    await act(async () => filled.click());
    await act(async () => dialogTile('B.')!.click());
    expect(button('action.check_answers')!.disabled).toBe(false);
  });
});

/**
 * D ➎'s 路线 card is the workbook's worked example: two printed lines the student continues.
 * They are `prefill` — in the field, editable, and never an answer.
 */
describe('a prefilled note card', () => {
  it('starts with the worked example and stays editable', async () => {
    await renderTask('tblt-hsk4.u06.D.t5', true);

    // Each card title is a tokenized, primary/bold 【…】 heading.
    const titles = [...document.querySelectorAll('h3')];
    expect(titles.map((title) => title.textContent)).toEqual([
      '【路线】',
      '【买票、支付】',
      '【站台等车】',
      '【运营时刻】',
      '【其它】',
    ]);
    expect(titles[0]!.className).toContain('text-primary');
    expect(titles[0]!.className).toContain('font-semibold');
    expect(titles[0]!.querySelector('[data-tokenized]')?.textContent).toBe('路线');

    const areas = [...document.querySelectorAll('textarea')];
    expect(areas).toHaveLength(5);
    expect(areas[0]!.value).toBe('• 分三条线（蓝、黄、浅蓝）\n• 用地图APP查路线');
    // It counts as content, so Save is available from the start.
    expect(button('action.save')!.disabled).toBe(false);

    // Editable like any other note: the field is a draft, not a read-only example.
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(areas[0]!, '• 分三条线\n• 我补充的路线');
      areas[0]!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(areas[0]!.value).toBe('• 分三条线\n• 我补充的路线');
  });
});

/**
 * D ➏ asks for a draft "using a similar structure", so its five card headings are the
 * student's: an editable `【_______】` heading above each note.
 */
describe('the student’s own note headings', () => {
  it('offers one editable heading per card in D ➏', async () => {
    await renderTask('tblt-hsk4.u06.D.t6', true);
    const fields = [...document.querySelectorAll('h3 input')] as HTMLInputElement[];
    expect(fields).toHaveLength(5);
    expect(fields.every((field) => field.placeholder === '_______')).toBe(true);

    // The field is as wide as its text: it starts at the placeholder and grows with the title.
    const initialWidth = parseFloat(fields[0]!.style.width);
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setter.call(fields[0]!, '我的路线');
      fields[0]!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(fields[0]!.value).toBe('我的路线');
    expect(parseFloat(fields[0]!.style.width)).toBeGreaterThan(initialWidth);
  });
});

/**
 * A task whose blanks are not scored has no verdict, so its control saves instead of
 * checking: Save → a spinner while the attempt is recorded and the queue flushed → Saved ✓,
 * until the next edit brings Save back (SPEC-095 § Task controls and moving on).
 */
describe('a save-only task’s control', () => {
  it('saves with a spinner, reports Saved, and re-enables after an edit', async () => {
    await renderTask('tblt-hsk4.u06.E.t4', true);

    const area = document.querySelector('textarea')!;
    const setValue = (value: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(area, value);
      area.dispatchEvent(new Event('input', { bubbles: true }));
    };

    // Nothing written yet: Save is disabled.
    expect(button('action.save')!.disabled).toBe(true);

    // The field writes when the student pauses or leaves it; Save follows the store.
    await act(async () => setValue('我自己出行时遇到过困难。'));
    await act(async () => fireEvent.blur(area));
    expect(button('action.save')!.disabled).toBe(false);

    await act(async () => button('action.save')!.click());
    // The click records the attempt and starts the (400 ms floor) save feedback.
    expect(button('msg.saving')).toBeTruthy();

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 450));
    });
    expect(button('label.answers_saved')).toBeTruthy();
    expect(button('label.answers_saved')!.disabled).toBe(true);
    // The button carries the state now; the duplicate Saved banner is not shown.
    expect(document.querySelector('[role="status"]')).toBeNull();

    await act(async () => setValue('改一改。'));
    await act(async () => fireEvent.blur(area));
    expect(button('action.save')!.disabled).toBe(false);
  });
});

/**
 * The workbook's *Focus on Form* spread (C ➎–➐) is the first part of the pilot whose controls
 * do not follow from "is there anything to type": ➐ asks the student to write three booking
 * requirements and then explore two AI conversations, and has nothing to submit. It completes
 * explicitly, like a read-only task, instead of offering a Save the student never made.
 */
describe('the Focus on Form tasks’ controls', () => {
  it('gives ➎ no input and Mark as complete', async () => {
    await renderTask('tblt-hsk4.u06.C.t5');
    expect(labels()).toEqual(['action.mark_complete', 'action.next']);
  });

  it('gives ➏ the graded control, because its six tags are scored', async () => {
    await renderTask('tblt-hsk4.u06.C.t6');
    expect(labels()).toEqual(['action.check_answers', 'action.next']);
  });

  it('gives ➐ Mark as complete rather than Save', async () => {
    await renderTask('tblt-hsk4.u06.C.t7');
    expect(labels()).toEqual(['action.mark_complete', 'action.next']);
    // Nothing has been recorded yet, so Next waits — the student says when they are done.
    expect(button('action.next')!.disabled).toBe(true);
  });
});
