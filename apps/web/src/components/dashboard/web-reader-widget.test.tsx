// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { visitedSitesKey } from '@langplayer/shared';

const state = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: state.push }),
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
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({
    l1: { code: 'en', name: 'English', direction: 'ltr' },
    l2: { code: 'ja', name: 'Japanese' },
  }),
}));
vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string, values?: Record<string, unknown>) => {
    if (key === 'placeholder.paste_url') return `placeholder.paste_url:${JSON.stringify(values)}`;
    if (key === 'title.news') return '新闻';
    if (key === 'dashboard.suggestion_weather') return '天气';
    if (key === 'dashboard.suggestion_food') return '美食';
    if (key === 'dashboard.suggestion_travel') return '旅行';
    return key;
  },
}));

import { WebReaderWidget } from './web-reader-widget';
import { resetDashboardCarouselMemory } from './widget-carousel';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetDashboardCarouselMemory();
});

afterEach(cleanup);

describe('WebReaderWidget (SPEC-146 follow-up)', () => {
  it('shows only a search field in the empty state and routes URL / search submissions', () => {
    render(<WebReaderWidget />);
    const input = screen.getByRole('textbox', { name: 'action.enter_url_or_search' });
    expect(input.getAttribute('placeholder')).toContain('placeholder.paste_url');
    expect(input.getAttribute('placeholder')).toContain('lang.ja');
    // Empty-state suggestions are interface-language (L1) keywords.
    for (const [label, query] of [
      ['新闻', '新闻'],
      ['天气', '天气'],
      ['美食', '美食'],
      ['旅行', '旅行'],
    ] as const) {
      const chip = screen.getByRole('link', { name: label });
      expect(chip.getAttribute('href')).toBe(
        `/en/ja/web-reader?q=${encodeURIComponent(query)}`,
      );
    }

    fireEvent.change(input, { target: { value: 'https://example.org/article' } });
    fireEvent.submit(input.closest('form')!);
    expect(state.push).toHaveBeenLastCalledWith(
      '/en/ja/web-reader?url=https%3A%2F%2Fexample.org%2Farticle',
    );

    fireEvent.change(input, { target: { value: 'gato' } });
    fireEvent.submit(input.closest('form')!);
    expect(state.push).toHaveBeenLastCalledWith('/en/ja/web-reader?q=gato');
  });

  it('puts the latest visited site in the first row and recent search keywords below it', () => {
    const now = Date.now();
    localStorage.setItem(visitedSitesKey('ja'), JSON.stringify([
      { url: 'https://example.org/new', title: 'Newest site', visitedAt: now },
      { url: 'https://example.org/old', title: 'Older site', visitedAt: now - 1000 },
    ]));
    localStorage.setItem('lp:web-reader:recent-searches:v1:ja', JSON.stringify(['猫', '犬', '鳥']));

    render(<WebReaderWidget />);
    const site = screen.getByRole('link', { name: 'Newest site' });
    expect(site.getAttribute('href')).toBe('/en/ja/web-reader?url=https%3A%2F%2Fexample.org%2Fnew');
    const chip = screen.getByRole('link', { name: '猫' });
    expect(chip.getAttribute('href')).toBe('/en/ja/web-reader?q=%E7%8C%AB');
    expect(screen.getByRole('link', { name: '犬' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: '鳥' })).toBeNull();
    // DOM/reading order: visited site row precedes the keyword row.
    expect(site.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // The search field is for the true empty state only.
    expect(screen.queryByRole('textbox')).toBeNull();

    // Paging the site row keeps the same fixed keyword chips.
    fireEvent.click(screen.getByRole('button', { name: /dashboard\.carousel_next/ }));
    expect(screen.getByRole('link', { name: 'Older site' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '猫' })).toBeTruthy();
  });

  it('keeps a search field/placeholder row plus keywords when only keywords exist', () => {
    localStorage.setItem('lp:web-reader:recent-searches:v1:ja', JSON.stringify(['猫']));
    render(<WebReaderWidget />);
    expect(screen.getByRole('link', { name: '猫' })).toBeTruthy();
    expect(screen.getByText('action.enter_url_or_search')).toBeTruthy();
  });
});
