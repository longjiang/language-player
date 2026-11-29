// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';
import { findTask, loadBook, type BookMeta, type Task } from '@langplayer/textbooks';
import { TextbookTaskProvider, useTextbookTask } from './task-provider';
import { Dictation } from './dictation-field';

// The reveal is `Correct answer: {answer}`, so the mocked `t` has to keep the parameter.
vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string, params?: Record<string, string>) =>
    params && 'answer' in params ? `${key}:${params.answer}` : key,
}));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: 'zh', name: 'Chinese' } }),
}));
// The item's recording control is not what this test is about; it needs the task-audio provider.
vi.mock('./inline-track-button', () => ({ InlineTrackButton: () => null }));
HTMLMediaElement.prototype.pause = vi.fn();
HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve()) as unknown as HTMLMediaElement['play'];

beforeEach(() => window.localStorage.clear());

/** Check answers is the shell's control; grade through the same store. */
function SubmitHarness({ children }: { children: React.ReactNode }) {
  const ctx = useTextbookTask()!;
  return (
    <>
      <button type="button" onClick={() => ctx.store.submit()}>
        submit
      </button>
      {children}
    </>
  );
}

async function renderE2(): Promise<BookMeta> {
  const book = (await loadBook('tblt-hsk4'))!;
  const task = findTask(book, 'tblt-hsk4.u06.E.t2')!;
  render(
    <TextbookTaskProvider task={task} book={book}>
      <SubmitHarness>
        <Dictation ids={['b1', 'b2', 'b3']} />
      </SubmitHarness>
    </TextbookTaskProvider>,
  );
  // The provider swaps its store twice after mount: once when hydration passes (persistence
  // becomes available) and once when the async script-variant expansion lands. A field typed
  // into the store that is about to be replaced loses its value, so let both settle first.
  await act(async () => {});
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return book;
}

/** The three dictation fields are single (hidden) real inputs, one per item. */
const fields = () => [...document.querySelectorAll('input')] as HTMLInputElement[];

async function type(index: number, value: string) {
  const field = fields()[index]!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const submit = async () => {
  const button = [...document.querySelectorAll('button')].find(
    (b) => b.textContent === 'submit',
  )! as HTMLButtonElement;
  await act(async () => button.click());
};

/**
 * E ➊/➋ are the one part of the book with no transcript: the recording says the sentence the
 * student must write, so a transcript is the answer key with a play button (SPEC-095 § Transcript).
 * The consequence was that a wrong dictation was marked wrong and the student never learned what
 * had been said — the ➐ review of a dictation is the sentence itself, revealed after checking.
 */
describe('a checked dictation', () => {
  it('shows the sentence a wrong item was meant to be, and nothing for a right one', async () => {
    await renderE2();
    expect(document.body.textContent).not.toContain('review.spell_correct_answer');

    // ① right, ② wrong (它 says 有没有), ③ right.
    await type(0, '这里不能停车。');
    await type(1, '停车场还有车位了？');
    await type(2, '现在车速多少？');
    await submit();

    const reveals = [...document.querySelectorAll('p')].filter((node) =>
      (node.textContent ?? '').startsWith('review.spell_correct_answer'),
    );
    // One reveal, for the wrong item only — the same treatment a typed blank gets.
    expect(fields()).toHaveLength(3);
    expect(reveals.map((node) => node.textContent)).toEqual([
      'review.spell_correct_answer:停车场还有没有车位了？',
    ]);
  });

  it('shows nothing before the answers are checked', async () => {
    await renderE2();
    await type(1, '停车场还有车位了？');
    // Grading is explicit: an unanswered attempt has no verdict to reveal.
    expect(document.body.textContent).not.toContain('review.spell_correct_answer');
  });
});
