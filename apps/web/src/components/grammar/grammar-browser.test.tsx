// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { GrammarBank2010, GrammarItem2025 } from '@/lib/grammar';

/**
 * The category tree regressions found in the browser.
 *
 * The HSK 2025 syllabus leaves a category level blank in places: under
 * `动作的态` the `category_2` column is empty and `变化态` sits in
 * `category_3`. The tree builds its nodes from the *compacted* path, so a
 * filter that compared the raw columns returned zero rows — the list flashed
 * the result and then showed "No grammar points match".
 *
 * The second: Clear filters dropped the reader back into the flat list instead
 * of the Categories view they were in.
 */

const { stableParams } = vi.hoisted(() => ({ stableParams: new URLSearchParams() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/en/zh/grammar',
  // A stable object, like Next's real `useSearchParams()` per navigation.
  useSearchParams: () => stableParams,
}));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en' }, l2: { code: 'zh' } }),
}));
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text }: { text: string }) => <span>{text}</span>,
}));
vi.mock('@/components/grammar/use-grammar-translation', () => ({
  useGrammarTranslation: () => '',
}));
// Study progress is covered by its own test; here the rows only need a store.
vi.mock('@/providers/grammar-progress-provider', () => ({
  useGrammarProgress: () => ({
    ready: true,
    isComplete: () => false,
    isPending: () => false,
    setComplete: async () => true,
  }),
}));

import { GrammarBrowser } from './grammar-browser';

function item(over: Partial<GrammarItem2025> & { id: string }): GrammarItem2025 {
  return {
    parent_id: over.id,
    hsk_2025_level: 2,
    split_policy: 'single',
    grammar_point: over.id,
    title: over.id,
    source_grammar_point: over.id,
    qualifier: '',
    category_1: '',
    category_2: '',
    category_3: '',
    examples: '',
    '2010_code': '',
    '2010_structure': '',
    '2010_structure_english': '',
    '2010_wildcard': '',
    '2010_review': '',
    '2010_example': '',
    '2010_example_english': '',
    '2010_lecture_url': '',
    scorer_status: 'unmatched',
    match_source: 'unmatched',
    ...over,
  } as GrammarItem2025;
}

// Mirrors the real shape: 动作的态 has no category_2; 变化态 lives in category_3.
const items: GrammarItem2025[] = [
  item({ id: '63', title: '变化态条目', category_1: '动作的态', category_3: '变化态' }),
  item({ id: '64', title: '进行态条目', category_1: '动作的态', category_3: '进行态' }),
  item({ id: '10', title: '代词条目', category_1: '词类', category_2: '代词' }),
];

const bank: GrammarBank2010[] = [];

let errors: unknown[][];

beforeEach(() => {
  errors = [];
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    errors.push(args);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const renderBrowser = () =>
  render(<GrammarBrowser l1="en" l2="zh" result={{ ok: true, data: { items, bank } }} />);

describe('the grammar browser category tree', () => {
  it('filters by the compacted path, so a blank level still matches', async () => {
    renderBrowser();
    fireEvent.click(screen.getByText('label.categories'));

    fireEvent.click(screen.getByText('动作的态'));
    fireEvent.click(await screen.findByText('变化态'));

    // The point is the key thing: it appears instead of the empty state.
    expect(await screen.findByText('变化态条目')).toBeTruthy();
    expect(screen.queryByText('msg.no_grammar_matches')).toBeNull();
  });

  it('expands a branch without logging an error', async () => {
    renderBrowser();
    fireEvent.click(screen.getByText('label.categories'));
    fireEvent.click(screen.getByText('动作的态'));
    fireEvent.click(await screen.findByText('变化态'));

    // The reported warning ("Cannot update a component while rendering a
    // different component") came from applying the category filter inside the
    // setState updater. React 19 does not warn for an *eager* updater called
    // from an event handler, so this cannot reproduce it — it is a smoke check
    // that expansion stays error-free. The fix is structural: `onOpenNode` is
    // called outside the updater, so it can never run during render.
    expect(errors).toEqual([]);
  });

  it('drops the tree drill-in filter when switching back to the list', async () => {
    renderBrowser();
    fireEvent.click(screen.getByText('label.categories'));
    // Drilling into a branch applies its category filter so the tree and the
    // flat list describe the same set while the tree is open.
    fireEvent.click(screen.getByText('动作的态'));

    fireEvent.click(screen.getByText('label.list'));

    // ...but it is not a filter the reader set, so the list comes back whole:
    // the 词类 point reappears alongside 动作的态's two.
    expect(await screen.findByText('变化态条目')).toBeTruthy();
    expect(screen.getByText('进行态条目')).toBeTruthy();
    expect(screen.getByText('代词条目')).toBeTruthy();
  });

  it('keeps the Categories view when the filters are cleared', async () => {
    renderBrowser();
    fireEvent.click(screen.getByText('label.categories'));

    // A keyword that matches nothing puts the page in the empty state, which is
    // the only place the Clear filters action exists.
    fireEvent.change(screen.getByPlaceholderText('label.keyword'), {
      target: { value: 'zzzz-no-such-point' },
    });
    expect(await screen.findByText('msg.no_grammar_matches')).toBeTruthy();

    fireEvent.click(screen.getByText('action.clear_filters'));

    // Still the tree: category headers are back, and the flat list's point
    // titles are not (they only render inside an expanded leaf).
    expect(await screen.findByText('动作的态')).toBeTruthy();
    expect(screen.queryByText('变化态条目')).toBeNull();
  });
});
