// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import {
  findTask,
  loadBook,
  type BookMeta,
  type MockAppStimulus,
  type Task,
} from '@langplayer/textbooks';
import { TextbookTaskProvider, useTextbookTask } from './task-provider';
import { MockAppFrame } from './mock-app-frame';

/**
 * `t` echoes the key, and appends a `{number}` placeholder so the header and the
 * paginator — both of which are the same key with different numbers — are assertable.
 */
vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string, vars?: Record<string, unknown>) =>
    vars && 'number' in vars ? `${key} ${vars.number}` : key,
}));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: 'zh', name: 'Chinese' } }),
}));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({ getL2: () => ({ display: { translation: false } }) }),
}));
// jsdom has no matchMedia; every case here is the wide container unless it says so.
let wide = true;
vi.mock('@/hooks/use-media-query', () => ({ useMediaQuery: () => wide }));
// The prompts are L2 text and go through the same tokenizer as everything else.
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text }: { text: string }) => <span data-tokenized="">{text}</span>,
}));
// Translation is its own hook's business; here it is a stand-in we can switch on.
const translationState = vi.hoisted(() => ({ value: null as string | null }));
vi.mock('./use-instruction-translation', () => ({
  useInstructionTranslation: () => translationState.value,
}));
const toastSuccess = vi.fn();
const toastError = vi.fn();
vi.mock('sonner', () => ({
  toast: {
    success: (m: string) => toastSuccess(m),
    error: (m: string) => toastError(m),
  },
}));

/** The task store, so a test can see what a selection wrote and what All Done! graded. */
let store: any;
function StoreProbe() {
  store = useTextbookTask()!.store;
  return null;
}

async function b4(): Promise<{ book: BookMeta; task: Task; stimulus: MockAppStimulus }> {
  const book = await loadBook('tblt-hsk4');
  const found = book && findTask(book, 'tblt-hsk4.u06.B.t4');
  if (!book || !found) throw new Error('task B did not resolve');
  const stimulus = found.body.find((s): s is MockAppStimulus => s.kind === 'mockApp')!;
  return { book, task: found, stimulus };
}

function tree(book: BookMeta, task: Task, stimulus: MockAppStimulus) {
  return (
    <TextbookTaskProvider task={task} book={book}>
      <StoreProbe />
      <MockAppFrame stimulus={stimulus} />
    </TextbookTaskProvider>
  );
}

async function click(el: Element) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

const panel = () => document.querySelector('[role="dialog"]');
const header = () => panel()?.textContent ?? '';
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes(label));
const named = (label: string) => document.querySelector(`button[aria-label="${label}"]`);
const checkButton = () => button('action.check_answer') as HTMLButtonElement;
const nextButton = () => button('action.next') as HTMLButtonElement;
const paginatorNext = () => named('action.next') as HTMLButtonElement;
const paginatorPrev = () => named('action.previous') as HTMLButtonElement;

async function open(book: BookMeta, task: Task, stimulus: MockAppStimulus) {
  const view = render(tree(book, task, stimulus));
  await act(async () => {});
  await click(button('action.launch_mini_app')!);
  return view;
}

/** The app's own message, as the frame posts it. */
function fromApp(type: string, payload: Record<string, unknown> = {}) {
  const el = document.querySelector('iframe')!;
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { v: 1, type, payload },
        source: el.contentWindow as unknown as Window,
      }),
    );
  });
}

/** Selecting in the app: the host is told what is ticked, and writes it into the blank. */
function select(goalId: string, picks: string[]) {
  fromApp('selection', { goalId, picks });
}

const PROMPTS = [
  '选择最快的车次。',
  '选择最便宜的车次。',
  '选择所有“复兴号”车次。（提示：注意“复兴号”标志）',
  '选择票已经卖完了（售罄）的车次。',
  '选择所有有商务座票的车次（不包括候补）。',
  '选择所有现在有卧铺票的车次（一等卧、二等卧、硬卧、软卧等，不包括候补）。',
];

/** The example's content note, authored on the goal — see lesson-b.ts. */
const EXAMPLE_NOTE =
  'Since “G49” takes only 4 hours 17 minutes, it is the fastest option available, so it is the only correct choice.';

/** Answer every task correctly up to (not including) the last one. */
async function answerFirstFive() {
  const firstFive: [string, string[]][] = [
    ['fastest', ['G49']],
    ['cheapest', ['K1275']],
    ['fuxing', ['G875', 'G49', 'D17', 'D11']],
    ['sold-out', ['Z281']],
    ['business', ['G871', 'G875']],
  ];
  for (const [goalId, picks] of firstFive) {
    select(goalId, picks);
    await click(checkButton());
    await click(nextButton());
  }
}

beforeEach(() => {
  toastSuccess.mockClear();
  toastError.mockClear();
  translationState.value = null;
  wide = true;
});

describe('the launch button', () => {
  it('is what the task page shows, in place of the app', async () => {
    const { book, task, stimulus } = await b4();
    render(tree(book, task, stimulus));
    await act(async () => {});

    expect(button('action.launch_mini_app')).toBeTruthy();
    expect(document.querySelector('iframe')).toBeNull();
    expect(document.body.textContent).not.toContain('选择最便宜的车次');
  });

  it('is in the server HTML without the frame, which cannot be', async () => {
    const { book, task, stimulus } = await b4();
    const html = renderToString(tree(book, task, stimulus));

    expect(html).toContain('action.launch_mini_app');
    expect(html).not.toContain('<iframe');
  });
});

describe('the panel', () => {
  it('puts the paginator above the prompt, and the controls under it', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);

    const close = named('action.close')!;
    const frame = document.querySelector('iframe')!;
    const title = panel()!.querySelector('h2')!;

    // Document order is the layout: close, app, then the paginator heading the task, the
    // prompt, and the controls.
    expect(close.compareDocumentPosition(frame) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      frame.compareDocumentPosition(paginatorNext()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      paginatorNext().compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(title.compareDocumentPosition(checkButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The top bar has no rule under it any more — it separates nothing.
    expect((panel()!.firstElementChild as HTMLElement).className).not.toContain('border-b');

    // One label names the task, the paginator's; the top bar is just the close control.
    expect(header().match(/label\.task_number/g)).toHaveLength(1);
    expect(header()).toContain('label.task_number 1/6 (label.example)');
    expect(header()).toContain(PROMPTS[0]);
    expect(header()).not.toContain('例：');
  });

  it('translates the prompt under it when translation is on', async () => {
    translationState.value = 'Choose the fastest train.';
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);

    expect(header()).toContain('Choose the fastest train.');
    const translation = [...panel()!.querySelectorAll('p')].find((p) =>
      p.textContent?.includes('Choose the fastest train'),
    )!;
    const title = panel()!.querySelector('h2')!;
    expect(title.compareDocumentPosition(translation) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows no translation when the setting is off', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);

    expect(header()).not.toContain('Choose the fastest train');
  });
});

describe('the worked example', () => {
  it('is a demonstration: prefilled, done from the start, and explained', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);

    // Its answer is in the store before anything is selected, and that is the state the
    // panel reports to the app on open.
    expect(store.getValue('b1')).toBe('G49');
    // Done from the get-go: Next is already available, and the paginator carries the tick.
    expect(nextButton().disabled).toBe(false);
    expect(header()).toContain('label.completed');
    // The prefilled sentence is UI copy, the reason is the content's own note.
    expect(header()).toContain('msg.mock_app_example_prefilled');
    expect(header()).toContain(EXAMPLE_NOTE);
  });

  it('withholds the hint, which would point at the selected row', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);

    expect(button('action.hint')).toBeUndefined();

    // The other tasks still have one.
    await click(nextButton());
    expect(button('action.hint')).toBeTruthy();
  });

  it('is restored to the app as the prefilled answer', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);

    const sent: any[] = [];
    const el = document.querySelector('iframe')!;
    (el.contentWindow as unknown as { postMessage: (m: unknown) => void }).postMessage = (m) =>
      sent.push(m);

    // Leave the example and come back to it: the prefilled answer is what the app must draw.
    await click(nextButton());
    await click(paginatorPrev());
    const focus = sent.filter((m) => m && m.type === 'focus');
    expect(focus.at(-1).payload).toEqual({ goalId: 'fastest', picks: ['G49'] });
  });

  it('has Check answer available, and it says Correct', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);

    expect(checkButton().disabled).toBe(false);
    await click(checkButton());

    expect(toastSuccess).toHaveBeenCalledWith('review.answer_correct');
    expect(toastError).not.toHaveBeenCalled();
    expect(checkButton().disabled).toBe(true);
  });
});

/**
 * Checking is the interaction: the selection *is* the answer, the content grades it, and
 * the button disables until the selection is edited — the shell's Check answers contract.
 */
describe('checking one task', () => {
  /** Task 2 is a performed task; the example (Task 1) arrives correct. */
  async function ontoTaskTwo(book: BookMeta, task: Task, stimulus: MockAppStimulus) {
    await open(book, task, stimulus);
    await click(nextButton());
    expect(header()).toContain(PROMPTS[1]);
  }

  it('toasts Incorrect when nothing is selected, and disables', async () => {
    const { book, task, stimulus } = await b4();
    await ontoTaskTwo(book, task, stimulus);

    await click(checkButton());

    expect(toastError).toHaveBeenCalledWith('review.answer_incorrect');
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(checkButton()).toBeTruthy();
    expect(checkButton().disabled).toBe(true);
    expect(nextButton().disabled).toBe(true);
  });

  it('toasts Incorrect for a selection the task does not name', async () => {
    const { book, task, stimulus } = await b4();
    await ontoTaskTwo(book, task, stimulus);

    // D11 is a real train and a real selection — just not the cheapest one.
    select('cheapest', ['D11']);
    await click(checkButton());

    expect(toastError).toHaveBeenCalledWith('review.answer_incorrect');
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('writes the selection into the blank, and clears it on unselect', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);

    select('fastest', ['G49', 'D17']);
    expect(store.getValue('b1')).toBe('G49'); // ① is `given`: pre-filled and not writable

    // ② is a real blank, so a selection and its removal are both visible there.
    select('cheapest', ['K1275', 'D11']);
    expect(store.getValue('b2')).toBe('K1275、D11');
    select('cheapest', ['D11']);
    expect(store.getValue('b2')).toBe('D11');
    select('cheapest', []);
    expect(store.getValue('b2')).toBe('');
  });

  it('toasts Correct, disables Check answer and enables Next', async () => {
    const { book, task, stimulus } = await b4();
    await ontoTaskTwo(book, task, stimulus);

    select('cheapest', ['K1275']);
    expect(checkButton().disabled).toBe(false);
    expect(nextButton().disabled).toBe(true);

    await click(checkButton());

    expect(toastSuccess).toHaveBeenCalledWith('review.answer_correct');
    expect(toastError).not.toHaveBeenCalled();
    expect(checkButton().disabled).toBe(true);
    expect(nextButton().disabled).toBe(false);
    expect(header()).toContain('label.completed');
  });

  it('re-arms Check answer, and unticks the task, when the selection changes', async () => {
    const { book, task, stimulus } = await b4();
    await ontoTaskTwo(book, task, stimulus);

    select('cheapest', ['K1275']);
    await click(checkButton());
    expect(checkButton().disabled).toBe(true);

    select('cheapest', ['D11']);
    expect(checkButton().disabled).toBe(false);
    expect(nextButton().disabled).toBe(true);
    expect(header()).not.toContain('label.completed');
  });

  it('takes a set task only as a whole set', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);

    await click(nextButton()); // 1 → 2
    select('cheapest', ['K1275']);
    await click(checkButton());
    await click(nextButton()); // 2 → 3
    expect(header()).toContain(PROMPTS[2]);

    select('fuxing', ['G875', 'G49']);
    await click(checkButton());
    expect(toastError).toHaveBeenCalledWith('review.answer_incorrect');

    toastError.mockClear();
    select('fuxing', ['G875', 'G49', 'D17', 'D11']);
    await click(checkButton());
    expect(toastError).not.toHaveBeenCalled();
    expect(nextButton().disabled).toBe(false);
  });
});

describe('telling the app which task it is on', () => {
  /** The host's own messages to the frame, which is where `focus` goes. */
  function captureFocus() {
    const el = document.querySelector('iframe')!;
    const sent: any[] = [];
    (el.contentWindow as unknown as { postMessage: (m: unknown) => void }).postMessage = (m) =>
      sent.push(m);
    return sent;
  }

  it('carries the example’s prefilled answer back to it', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);

    await click(nextButton());
    select('cheapest', ['K1275']);

    const sent = captureFocus();
    await click(paginatorPrev());
    const focus = sent.filter((m) => m && m.type === 'focus');

    expect(focus.length).toBeGreaterThan(0);
    // ① is a `given` worked example: it is demonstrated, so coming back to it restores
    // the prefilled answer rather than starting empty.
    expect(focus.at(-1).payload).toEqual({ goalId: 'fastest', picks: ['G49'] });
  });

  it('hands back what was answered for a task the student returns to', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);

    await click(nextButton());
    select('cheapest', ['K1275']);
    await click(checkButton());
    await click(nextButton());

    const sent = captureFocus();
    await click(paginatorPrev());
    const focus = sent.filter((m) => m && m.type === 'focus');

    expect(focus.at(-1).payload).toEqual({ goalId: 'cheapest', picks: ['K1275'] });
  });
});

describe('the paginator', () => {
  it('moves forward a task at a time, and back again', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);

    // The example is done, so the way forward is open without checking it. Its label says
    // it is the example; no other task's does.
    expect(header()).toContain('label.task_number 1/6 (label.example)');
    await click(paginatorNext());
    expect(header()).toContain(PROMPTS[1]);
    expect(header()).toContain('label.task_number 2/6');
    expect(header()).not.toContain('label.example');
    expect(checkButton()).toBeTruthy();

    await click(paginatorPrev());
    expect(header()).toContain(PROMPTS[0]);
  });

  it('waits for the current task before moving forward', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);
    await click(paginatorNext()); // onto 2, which is not done

    expect(paginatorNext().disabled).toBe(true);
    select('cheapest', ['K1275']);
    await click(checkButton());
    expect(paginatorNext().disabled).toBe(false);
  });

  it('re-arms Check answer when a done task is revisited', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);

    await click(checkButton());
    expect(checkButton().disabled).toBe(true);

    await click(paginatorNext());
    await click(paginatorPrev());

    expect(checkButton().disabled).toBe(false);
    expect(header()).toContain('label.completed');
  });
});

describe('the last task', () => {
  it('offers All Done! in place of Next, and it grades the task', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);

    await answerFirstFive();
    expect(header()).toContain(PROMPTS[5]);
    expect(checkButton()).toBeTruthy();
    expect(button('action.next')).toBeUndefined();
    expect(button('msg.all_done')).toBeTruthy();
    // All Done! waits for the last task to be done.
    expect((button('msg.all_done') as HTMLButtonElement).disabled).toBe(true);

    select('sleeper', ['D17', 'D11']);
    await click(checkButton());
    expect((button('msg.all_done') as HTMLButtonElement).disabled).toBe(false);

    await click(button('msg.all_done')!);

    // The whole task is graded and the attempt recorded: that is what marks it complete.
    expect(store.isSubmitted()).toBe(true);
    expect(store.getResult()?.complete).toBe(true);
    expect(store.getResult()?.correctCount).toBe(5);
    expect(header()).toBe('');
  });

  it('does not offer All Done! on an earlier task', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);

    expect(button('msg.all_done')).toBeUndefined();
    expect(button('action.next')).toBeTruthy();
  });
});

describe('the toolbar', () => {
  it('names the icon-only dictionary toggle, and labels Hint', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);
    await click(nextButton()); // off the example, which withholds its hint

    const dictionary = named('label.enable_popup_dictionary')!;
    expect(dictionary.querySelector('svg')).toBeTruthy();
    expect(dictionary.textContent).toBe('');

    const hint = button('action.hint')!;
    expect(hint.querySelector('svg')).toBeTruthy();
    expect(hint.textContent).toBe('action.hint');
  });
});

describe('help mode', () => {
  it('heads the app with a banner while it is on, and the banner turns it off', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);

    expect(header()).not.toContain('msg.popup_dictionary_enabled');

    await click(named('label.enable_popup_dictionary')!);
    expect(header()).toContain('msg.popup_dictionary_enabled');

    // The banner is inside the app frame, above the app it annotates.
    const frame = document.querySelector('iframe')!;
    const banner = [...panel()!.querySelectorAll('span')].find(
      (span) => span.textContent === 'msg.popup_dictionary_enabled',
    )!;
    expect(banner.parentElement!.parentElement!.contains(frame)).toBe(true);
    expect(
      banner.compareDocumentPosition(frame) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Its close control is the second `action.close`; the panel's own is the first.
    const closes = [...document.querySelectorAll('button[aria-label="action.close"]')];
    expect(closes).toHaveLength(2);
    await click(closes[1]!);

    expect(header()).not.toContain('msg.popup_dictionary_enabled');
    expect(named('label.enable_popup_dictionary')!.getAttribute('aria-pressed')).toBe('false');
  });
});

describe('the container', () => {
  it('is a bottom sheet on a narrow screen', async () => {
    const { book, task, stimulus } = await b4();
    wide = false;
    try {
      await open(book, task, stimulus);
      const el = panel()!;
      expect(el.className).toContain('bottom-0');
      expect(el.className).not.toContain('-translate-y-1/2');
    } finally {
      wide = true;
    }
  });

  it('keeps the student where they were when it is reopened', async () => {
    const { book, task, stimulus } = await b4();
    await open(book, task, stimulus);

    await click(nextButton());
    select('cheapest', ['K1275']);
    expect(header()).toContain(PROMPTS[1]);

    await click(named('action.close')!);
    await click(button('action.launch_mini_app')!);

    expect(header()).toContain(PROMPTS[1]);
    // The reopened task arrives holding what was answered for it.
    expect(store.getValue('b2')).toBe('K1275');
  });
});
