// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { findTask, loadBook, type ImageMapStimulus } from '@langplayer/textbooks';
import { TextbookTaskProvider } from './task-provider';
import { ImageMap } from './image-map';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: 'zh', name: 'Chinese' } }),
}));
// The labels are L2 text and go through the same tokenizer as everything else; the test is
// about placement, so the tokens are replaced by their text.
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text }: { text: string }) => <span data-tokenized="">{text}</span>,
}));

/** A ➊'s map: transparent, drawn without names, with one leader line per city. */
describe("the image map's labels", () => {
  it('prints each pin’s tokenized name and blank, right-aligned at the line’s end', async () => {
    const book = await loadBook('tblt-hsk4');
    const task = book && findTask(book, 'tblt-hsk4.u06.A.t1');
    if (!task || !book) throw new Error('task A ➊ did not resolve');
    const map = task.body.find((s): s is ImageMapStimulus => s.kind === 'imageMap')!;

    const { container } = render(
      <TextbookTaskProvider task={task} book={book}>
        <ImageMap map={map} />
      </TextbookTaskProvider>,
    );

    // The map image is the transparent, dot-only drawing: no names, no leader lines.
    expect(container.querySelector('img')?.getAttribute('src')).toContain('a1-map-v3.png');

    const labels = [...container.querySelectorAll('[data-tokenized]')].map((n) => n.textContent);
    expect(labels).toEqual([
      '吐鲁番',
      '哈尔滨',
      '西安',
      '北京',
      '苏州',
      '上海',
      '杭州',
      '拉萨',
      '成都',
      '桂林',
    ]);

    // Ten labels, ten blanks: the nine choose cells show `?`, and 西安's given cell shows
    // the prefilled A (it is no longer printed on the map).
    const buttons = [...container.querySelectorAll('button')];
    expect(buttons.filter((b) => b.textContent === '?')).toHaveLength(9);
    expect(buttons.filter((b) => b.textContent === 'A')).toHaveLength(1);

    // Each label and its blank sit in one absolutely positioned group beside the dot:
    // 吐鲁番 is above its dot, 北京 to the right of its own.
    const groupFor = (label: string) => {
      const text = [...container.querySelectorAll('[data-tokenized]')].find(
        (n) => n.textContent === label,
      )!;
      return text.parentElement!.parentElement! as HTMLElement;
    };
    const first = groupFor('吐鲁番');
    expect(first.className).toContain('absolute');
    expect(first.style.left).toBe('27.67%');
    expect(first.dataset.placement).toBe('above');
    expect(first.querySelector('button')).not.toBeNull();
    expect(groupFor('北京').dataset.placement).toBe('right');
    expect(groupFor('杭州').dataset.placement).toBe('below');
  });
});
