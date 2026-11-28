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
 * B ➋ offers a bank of words in the dialog. A word option has no picture, so the tile
 * itself is the pick control and the word is tokenized inside it — one border, and the
 * student can look the word up without answering (SPEC-095 § Banks).
 */
describe('a dialog bank of words', () => {
  it('offers each word once, tokenized inside the tile', async () => {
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

    await act(async () => blankButton('②').click());

    const word = tile('免费Wi-Fi');
    expect(word).toBeDefined();
    const caption = word.querySelector('[data-tokenized]');
    expect(caption?.textContent).toBe('免费Wi-Fi');
    // The word is the tile's content, not a second bordered chip inside it.
    expect(word.contains(caption)).toBe(true);
    expect(word.querySelectorAll('[class*="border"]')).toHaveLength(0);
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

  // The tile's accessible name is `letter. statement`; the statement text is content, so the
  // test looks the tile up by prefix rather than restating it.
  function labelOf(letter: string): string {
    const button = [...(dialog()?.querySelectorAll('button[aria-label]') ?? [])].find((b) =>
      (b.getAttribute('aria-label') ?? '').startsWith(`${letter}.`),
    );
    return button?.getAttribute('aria-label') ?? '';
  }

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
