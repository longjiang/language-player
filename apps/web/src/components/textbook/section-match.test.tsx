// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';
import { findTask, indexToCircled, loadBook, type BookMeta, type Task } from '@langplayer/textbooks';
import { TextbookTaskProvider, TEXTBOOK_STORAGE_PREFIX, useTextbookTask } from './task-provider';
import { SectionMatch } from './section-match';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: 'zh', name: 'Chinese' } }),
}));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({ getL2: () => ({ display: { translation: true } }) }),
}));
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text }: { text: string }) => <span data-tokenized="">{text}</span>,
}));
vi.mock('./use-text-list-translation', () => ({
  useTextListTranslation: (lines: string[]) => lines.map((line) => `EN:${line}`),
}));

beforeEach(() => window.localStorage.clear());

/** Check answers is the shell's control; these tests grade through the same store. */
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

async function renderC6(): Promise<{ book: BookMeta; task: Task }> {
  const book = await loadBook('tblt-hsk4');
  const task = book && findTask(book, 'tblt-hsk4.u06.C.t6');
  if (!task || !book) throw new Error('task C ➏ did not resolve');
  render(
    <TextbookTaskProvider task={task} book={book}>
      <SubmitHarness>
        <SectionMatch stimulus={task.body[0] as never} />
      </SubmitHarness>
    </TextbookTaskProvider>,
  );
  await act(async () => {});
  return { book, task };
}

const selects = () => [...document.querySelectorAll('select')] as HTMLSelectElement[];

describe('六C ➏: the dialogue analysis', () => {
  it('prints the six parts with their translations, before the dialogue', async () => {
    await renderC6();
    const text = document.body.textContent ?? '';
    for (const part of [
      '向售票员提出要求',
      '售票员给出不同车次的选项',
      '乘客根据情况做出决定：',
      '售票员跟乘客确认车次、座位和价格',
      '乘客提交证件（身份证或护照）',
      '确认支付方式，完成支付',
    ]) {
      expect(text).toContain(part);
    }
    expect(text).toContain('EN:向售票员提出要求');
    // ③'s two printed branches.
    expect(text).toContain('接受售票员的建议');
    expect(text).toContain('返回②');
    // The 想一想 box is on the page too.
    expect(text).toContain('想一想');
  });

  it('gives each of the six runs its own dropdown of the six parts', async () => {
    await renderC6();
    expect(selects()).toHaveLength(6);
    const first = selects()[0]!;
    expect([...first.options].map((o) => o.value)).toEqual([
      '',
      ...[1, 2, 3, 4, 5, 6].map((n) => indexToCircled(n)),
    ]);
    // The label names the part, not only its numeral.
    expect([...first.options][3]!.textContent).toContain('乘客根据情况做出决定');
    // Every dropdown is told apart for a screen reader.
    expect(first.getAttribute('aria-label')).toContain('msg.section_match_pick 1/6');
  });

  it('writes the pick into the run’s blank', async () => {
    const { task } = await renderC6();
    await act(async () => {
      fireEvent.change(selects()[2]!, { target: { value: indexToCircled(3) } });
    });
    const saved = JSON.parse(
      window.localStorage.getItem(TEXTBOOK_STORAGE_PREFIX + task.id) ?? 'null',
    ) as { responses: Record<string, string> } | null;
    expect(saved?.responses.b3).toBe(indexToCircled(3));
  });

  it('marks a wrong tag and reveals the right one once the answers are checked', async () => {
    await renderC6();
    // Tag the first run with ②, which is wrong (it is ①); the rest are right.
    await act(async () => {
      fireEvent.change(selects()[0]!, { target: { value: indexToCircled(2) } });
      selects()
        .slice(1)
        .forEach((select, index) => {
          fireEvent.change(select, { target: { value: indexToCircled(index + 2) } });
        });
    });
    expect(document.body.textContent).not.toContain('review.spell_correct_answer');

    const submit = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === 'submit',
    )!;
    await act(async () => submit.click());

    // The wrong run shows the correct tag beside its dropdown; the right ones stay quiet.
    const reveals = [...document.querySelectorAll('span')].filter(
      (span) => span.textContent === 'review.spell_correct_answer',
    );
    expect(reveals).toHaveLength(1);
    expect(selects()[0]!.className).toContain('border-destructive');
  });
});
