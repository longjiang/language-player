// @vitest-environment jsdom
import React, { useSyncExternalStore } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';
import { findTask, loadBook, type BookMeta, type Task } from '@langplayer/textbooks';
import { TextbookTaskProvider, useTextbookTask } from './task-provider';
import { BlankField } from './blank-field';
import { BlankChoiceProvider } from './blank-choice';
import { WordBank } from './word-bank';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: 'zh', name: 'Chinese' } }),
}));
// The pool renders its words through the tokenized path; this test is about the blank and the
// selection, so the tokenizer is replaced by its text.
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text }: { text: string }) => <span data-tokenized="">{text}</span>,
}));

// Responses persist to localStorage on every change, so a test that fills a blank would
// otherwise hand its answer to the next one.
beforeEach(() => window.localStorage.clear());

async function taskA4(): Promise<{ book: BookMeta; task: Task }> {
  const book = await loadBook('tblt-hsk4');
  const found = book && findTask(book, 'tblt-hsk4.u06.A.t4');
  if (!found || !book) throw new Error('task A ➍ did not resolve');
  return { book, task: found };
}

function renderBlank(t: Task, book: BookMeta, blankId: string) {
  return render(
    <TextbookTaskProvider task={t} book={book}>
      <BlankField blank={t.blanks![blankId]!} />
    </TextbookTaskProvider>,
  );
}

const input = () => document.querySelector('input') as HTMLInputElement;

describe('a typed blank', () => {
  it('sizes itself in ems, so a two-character answer fits', async () => {
    const { book, task: t } = await taskA4();
    // b8's answer is 虽然 (2 characters). Measured in `ch` — half an em each — this blank was
    // 3ch ≈ 1.5em and the input cut the second character in half, which is the bug: a width
    // computed per *character* has to be computed per *em*.
    await renderBlank(t, book, 'b8');
    expect(input().style.width).toBe('calc(2em + 1.25rem)');

    await act(async () => {
      fireEvent.change(input(), { target: { value: '一般' } });
    });

    expect(input().style.width).toBe('calc(2em + 1.25rem)');
    expect(input().value).toBe('一般');
  });

  it('grows with what is typed, because a wrong answer is longer than the right one', async () => {
    const { book, task: t } = await taskA4();
    await renderBlank(t, book, 'b15');
    expect(input().style.width).toBe('calc(3em + 1.25rem)');

    await act(async () => {
      fireEvent.change(input(), { target: { value: '差不多吧' } });
    });

    expect(input().style.width).toBe('calc(4em + 1.25rem)');
  });

  it('never shrinks below the printed width', async () => {
    const { book, task: t } = await taskA4();
    // b11's answer is 趟 (one character), so the blank keeps the printed two-character floor —
    // shrinking below it would move the sentence as the student types.
    await renderBlank(t, book, 'b11');
    expect(input().style.width).toBe('calc(2em + 1.25rem)');
    await act(async () => {
      fireEvent.change(input(), { target: { value: '趟' } });
    });
    expect(input().style.width).toBe('calc(2em + 1.25rem)');
  });
});

/** The task's current selection, so a tap's effect on it can be asserted. */
function SelectionProbe() {
  const ctx = useTextbookTask()!;
  const selected = useSyncExternalStore(
    ctx.selection.subscribe,
    () => ctx.selection.get(),
    () => ctx.selection.get(),
  );
  return <span data-selection={selected ?? ''} />;
}

const selection = () => document.querySelector('[data-selection]')!.getAttribute('data-selection');
const blankButton = () => document.querySelector('input, button[aria-label]') as HTMLElement;
const bankOption = (index = 0) =>
  [...document.querySelectorAll('button[aria-pressed]')][index] as HTMLElement;

/**
 * A pool-backed choose blank: a bank the content does **not** offer in the dialog.
 *
 * The shipped book no longer has one — every bank printed at the foot of a task now opens at
 * the blank (SPEC-095 § Banks) — so the pool's own gesture is pinned with a fixture rather
 * than with C ➍, which moved into the dialog.
 */
const poolTask: Task = {
  id: 'tblt-hsk4.u06.C.t9',
  number: '➒',
  instructions: '填词',
  body: [{ kind: 'passage', text: '说话{{b1}}，然后{{b2}}。' }],
  blanks: {
    b1: { id: 'b1', kind: 'given', answer: 'A' },
    b2: { id: 'b2', kind: 'choose', answer: '新', bank: 'w1' },
  },
  banks: [{ id: 'w1', items: ['新', '旧'] }],
  answerKeyRaw: '② 新。',
};

const poolBook: BookMeta = {
  id: 'tblt-hsk4',
  title: 'Tasks for Life in China (HSK 4)',
  l2: 'zh',
  contentVersion: 3,
  units: [
    {
      id: 'u06',
      number: 6,
      title: '交通出行',
      lessons: [{ id: 'C', letter: 'C', title: 'C', tasks: [poolTask] }],
    },
  ],
};

/** One pool-backed blank (its answer is 新) with its pool and a selection readout. */
async function renderBankBlank() {
  render(
    <TextbookTaskProvider task={poolTask} book={poolBook}>
      <BlankField blank={poolTask.blanks!.b2!} />
      <WordBank bank={poolTask.banks![0]!} />
      <SelectionProbe />
    </TextbookTaskProvider>,
  );
  // The provider rebuilds its store once the script-variant expansion lands, which also
  // replaces the selection store — wait for that before tapping.
  await act(async () => {});
  return poolTask;
}

/**
 * Tapping a pool-backed bank blank selects it — that is the whole gesture. It used to clear a
 * filled blank and toggle off an empty one, which made a stray second tap disarm the blank
 * silently: the next option tap then went nowhere, with nothing on screen to say why.
 */
describe('tapping a pool-backed bank blank', () => {
  it('selects it, and a second tap keeps it selected', async () => {
    const t = await renderBankBlank();
    expect(selection()).toBe('');

    await act(async () => blankButton().click());
    expect(selection()).toBe('b2');
    expect(t.blanks!.b2!.kind).toBe('choose');

    await act(async () => blankButton().click());
    expect(selection()).toBe('b2');
  });

  it('does not clear a blank that already holds an answer', async () => {
    await renderBankBlank();
    await act(async () => blankButton().click());
    await act(async () => bankOption(0).click());

    const filled = (document.querySelector('button[aria-label]') as HTMLElement).textContent;
    expect(filled).toBeTruthy();

    await act(async () => blankButton().click());
    expect((document.querySelector('button[aria-label]') as HTMLElement).textContent).toBe(filled);
    expect(selection()).toBe('b2');
  });

  it('leaves the selection where it is after the pool fills it', async () => {
    await renderBankBlank();
    await act(async () => blankButton().click());
    await act(async () => bankOption(0).click());

    // Filling used to advance to the next empty blank, which moved a student who was
    // correcting an answer away from the blank they were on.
    expect(selection()).toBe('b2');
  });

  it('renders nothing inside an empty blank, and stays tappable', async () => {
    await renderBankBlank();
    const button = document.querySelector('button[aria-label]') as HTMLElement;
    // The blank's own bottom border is the line to write on; the placeholder underscore that
    // used to sit inside it drew a second line just above the first.
    expect(button.textContent).toBe('');
    // A pool-backed blank has no caret: the pool below it is the affordance.
    expect(button.querySelector('svg')).toBeNull();

    // …and empty has to stay tappable. An empty `inline-flex` box has no content height, so the
    // whole target was the 2px border — measured 48×2 in the browser, against 48×24 now. The
    // classes are asserted rather than a rect because jsdom does no layout.
    expect(button.className).toContain('min-h-6');
    expect(button.className).toContain('min-w-[3em]');
  });
});

async function taskB5(): Promise<{ book: BookMeta; task: Task }> {
  const book = await loadBook('tblt-hsk4');
  const found = book && findTask(book, 'tblt-hsk4.u06.B.t5');
  if (!found || !book) throw new Error('task B ➎ did not resolve');
  return { book, task: found };
}

async function taskB6(): Promise<{ book: BookMeta; task: Task }> {
  const book = await loadBook('tblt-hsk4');
  const found = book && findTask(book, 'tblt-hsk4.u06.B.t6');
  if (!found || !book) throw new Error('task B ➏ did not resolve');
  return { book, task: found };
}

/** Points at the task store, so a re-pick can be made the way the dialog makes it. */
let slotCtx: ReturnType<typeof useTextbookTask> = null;
function StoreProbe() {
  slotCtx = useTextbookTask();
  return null;
}

const slotImage = () => document.querySelector('img') as HTMLImageElement | null;

/**
 * B ➎'s 插图一 is a `given` blank that names the picture set. It has to print the
 * worked-example *picture*, not the letter: the article is supposed to read as the
 * printed page, where the box holds an illustration.
 */
describe('a given blank that names a picture set', () => {
  it('prints the worked-example picture instead of its letter', async () => {
    const { book, task: t } = await taskB5();
    render(
      <TextbookTaskProvider task={t} book={book}>
        <BlankField blank={t.blanks!.b1!} />
        <StoreProbe />
      </TextbookTaskProvider>,
    );
    await act(async () => {});

    expect(slotImage()?.src).toContain('b5-illustration-a.jpg');
    // The tile's accessible name is the picture's own label — content, not chrome.
    expect(slotImage()?.alt).toBe('日历和闹钟（记准放票时间）');
    // Whole picture in the printed box: the illustrations are 900×487, and `object-cover`
    // in this box used to cut off about 40% of one.
    expect(slotImage()?.className).toContain('object-contain');
    expect(slotImage()?.className).not.toContain('object-cover');
    // The letter chip the `given` branch used to render is gone.
    expect(document.querySelector('[title="review.spell_correct_answer"]')).toBeNull();
  });

  it('re-picks at the box, because that is where a slot is answered', async () => {
    const { book, task: t } = await taskB5();
    render(
      <TextbookTaskProvider task={t} book={book}>
        <BlankField blank={t.blanks!.b1!} />
        <StoreProbe />
      </TextbookTaskProvider>,
    );
    await act(async () => {});
    expect(slotImage()?.src).toContain('b5-illustration-a.jpg');

    await act(async () => slotCtx!.store.setValue('b1', 'C'));
    expect(slotImage()?.src).toContain('b5-illustration-c.jpg');
  });
});

/**
 * With the pool gone (SPEC-095 § Banks), an empty blank whose choices live in a dialog is
 * otherwise indistinguishable from a line to write on — so it carries a caret until it holds
 * an answer. B ➏'s blanks draw on the A–G statement bank, which is dialog-backed.
 */
describe('a blank whose choices are in a dialog', () => {
  it('carries a caret until it is answered', async () => {
    const { book, task } = await taskB6();
    render(
      <TextbookTaskProvider task={task} book={book}>
        <BlankField blank={task.blanks!.b2!} />
        <StoreProbe />
      </TextbookTaskProvider>,
    );
    await act(async () => {});

    const button = () => document.querySelector('button[aria-label]') as HTMLElement;
    expect(button().querySelector('svg')).not.toBeNull();

    await act(async () => slotCtx!.store.setValue('b2', 'B'));
    // Answered: the text is the affordance, and a second caret beside it would be noise.
    expect(button().querySelector('svg')).toBeNull();
    expect(button().textContent).toContain('B');
  });
});

/**
 * C ➊'s ① is a `given` picture-set cell: the workbook prints A. Tapping it opens the same
 * picture choices read-only, so the student can see which picture the prefilled letter
 * stands for (SPEC-095 § Picture choices).
 */
describe('a given picture-set cell', () => {
  it('opens the picture choices read-only, showing what A is', async () => {
    const book = await loadBook('tblt-hsk4');
    const t = book && findTask(book, 'tblt-hsk4.u06.C.t1');
    if (!t || !book) throw new Error('task C ➊ did not resolve');
    render(
      <TextbookTaskProvider task={t} book={book}>
        <BlankChoiceProvider>
          <BlankField blank={t.blanks!.b1!} variant="cell" />
        </BlankChoiceProvider>
      </TextbookTaskProvider>,
    );
    await act(async () => {});

    const cell = document.querySelector(
      'button[aria-label="A. 乘客正在乘坐高铁"]',
    ) as HTMLButtonElement;
    expect(cell).not.toBeNull();
    expect(cell.textContent).toBe('A');

    await act(async () => cell.click());

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    // The prefilled picture is shown as picked, not as an eliminated option, and every
    // tile stays inert.
    const given = dialog!.querySelector(
      'button[aria-label="A. 乘客正在乘坐高铁"]',
    ) as HTMLButtonElement;
    expect(given).not.toBeNull();
    // `aria-disabled` rather than `disabled`: the caption inside the tile stays lookable.
    expect(given.getAttribute('aria-disabled')).toBe('true');
    expect(given.disabled).toBe(false);
    expect(given.getAttribute('aria-pressed')).toBe('true');
    expect(given.closest('[data-used="true"]')).toBeNull();
    expect(dialog!.querySelectorAll('button[aria-pressed="true"]')).toHaveLength(1);
    // The dialog says why the choice is already made.
    expect(dialog!.textContent).toContain('msg.mock_app_example_prefilled');
  });
});

/**
 * A text field writes to the store — which persists and syncs — when the student pauses,
 * not on every keystroke. An IME composition is not written at all until it finishes: its
 * intermediate value is pinyin the student has not chosen yet.
 */
describe('a typed blank’s writes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderTypeBlank() {
    const { book, task } = await taskA4();
    render(
      <TextbookTaskProvider task={task} book={book}>
        <BlankField blank={task.blanks!.b8!} />
        <StoreProbe />
      </TextbookTaskProvider>,
    );
    await act(async () => {});
    return task;
  }

  it('writes once the student pauses, not on every keystroke', async () => {
    await renderTypeBlank();
    expect(slotCtx!.store.getValue('b8')).toBe('');

    fireEvent.change(input(), { target: { value: '虽' } });
    // The field shows it at once (the local draft), but the store has not been written.
    expect(input().value).toBe('虽');
    expect(slotCtx!.store.getValue('b8')).toBe('');

    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(slotCtx!.store.getValue('b8')).toBe('虽');
  });

  it('holds an IME composition until it finishes', async () => {
    await renderTypeBlank();
    fireEvent.compositionStart(input());
    fireEvent.change(input(), { target: { value: 'sui' } });
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    // Still composing: the pinyin has not become the answer.
    expect(slotCtx!.store.getValue('b8')).toBe('');

    fireEvent.change(input(), { target: { value: '虽' } });
    fireEvent.compositionEnd(input());
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(slotCtx!.store.getValue('b8')).toBe('虽');
  });

  it('writes at once when the field loses focus', async () => {
    await renderTypeBlank();
    fireEvent.change(input(), { target: { value: '虽然' } });
    fireEvent.blur(input());
    expect(slotCtx!.store.getValue('b8')).toBe('虽然');
  });
});
