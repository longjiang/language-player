// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { fsrs } from '@langplayer/utils';
import { ReviewButton } from './review-button';

const state = vi.hoisted(() => ({
  savedWords: [] as Array<{ id: string }>,
  cards: {} as Record<string, any>,
  pathname: '/en/es',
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
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en' }, l2: { code: 'es' } }),
}));
vi.mock('@/providers/saved-words-provider', () => ({
  useSavedWordsContext: () => ({ savedWords: { es: state.savedWords } }),
}));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({ review: { dailyNewLimit: 20 } }),
}));
vi.mock('@/providers/subscription-provider', () => ({
  useSubscriptionContext: () => ({ isPro: true }),
}));
vi.mock('@/providers/srs-provider', () => ({
  useSrs: () => ({ store: { cards: { es: state.cards } } }),
}));

const NOW = Date.parse('2026-12-16T12:00:00Z');

describe('ReviewButton (SPEC-066)', () => {
  beforeEach(() => {
    state.savedWords = [];
    state.cards = {};
    state.pathname = '/en/es';
  });
  afterEach(cleanup);

  it('renders a disabled, dimmed button when every due count is zero', () => {
    render(<ReviewButton />);

    const control = screen.getByTestId('header-review-button');
    expect(control.tagName).toBe('BUTTON');
    expect((control as HTMLButtonElement).disabled).toBe(true);
    expect(control.getAttribute('aria-label')).toBe('title.review');
    expect(control.querySelectorAll('circle')).toHaveLength(0);
    expect(control.querySelector('svg')?.getAttribute('class')).toContain('opacity-40');
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  it('renders a Review link with the present due-color dots when cards are due', () => {
    state.savedWords = [{ id: 'w1' }];
    state.cards = { w1: fsrs.newCard(NOW) };
    state.pathname = '/en/es/review';
    render(<ReviewButton />);

    const control = screen.getByTestId('header-review-button');
    expect(control.tagName).toBe('A');
    expect(control.getAttribute('href')).toBe('/en/es/review');
    expect(control.getAttribute('aria-current')).toBe('page');
    expect(control.querySelectorAll('circle')).toHaveLength(1);
    expect(control.querySelector('circle')?.getAttribute('class')).toContain('fill-blue-500');
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('shows the new dot immediately after a word is saved, before its card exists', () => {
    const { rerender } = render(<ReviewButton />);
    expect(screen.getByTestId('header-review-button').tagName).toBe('BUTTON');

    state.savedWords = [{ id: 'freshly-saved' }];
    rerender(<ReviewButton />);

    const control = screen.getByTestId('header-review-button');
    expect(control.tagName).toBe('A');
    expect(control.getAttribute('href')).toBe('/en/es/review');
    expect(control.querySelectorAll('circle')).toHaveLength(1);
    expect(control.querySelector('circle')?.getAttribute('class')).toContain('fill-blue-500');
  });
});
