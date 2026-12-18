// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { SavedLexicalItemRecord } from '@langplayer/shared';

const state = vi.hoisted(() => ({
  words: [
    { id: 'w1', forms: ['plazo'], date: 3, context: { form: 'plazo', text: 'plazo' } },
    { id: 'w2', forms: ['trigo'], date: 2, context: { form: 'trigo', text: 'trigo' } },
  ] as SavedLexicalItemRecord[],
  levels: { w1: 4, w2: 6 } as Record<string, number>,
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/en/es/dashboard',
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children?: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { id: 'u1' } }, status: 'authenticated' }),
}));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({
    l1: { code: 'en', name: 'English', direction: 'ltr' },
    l2: { code: 'es', name: 'Spanish' },
  }),
}));
vi.mock('@/providers/saved-words-provider', () => ({
  useSavedWordsContext: () => ({
    getSavedWords: () => state.words,
    loaded: true,
  }),
}));
vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}));
vi.mock('@langplayer/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@langplayer/utils')>();
  return {
    ...actual,
    getCachedEntryById: (_l2: string, id: string) =>
      state.levels[id] == null ? undefined : { id, __level: state.levels[id] },
    lowestEntryLevel: (entries: Array<{ __level?: number }>) => entries[0]?.__level ?? null,
    enqueueLookupWords: vi.fn(async () => true),
  };
});
vi.mock('@/lib/api-url', () => ({ PYTHON_API_URL: 'http://api.test' }));
vi.mock('@/lib/logger', () => ({ log: vi.fn() }));

import { SavedWordsWidget } from './saved-words-widget';
import { resetDashboardCarouselMemory } from './widget-carousel';

beforeEach(() => {
  vi.clearAllMocks();
  resetDashboardCarouselMemory();
});

afterEach(cleanup);

describe('SavedWordsWidget follow-up', () => {
  it('shows the total count as a header badge, not in the title', () => {
    render(<SavedWordsWidget />);
    expect(screen.getByRole('heading', { name: 'title.saved_words' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /已保存的单词|\d/ })).toBeNull();
    expect(screen.getByLabelText('dashboard.saved_words_count:{"count":2}').textContent).toBe('2');
  });

  it('aligns the word left, the short level badge right, with no full "CEFR" prefix', () => {
    render(<SavedWordsWidget />);
    const word = screen.getByRole('link', { name: 'plazo — B1' });
    expect(word.className).toContain('justify-between');
    expect(word.querySelector('span.text-start')?.textContent).toBe('plazo');
    expect(word.textContent).toContain('B1');
    expect(word.textContent).not.toContain('CEFR');
    expect(screen.getByRole('link', { name: 'trigo — C1' }).textContent).toContain('C1');
  });
});

it('resolves badges beyond the first 30 saved words', () => {
  const original = state.words;
  state.words = [
    ...Array.from({ length: 30 }, (_, i) => ({ ...original[0]!, id: String(i), forms: [String(i)] })),
    ...original,
  ];
  try {
    render(<SavedWordsWidget />);
    for (let page = 0; page < 5; page++) {
      fireEvent.click(screen.getByRole('button', { name: /dashboard.carousel_next/ }));
    }
    expect(screen.getByRole('link', { name: 'plazo — B1' })).toBeTruthy();
  } finally {
    state.words = original;
  }
});
