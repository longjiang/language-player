// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import {
  TBLT_HSK4_FOCUS_ON_FORM_INSTRUCTION,
  type FocusOnFormPoint,
} from '@langplayer/textbooks';
import { FocusOnFormSection } from './focus-on-form';

/** The display setting the section reads; `vi.hoisted` because the mock factory is hoisted. */
const state = vi.hoisted(() => ({ translationOn: false }));

/**
 * The Focus on Form chip and its dialog (SPEC-121).
 *
 * The row is fetched per id, so `fetch` is the seam: each test serves the rows it needs and
 * everything else 404s, which is also how the "no such point" case is exercised.
 */
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en', name: 'English' }, l2: { code: 'zh', name: 'Chinese' } }),
}));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({
    getL2: () => ({ display: { translation: state.translationOn } }),
  }),
}));
// The real component tokenizes through the backend; the tests are about the chip, so the
// text is rendered as-is.
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text }: { text: string }) => <span data-tokenized="">{text}</span>,
}));
// The dictionary panel is SPEC-119's, unchanged and covered there; a chip must not mount it
// here (the mocked lookup returns no entry, so it would not render anyway).
vi.mock('@/lib/translate', () => ({
  translateText: async (text: string) => `translated:${text}`,
}));
vi.mock('@/components/dictionary-entry-tabs', () => ({
  DictionaryEntryTabs: () => <div data-testid="dictionary-tabs" />,
}));
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: null, status: 'unauthenticated' }) }));

const LECTURE = 'https://chinesezerotohero.teachable.com/courses/299571/lectures/1';

function row(over: Record<string, unknown> = {}) {
  return {
    id: '328',
    parent_id: '328',
    hsk_2025_level: 4,
    split_policy: 'single',
    grammar_point: '不管……，都/也……',
    title: '条件复句 不管……，都/也……',
    source_grammar_point: '不管……，都/也……',
    qualifier: '',
    category_1: '复句',
    category_2: '条件复句',
    category_3: '',
    examples: '不管在什么地方，说话、办事都要有礼貌。\n不管别人怎么说，我也不会改变主意。',
    '2010_code': '4.11.3',
    '2010_structure': '不管……，都/也……',
    '2010_structure_english': 'no matter …',
    '2010_wildcard': '',
    '2010_review': '',
    '2010_example': '',
    '2010_example_english': '',
    '2010_lecture_url': '',
    scorer_status: 'matched',
    match_source: 'auto',
    matched_bank_id: '290',
    ...over,
  };
}

const ITEMS: Record<string, ReturnType<typeof row>> = {
  '328': row(),
  '262.03': row({
    id: '262.03',
    parent_id: '262',
    grammar_point: '按照',
    title: '引出凭借、依据 按照',
    examples: '按照北方人的习惯，过年一般要吃饺子。',
    '2010_lecture_url': LECTURE,
  }),
};

beforeEach(() => {
  state.translationOn = false;
  vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const match = /\/grammar\/items\/([^/?]+)/.exec(url);
    if (match) {
      const item = ITEMS[decodeURIComponent(match[1]!)];
      return item
        ? new Response(JSON.stringify(item), { status: 200 })
        : new Response(JSON.stringify({ error: 'nope' }), { status: 404 });
    }
    if (url.includes('/translate_array')) {
      const body = JSON.parse(String((init as RequestInit | undefined)?.body ?? '{}')) as {
        texts?: string[];
      };
      const texts = body.texts ?? [];
      return new Response(
        JSON.stringify({ translated_texts: texts.map((text) => `translated:${text}`) }),
        { status: 200 },
      );
    }
    if (url.includes('/dictionary/lookup')) {
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  }));
});

afterEach(cleanup);

const points: FocusOnFormPoint[] = [{ grammarPointId: '328' }];

describe('FocusOnFormSection (SPEC-121)', () => {
  it('prints the section instruction in L2, tokenized', async () => {
    render(<FocusOnFormSection points={points} />);
    const instruction = await screen.findByText(TBLT_HSK4_FOCUS_ON_FORM_INSTRUCTION);
    // Tokenized, like every other L2 line in a task.
    expect(instruction.getAttribute('data-tokenized')).toBe('');
  });

  it('adds the instruction translation only when the display setting is on', async () => {
    // Off first: the L2 line is the content, the L1 line is support.
    const off = render(<FocusOnFormSection points={points} />);
    await screen.findByText(TBLT_HSK4_FOCUS_ON_FORM_INSTRUCTION);
    expect(screen.queryByText(`translated:${TBLT_HSK4_FOCUS_ON_FORM_INSTRUCTION}`)).toBeNull();
    off.unmount();

    state.translationOn = true;
    render(<FocusOnFormSection points={points} />);
    await waitFor(() =>
      expect(
        screen.getByText(`translated:${TBLT_HSK4_FOCUS_ON_FORM_INSTRUCTION}`),
      ).toBeTruthy(),
    );
  });

  it('renders nothing when the task declares no points', () => {
    const { container } = render(<FocusOnFormSection points={[]} />);
    expect(container.innerHTML).toBe('');
  });

  it('shows the tokenized title, its translation and the first syllabus example', async () => {
    render(<FocusOnFormSection points={points} />);
    await screen.findByText('条件复句 不管……，都/也……');
    expect(screen.getByText('不管在什么地方，说话、办事都要有礼貌。')).toBeTruthy();
    // Only the first sentence: the chip is a pointer, not the example list.
    expect(screen.queryByText('不管别人怎么说，我也不会改变主意。')).toBeNull();
    await waitFor(() =>
      expect(screen.getByText('translated:条件复句 不管……，都/也……')).toBeTruthy(),
    );
  });

  it('prefers the task’s own sentence over the syllabus example', async () => {
    render(
      <FocusOnFormSection
        points={[{ grammarPointId: '328', examples: ['不管东京还是大阪，都能直达。'] }]}
      />,
    );
    await screen.findByText('不管东京还是大阪，都能直达。');
    expect(screen.queryByText('不管在什么地方，说话、办事都要有礼貌。')).toBeNull();
  });

  it('renders a text icon (not a link) when the point has no lecture', async () => {
    render(<FocusOnFormSection points={points} />);
    await screen.findByText('条件复句 不管……，都/也……');
    expect(document.querySelector('a[href*="teachable"]')).toBeNull();
  });

  it('renders the lecture as a link beside the chip content when there is one', async () => {
    render(<FocusOnFormSection points={[{ grammarPointId: '262.03' }]} />);
    await screen.findByText('引出凭借、依据 按照');
    const link = document.querySelector('a[href="' + LECTURE + '"]');
    expect(link).toBeTruthy();
    expect(link!.getAttribute('target')).toBe('_blank');
  });

  it('opens the detail view when the chip is pressed, custom examples first', async () => {
    render(
      <FocusOnFormSection
        points={[{ grammarPointId: '328', examples: ['不管东京还是大阪，都能直达。'] }]}
      />,
    );
    const title = await screen.findByText('条件复句 不管……，都/也……');
    fireEvent.click(title.closest('button')!);

    // The dialog body is the SPEC-119 panel: both the custom and the syllabus sentences are
    // listed, custom one first.
    await waitFor(() => {
      const sentences = [...document.querySelectorAll('li')].map((li) => li.textContent);
      expect(sentences[0]).toContain('不管东京还是大阪，都能直达。');
      expect(sentences.join()).toContain('不管在什么地方，说话、办事都要有礼貌。');
    });
  });

  it('does not repeat a custom sentence that is also a syllabus example', async () => {
    render(
      <FocusOnFormSection
        points={[{ grammarPointId: '328', examples: ['不管在什么地方，说话、办事都要有礼貌。'] }]}
      />,
    );
    const title = await screen.findByText('条件复句 不管……，都/也……');
    fireEvent.click(title.closest('button')!);
    // The chip under the dialog still prints the sentence; the *dialog's list* is what must
    // not repeat it.
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => {
      const listed = [...dialog.querySelectorAll('li')].map((li) => li.textContent ?? '');
      expect(listed.filter((s) => s.includes('不管在什么地方，说话、办事都要有礼貌。')).length).toBe(1);
    });
  });

  it('renders no chip for a point the corpus does not have', async () => {
    const { container } = render(
      <FocusOnFormSection points={[{ grammarPointId: '999' }]} />,
    );
    await waitFor(() => expect(container.querySelector('button')).toBeNull());
    expect(container.textContent).not.toContain('999');
  });
});
