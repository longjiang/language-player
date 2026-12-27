// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { fsrs } from '@langplayer/utils';
import { SavedWordsButton } from './saved-words-button';

const state = vi.hoisted(() => ({
  savedWords: [] as Array<{ id: string }>,
  cards: {} as Record<string, any>,
  pathname: '/en/es',
  loaded: true,
  l2: 'es',
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children?: React.ReactNode } & Record<string, any>) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock('next/navigation', () => ({ usePathname: () => state.pathname }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string, values?: { count: number }) => values ? `${key}:${values.count}` : key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en' }, l2: { code: state.l2 } }),
}));
vi.mock('@/providers/saved-words-provider', () => ({
  useSavedWordsContext: () => ({ savedWords: { [state.l2]: state.savedWords }, loaded: state.loaded }),
}));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({ review: { dailyNewLimit: 20 } }),
}));
vi.mock('@/providers/subscription-provider', () => ({
  useSubscriptionContext: () => ({ isPro: true }),
}));
vi.mock('@/providers/srs-provider', () => ({
  useSrs: () => ({ store: { cards: { [state.l2]: state.cards } } }),
}));

const NOW = Date.now() - 86_400_000;

describe('SavedWordsButton (SPEC-066)', () => {
  beforeEach(() => {
    state.savedWords = [];
    state.cards = {};
    state.pathname = '/en/es';
    state.loaded = true;
    state.l2 = 'es';
  });
  afterEach(cleanup);

  it('remains a full Saved Words link with no visual badge at zero', () => {
    render(<SavedWordsButton />);
    const control = screen.getByTestId('header-saved-words-button');
    expect(control.tagName).toBe('A');
    expect(control.getAttribute('href')).toBe('/en/es/saved-words');
    expect(control.getAttribute('aria-label')).toBe('title.saved_words · dashboard.review_total:0');
    expect(control.textContent).toBe('');
  });

  it('shows the sum of due new, learning, relearning and review cards, excluding future cards', () => {
    state.savedWords = ['n','l','a','r','future'].map(id => ({id}));
    state.cards = {
      n: fsrs.newCard(NOW),
      l: {...fsrs.newCard(NOW), state: 1},
      a: {...fsrs.newCard(NOW), state: 3},
      r: {...fsrs.newCard(NOW), state: 2},
      future: {...fsrs.newCard(NOW), state: 2, due: Date.now()+86_400_000},
    };
    state.pathname = '/en/es/saved-words';
    render(<SavedWordsButton />);
    const control = screen.getByTestId('header-saved-words-button');
    expect(control.textContent).toBe('4');
    expect(control.getAttribute('aria-current')).toBe('page');
    expect(control.getAttribute('aria-label')).toBe('title.saved_words · dashboard.review_total:4');
    expect(screen.getByText('4').getAttribute('aria-hidden')).toBe('true');
  });

  it('caps visible count, not the accessible due total', () => {
    state.savedWords = Array.from({length: 104}, (_,i)=>({id: String(i)}));
    state.cards = Object.fromEntries(state.savedWords.map(({id}) => [id, {...fsrs.newCard(NOW), state: 2}]));
    render(<SavedWordsButton />);
    expect(screen.getByText('99+')).toBeTruthy();
    expect(screen.getByRole('link').getAttribute('aria-label')).toBe('title.saved_words · dashboard.review_total:104');
  });

  it('shows and clears pending new-card badge without minting cards or disabling navigation', () => {
    const { rerender } = render(<SavedWordsButton />);
    state.savedWords = [{ id: 'freshly-saved' }];
    rerender(<SavedWordsButton />);
    expect(screen.getByText('1')).toBeTruthy();
    expect(state.cards).toEqual({});
    state.savedWords = [];
    rerender(<SavedWordsButton />);
    expect(screen.getByRole('link').textContent).toBe('');
    expect(screen.getByRole('link').getAttribute('href')).toBe('/en/es/saved-words');
  });

  it('does not show a premature count before hydration and updates the pair route', () => {
    state.savedWords = [{ id: 'pending' }];
    state.loaded = false;
    const { rerender } = render(<SavedWordsButton />);
    expect(screen.getByRole('link').textContent).toBe('');
    expect(screen.getByRole('link').getAttribute('aria-label')).toBe('title.saved_words');
    state.loaded = true;
    state.l2 = 'de';
    rerender(<SavedWordsButton />);
    expect(screen.getByRole('link').getAttribute('href')).toBe('/en/de/saved-words');
    expect(screen.getByText('1')).toBeTruthy();
  });
});
