// @vitest-environment jsdom
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { findTask, loadBook, type BookMeta, type RecallStimulus } from '@langplayer/textbooks';
import { TextbookTaskProvider, TEXTBOOK_STORAGE_PREFIX } from './task-provider';
import { RecallCard } from './recall-card';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: 'zh', name: 'Chinese' } }),
}));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({ getL2: () => ({ display: { translation: true } }) }),
}));
vi.mock('./use-instruction-translation', () => ({
  useInstructionTranslation: (text: string) => (text ? `EN:${text}` : null),
}));
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text }: { text: string }) => <span data-tokenized="">{text}</span>,
}));

beforeEach(() => window.localStorage.clear());

const D6 = 'tblt-hsk4.u06.D.t6';

/** Seed D ➏'s saved state at the book's current version unless told otherwise. */
function seedD6(book: BookMeta, responses: Record<string, string>, contentVersion = book.contentVersion) {
  window.localStorage.setItem(
    TEXTBOOK_STORAGE_PREFIX + D6,
    JSON.stringify({ taskId: D6, contentVersion, responses, attempt: null }),
  );
}

async function renderD7(): Promise<RecallStimulus> {
  const book = await loadBook('tblt-hsk4');
  const task = book && findTask(book, 'tblt-hsk4.u06.D.t7');
  if (!book || !task) throw new Error('task D ➐ did not resolve');
  const recall = task.body.find((s): s is RecallStimulus => s.kind === 'recall')!;
  render(
    <TextbookTaskProvider task={task} book={book}>
      <RecallCard stimulus={recall} />
    </TextbookTaskProvider>,
  );
  await act(async () => {});
  return recall;
}

const headings = () => [...document.querySelectorAll('h4')].map((h) => h.textContent);

describe("D ➐'s recall", () => {
  it('shows ➏’s headings and notes as the same note-card grid', async () => {
    const book = (await loadBook('tblt-hsk4'))!;
    seedD6(book, {
      h1: '我的路线',
      b1: '地铁有很多条',
      h2: '',
      b2: '可以用支付宝',
      h3: '站台',
      b3: '看方向',
      h4: '时刻',
      b4: '到10点',
      h5: '其它',
      b5: '',
    });
    await renderD7();

    // The student's headings are read back; a blank one keeps its 【_______】 placeholder.
    expect(headings()).toEqual([
      '【我的路线】',
      '【_______】',
      '【站台】',
      '【时刻】',
      '【其它】',
    ]);
    expect(document.body.textContent).toContain('地铁有很多条');
    expect(document.body.textContent).toContain('可以用支付宝');
    // An empty note keeps the "none" placeholder.
    expect(document.body.textContent).toContain('label.none');
  });

  it('titles the card in tokenized L2, with its translation underneath', async () => {
    const book = (await loadBook('tblt-hsk4'))!;
    seedD6(book, {});
    const recall = await renderD7();

    expect(document.body.textContent).toContain(recall.title!);
    expect(document.body.textContent).toContain(`EN:${recall.title!}`);
    // The title itself goes through the tokenizer, like every other L2 line.
    expect([...document.querySelectorAll('[data-tokenized]')].map((n) => n.textContent)).toContain(
      recall.title!,
    );
  });

  it('shows state saved under a compatible content version', async () => {
    // 5 only added lesson C's ➎–➐, so a draft saved under 4 still describes the same blanks.
    // The recall has to adopt it or ➐ reads empty on a device that saved before the update
    // (ADR-0057).
    const book = (await loadBook('tblt-hsk4'))!;
    seedD6(book, { h1: '我的路线', b1: '地铁有很多条' }, 4);
    await renderD7();

    expect(document.body.textContent).toContain('地铁有很多条');
    expect(document.body.textContent).toContain('【我的路线】');
  });

  it('does not show state saved against a re-authored task', async () => {
    const book = (await loadBook('tblt-hsk4'))!;
    // 3 is not in the compatibility group: it stands in for a task whose blanks changed.
    seedD6(book, { h1: '我的路线', b1: '地铁有很多条' }, 3);
    await renderD7();

    // The source task's store discards that state (ADR-0044), so the recall must too.
    expect(document.body.textContent).not.toContain('地铁有很多条');
    expect(headings()).toEqual(['【_______】', '【_______】', '【_______】', '【_______】', '【_______】']);
  });
});
