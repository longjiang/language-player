// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import { findTask, loadBook, type BookMeta, type Task } from '@langplayer/textbooks';
import { TextbookTaskProvider } from './task-provider';
import { PatternNotes } from './pattern-notes';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: 'zh', name: 'Chinese' } }),
}));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({ getL2: () => ({ display: { translation: true } }) }),
}));
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text, formats }: { text: string; formats?: unknown[] }) => (
    <span data-tokenized="" data-formats={JSON.stringify(formats ?? [])}>
      {text}
    </span>
  ),
}));

/**
 * What the translation hook was asked to translate. The whole point of C ➎ is that only the
 * explanations are translated — the printed example exchanges are the language being taught —
 * so the assertion is about the *input list*, not just the output.
 */
const translatedInputs: string[][] = [];
vi.mock('./use-text-list-translation', () => ({
  useTextListTranslation: (lines: string[]) => {
    translatedInputs.push(lines);
    return lines.map((line) => `EN:${line}`);
  },
}));

beforeEach(() => {
  window.localStorage.clear();
  translatedInputs.length = 0;
});

async function renderC5(): Promise<{ book: BookMeta; task: Task }> {
  const book = await loadBook('tblt-hsk4');
  const task = book && findTask(book, 'tblt-hsk4.u06.C.t5');
  if (!task || !book) throw new Error('task C ➎ did not resolve');
  render(
    <TextbookTaskProvider task={task} book={book}>
      <PatternNotes stimulus={task.body[0] as never} />
    </TextbookTaskProvider>,
  );
  return { book, task };
}

describe('六C ➎: the usage notes page', () => {
  it('prints the three explanations, with their **…** markers stripped', async () => {
    await renderC5();
    const text = document.body.textContent ?? '';
    expect(text).toContain('在根据新的情况做出判断的时候');
    expect(text).toContain('给对方提出建议');
    expect(text).toContain('在调查信息、需要对方等待时');
    expect(text).not.toContain('**');
  });

  it('sets the key phrase in bold through TokenizedText’s format ranges', async () => {
    await renderC5();
    const rendered = [...document.querySelectorAll('[data-tokenized]')];
    const formats = rendered.flatMap((node) =>
      JSON.parse(node.getAttribute('data-formats') ?? '[]') as { type: string }[],
    );
    // Three notes, four bold spans between them (那/就/那就……吧, 要不, and three waiting
    // phrases — the third note's three spans are what makes this more than one per note).
    expect(formats.filter((f) => f.type === 'bold').length).toBeGreaterThanOrEqual(3);
  });

  it('translates the explanations and never the examples', async () => {
    await renderC5();
    const text = document.body.textContent ?? '';

    // Explanations: L2 + the machine translation underneath.
    expect(text).toContain('EN:（1）在根据新的情况做出判断的时候，可以用那/就/那就……吧：');

    // Examples: printed, tokenized, and never handed to the translator.
    expect(text).toContain('那就下班车吧。');
    expect(text).not.toContain('EN:那就下班车吧。');
    const inputs = translatedInputs.at(-1) ?? [];
    expect(inputs.some((line) => line.includes('那就下班车吧'))).toBe(false);
    expect(inputs.some((line) => line.includes('我看一下……2点56商务座503'))).toBe(false);
  });

  it('makes one translation request for the whole page', async () => {
    await renderC5();
    expect(translatedInputs).toHaveLength(1);
    expect(translatedInputs[0]).toHaveLength(3);
  });

  it('asks nothing: no input, no button', async () => {
    await renderC5();
    expect(document.querySelectorAll('input, textarea, select, button')).toHaveLength(0);
  });
});
