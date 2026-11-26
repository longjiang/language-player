// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';
import {
  findTask,
  loadBook,
  pictureSetsIn,
  type BookMeta,
  type Task,
} from '@langplayer/textbooks';
import { TextbookTaskProvider } from './task-provider';
import { TaskShell, TaskStimulus } from './task-shell';
import { PictureSet } from './picture-set';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: null, status: 'unauthenticated' }),
}));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: 'zh', name: 'Chinese' } }),
}));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({ getL2: () => ({ display: { translation: false } }) }),
}));
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text }: { text: string }) => <span data-tokenized="">{text}</span>,
}));
// jsdom has no media stack; a task with a recording pauses it on unmount.
HTMLMediaElement.prototype.pause = vi.fn();
HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve()) as unknown as HTMLMediaElement['play'];

beforeEach(() => window.localStorage.clear());

async function renderStimulus(taskId: string): Promise<{ book: BookMeta; task: Task }> {
  const book = await loadBook('tblt-hsk4');
  const task = book && findTask(book, taskId);
  if (!book || !task) throw new Error(`task ${taskId} did not resolve`);
  render(
    <TextbookTaskProvider task={task} book={book}>
      <TaskShell>
        <TaskStimulus />
      </TaskShell>
    </TextbookTaskProvider>,
  );
  await act(async () => {});
  return { book, task };
}

const dialog = () => document.querySelector('[role="dialog"]');
const dialogLabels = () =>
  [...(dialog()?.querySelectorAll('button[aria-label]') ?? [])].map((b) =>
    b.getAttribute('aria-label'),
  );
/** The blank cells that open the picture choices (`PictureBlankCell`'s empty label). */
const pictureBlanks = () =>
  [...document.querySelectorAll('button[aria-label]')].filter(
    (b) => b.getAttribute('aria-label') === 'label.pick_illustration',
  );

/**
 * C ➊ asks the student to listen and pick the most suitable picture.
 *
 * The pictures are the answer options, so they belong at the blank that is being answered —
 * in its dialog — and not in a grid above or below the task as well. The same list twice was
 * what the old bank was (SPEC-095 § Picture choices).
 */
describe('a picture set a blank answers from', () => {
  it('prints none of its pictures on the task page', async () => {
    await renderStimulus('tblt-hsk4.u06.C.t1');

    // Not one picture on the page: the four options are not a grid under the blanks.
    expect(document.querySelectorAll('img')).toHaveLength(0);
    // The numbered questions are still here — ① is the worked example, ②–④ are answerable.
    expect(pictureBlanks()).toHaveLength(3);
  });

  it('offers the set in the dialog at the blank instead', async () => {
    await renderStimulus('tblt-hsk4.u06.C.t1');
    expect(dialog()).toBeNull();

    await act(async () => (pictureBlanks()[0] as HTMLElement).click());

    expect(dialog()).not.toBeNull();
    expect(dialogLabels().filter((label) => /^[A-D]\. /.test(label ?? ''))).toEqual([
      'A. 乘客正在乘坐高铁',
      'B. 乘客用护照通过检票口',
      'C. 乘务员要旅客出示身份证',
      'D. 西安去南京，需要在郑州换乘',
    ]);
  });
});

/**
 * E ➊/➋ print their vocabulary and then ask the student to write it as dictation.
 *
 * No blank answers from that set, so there is nothing to pick and no dialog: it is the
 * workbook's reference grid. The captions stay tokenized so a word can be looked up.
 */
describe('a picture set no blank answers from', () => {
  it('prints as a reference grid with no pick control and no selection hint', async () => {
    const book = await loadBook('tblt-hsk4');
    const task = book && findTask(book, 'tblt-hsk4.u06.E.t1');
    if (!book || !task) throw new Error('E ➊ did not resolve');
    const set = pictureSetsIn(task).get('vocab');
    if (!set) throw new Error('E ➊ has no vocab set');

    render(<PictureSet set={set} />);

    const grid = document.querySelector('ul')!;
    expect(grid.querySelectorAll('button')).toHaveLength(0);
    expect(grid.textContent).not.toContain('msg.please_select_option');
    // The words are still there to learn, and their pictures with them.
    expect(grid.textContent).toContain('转机');
    expect(grid.querySelectorAll('img')).toHaveLength(set.items.length);
  });
});
