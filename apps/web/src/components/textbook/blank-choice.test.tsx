// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { findTask, loadBook, type BookMeta, type Task } from '@langplayer/textbooks';
import { TextbookTaskProvider } from './task-provider';
import { BlankChoiceProvider } from './blank-choice';
import { BlankField } from './blank-field';

/**
 * A bank the content offers in the dialog (`Bank.choicesInDialog`).
 *
 * B ➌ is the case: four seat classes with photographs, asked about at a blank inside a sentence.
 * Tapping the blank opens the classes; a single answer is confirmed by the tap, and an answer
 * that is a *set* — K1275's two sleeping berths — takes several picks and a Confirm button, since
 * there is otherwise no way to say "done".
 */
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: 'zh', name: 'Chinese' } }),
}));
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text }: { text: string }) => <span data-tokenized="">{text}</span>,
}));

async function taskB3(): Promise<{ book: BookMeta; task: Task }> {
  const book = await loadBook('tblt-hsk4');
  const found = book && findTask(book, 'tblt-hsk4.u06.B.t3');
  if (!found || !book) throw new Error('task B ➌ did not resolve');
  return { book, task: found };
}

async function renderBlanks() {
  const { book, task: t } = await taskB3();
  render(
    <TextbookTaskProvider task={t} book={book}>
      <BlankChoiceProvider>
        {/* ② is a single answer (商务座), ③ takes two (硬卧、软卧). */}
        <BlankField blank={t.blanks!.b2!} />
        <BlankField blank={t.blanks!.b3!} />
      </BlankChoiceProvider>
    </TextbookTaskProvider>,
  );
  await act(async () => {});
  return t;
}

const blankButton = (numeral: string) =>
  [...document.querySelectorAll('button[aria-label]')].find((b) =>
    b.getAttribute('aria-label')?.startsWith(numeral),
  ) as HTMLButtonElement;

const dialog = () => document.querySelector('[role="dialog"]');
const tile = (name: string) =>
  [...(dialog()?.querySelectorAll('button[aria-label]') ?? [])].find(
    (b) => b.getAttribute('aria-label') === name,
  ) as HTMLButtonElement;
// The mocked `t()` returns its key, so the button's text is the key itself.
const confirm = () =>
  [...(dialog()?.querySelectorAll('button') ?? [])].find((b) =>
    /action\.confirm/.test(b.textContent ?? ''),
  );

beforeEach(() => window.localStorage.clear());

describe('a blank answered from a dialog bank', () => {
  it('opens the bank’s classes when the blank is tapped', async () => {
    await renderBlanks();
    expect(dialog()).toBeNull();

    await act(async () => blankButton('②').click());

    // The class *is* the answer, so the tiles are keyed by it; 无座 carries the workbook's
    // （站着） as its label.
    expect(
      [...dialog()!.querySelectorAll('button[aria-label]')].map((b) =>
        b.getAttribute('aria-label'),
      ),
    ).toEqual(['无座. （站着）', '二等座', '一等座', '商务座', 'action.close']);
  });

  it('fills a single answer on the tap, with no Confirm button to press', async () => {
    await renderBlanks();
    await act(async () => blankButton('②').click());
    await act(async () => tile('商务座').click());

    expect(dialog()).toBeNull();
    expect(blankButton('②').textContent).toBe('商务座');
    expect(blankButton('②').getAttribute('aria-label')).toBe('② 商务座');
  });

  it('takes several picks, keeps the dialog open, and confirms with a button', async () => {
    const t = await renderBlanks();
    expect(t.blanks!.b3!.multiple).toBe(true);

    await act(async () => blankButton('③').click());
    // The button is there from the moment the dialog opens: the student can see what they are
    // picking towards, and it is what closes the dialog once they are done.
    expect(confirm()).toBeDefined();
    await act(async () => tile('硬卧').click());
    await act(async () => tile('软卧').click());

    // Both picks are written as they are made, and the dialog stays open so more can be added.
    expect(dialog()).not.toBeNull();
    expect(blankButton('③').textContent).toBe('硬卧、软卧');

    const button = confirm();
    expect(button).toBeDefined();
    await act(async () => button!.click());

    expect(dialog()).toBeNull();
    expect(blankButton('③').textContent).toBe('硬卧、软卧');
  });

  it('offers no Confirm button on a single answer', async () => {
    await renderBlanks();
    await act(async () => blankButton('②').click());
    // The tap is the confirmation; a second button that does the same thing would be noise.
    expect(confirm()).toBeUndefined();
  });
});

/**
 * B ➋ offers a bank of words in the dialog, with no letters: the item *is* the word. It is
 * listed one per row, with a check-box marker as the only pick control and the word
 * tokenized beside it — so a student can look a word up without answering with it
 * (SPEC-095 § Banks).
 */
describe('a dialog bank of words', () => {
  async function renderB2() {
    const book = await loadBook('tblt-hsk4');
    const t = book && findTask(book, 'tblt-hsk4.u06.B.t2');
    if (!t || !book) throw new Error('task B ➋ did not resolve');
    render(
      <TextbookTaskProvider task={t} book={book}>
        <BlankChoiceProvider>
          <BlankField blank={t.blanks!.b2!} />
        </BlankChoiceProvider>
      </TextbookTaskProvider>,
    );
    await act(async () => {});
    return t;
  }

  it('lists each word in its own row, tokenized outside the pick control', async () => {
    await renderB2();
    await act(async () => blankButton('②').click());

    // One column of rows, not the pictured tiles' grid.
    expect(dialog()!.innerHTML).not.toContain('grid-cols-2');

    const pick = tile('免费Wi-Fi');
    expect(pick).toBeDefined();
    // No letter to print: the marker is a check box, so the button itself is empty.
    expect(pick.textContent).toBe('');

    const row = pick.parentElement!;
    const caption = row.querySelector('[data-tokenized]');
    expect(caption?.textContent).toBe('免费Wi-Fi');
    // The word sits beside the control, not inside it: a look-up cannot pick the option.
    expect(pick.contains(caption)).toBe(false);
  });

  it('picks from the marker, and a word tap does not answer', async () => {
    await renderB2();
    await act(async () => blankButton('②').click());

    const pick = tile('免费Wi-Fi');
    const caption = pick.parentElement!.querySelector('[data-tokenized]')!;
    await act(async () => caption.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    // The look-up's tap never reaches a pick control: the dialog is still open.
    expect(dialog()).not.toBeNull();

    await act(async () => pick.click());
    expect(dialog()).toBeNull();
    expect(blankButton('②').textContent).toBe('免费Wi-Fi');
  });
});

async function renderB6() {
  const book = await loadBook('tblt-hsk4');
  const t = book && findTask(book, 'tblt-hsk4.u06.B.t6');
  if (!t || !book) throw new Error('task B ➏ did not resolve');
  render(
    <TextbookTaskProvider task={t} book={book}>
      <BlankChoiceProvider>
        {/* ① is the worked example (given A); ② and ③ are answered from the same bank. */}
        <BlankField blank={t.blanks!.b1!} />
        <BlankField blank={t.blanks!.b2!} />
        <BlankField blank={t.blanks!.b3!} />
      </BlankChoiceProvider>
    </TextbookTaskProvider>,
  );
  await act(async () => {});
  return t;
}

// The marker's accessible name is `letter. statement`; the statement text is content, so the
// test looks the row up by prefix rather than restating it.
function labelOf(letter: string): string {
  const button = [...(dialog()?.querySelectorAll('button[aria-label]') ?? [])].find((b) =>
    (b.getAttribute('aria-label') ?? '').startsWith(`${letter}.`),
  );
  return button?.getAttribute('aria-label') ?? '';
}

/**
 * B ➏'s bank is lettered statements: `[ A ] 还是很难让所有旅客满意`. The letter is the only
 * pick control — the statement beside it is tokenized L2 text, so the seven options can be
 * read and looked up before one is chosen.
 */
describe('a dialog bank of lettered statements', () => {
  it('shows the letter as the pick button and the statement beside it', async () => {
    await renderB6();
    await act(async () => blankButton('②').click());

    expect(dialog()!.innerHTML).not.toContain('grid-cols-2');

    const marker = tile(labelOf('B'));
    expect(marker.textContent).toBe('B');
    const caption = marker.parentElement!.querySelector('[data-tokenized]')!;
    expect(marker.contains(caption)).toBe(false);
    expect(caption.textContent).toBe(labelOf('B').replace(/^B\. /, ''));
  });
});

/**
 * A multi-answer blank stores its picks in one string, so "is this option chosen?" cannot be a
 * comparison of that string with an option: `硬卧、软卧` equals neither. With one pick the equality
 * happened to hold, which is why the bug only appeared from the second pick onwards — the tiles
 * then showed nothing chosen while the blank read both.
 */
describe('highlighting a multi-answer dialog blank', () => {
  it('marks every pick, not just the first', async () => {
    await renderBlanks();
    await act(async () => blankButton('③').click());

    const pressed = () =>
      [...dialog()!.querySelectorAll('button[aria-label]')]
        .filter((b) => b.getAttribute('aria-pressed') === 'true')
        .map((b) => b.getAttribute('aria-label'));

    expect(pressed()).toEqual([]);

    await act(async () => tile('硬卧').click());
    expect(pressed()).toEqual(['硬卧']);

    await act(async () => tile('软卧').click());
    expect(pressed()).toEqual(['硬卧', '软卧']);
    expect(blankButton('③').textContent).toBe('硬卧、软卧');
  });

  it('un-marks a pick when it is tapped again', async () => {
    await renderBlanks();
    await act(async () => blankButton('③').click());
    await act(async () => tile('硬卧').click());
    await act(async () => tile('软卧').click());
    await act(async () => tile('硬卧').click());

    expect(blankButton('③').textContent).toBe('软卧');
    const pressed = [...dialog()!.querySelectorAll('button[aria-pressed="true"]')].map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(pressed).toEqual(['软卧']);
  });
});

/**
 * The pool used to strike out an option once another blank had taken it. B ➏'s bank is now
 * offered in the dialog and the pool is gone (SPEC-095 § Banks), so the dialog carries that
 * job: six statements are chosen from seven, and a spent one must not look available.
 */
describe('a spent option in a dialog bank', () => {
  it('dims an option another blank already used, and keeps it tappable', async () => {
    await renderB6();

    // Put ② on B.
    await act(async () => blankButton('②').click());
    await act(async () => tile(labelOf('B')).click());
    expect(blankButton('②').textContent).toBe('B');

    // ③'s dialog is where the spent statement has to show as spent.
    await act(async () => blankButton('③').click());
    const spent = tile(labelOf('B'));
    expect(spent.closest('[data-used="true"]')).not.toBeNull();
    // Still pickable: a student may be moving the answer between blanks.
    expect(spent.disabled).toBe(false);

    // An option nobody has used is not dimmed. (A is not free: ① is a given `A`.)
    const free = tile(labelOf('C'));
    expect(free.closest('[data-used="true"]')).toBeNull();
  });

  it("eliminates a given blank's option for every blank in the bank", async () => {
    // ① is the worked example `A`. It is already placed, so it cannot also answer ②.
    await renderB6();
    await act(async () => blankButton('②').click());
    expect(tile(labelOf('A')).closest('[data-used="true"]')).not.toBeNull();
  });

  it("opens a given blank's choices read-only, with its answer eliminated", async () => {
    await renderB6();

    // The worked-example chip is a button, not a bare span: the student can see what ① was
    // chosen from.
    await act(async () => blankButton('①').click());
    expect(dialog()).not.toBeNull();

    // The worked example keeps the bank's normal heading and adds the prefilled-example
    // note under it, instead of swapping in a "Correct answer" heading.
    expect(dialog()!.textContent).toContain('msg.please_select_option');
    expect(dialog()!.textContent).toContain('msg.mock_app_example_prefilled');

    const given = tile(labelOf('A'));
    expect(given.closest('[data-used="true"]')).not.toBeNull();
    // Nothing is selectable, and nothing is marked as the current choice. A word option is
    // `aria-disabled` rather than `disabled`: the tile stays a button so its tokenized word
    // is still lookable, but the tap is ignored.
    expect(given.getAttribute('aria-disabled')).toBe('true');
    expect(dialog()!.querySelectorAll('button[aria-pressed="true"]')).toHaveLength(0);

    // A tap on another option changes nothing, and the dialog stays open (the tap did not
    // commit anything, so there is nothing to close on).
    await act(async () => tile(labelOf('B')).click());
    expect(dialog()).not.toBeNull();
    expect(blankButton('①').textContent).toBe('A');
  });
});
