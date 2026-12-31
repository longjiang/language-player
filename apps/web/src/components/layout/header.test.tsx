// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Header } from './header';

const requestCloseReader = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ usePathname: () => '/zh-Hans/es/epub/' }));
vi.mock('next-intl', () => ({ useLocale: () => 'zh-Hans' }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'zh-Hans' }, l2: { code: 'es' } }),
}));
vi.mock('@/providers/reader-chrome-provider', () => ({
  useReaderChrome: () => ({ immersed: false, requestCloseReader }),
}));
vi.mock('@/providers/saved-words-provider', () => ({
  useSavedWordsContext: () => ({ savedWords: {}, collectionCountReady: false }),
}));
vi.mock('@/providers/user-library-provider', () => ({
  useUserLibraryContext: () => ({ collectionCounts: {} }),
}));
vi.mock('./saved-words-button', () => ({ SavedWordsButton: () => null }));
vi.mock('./language-switcher', () => ({ LanguageSwitcher: () => null }));
vi.mock('./user-menu', () => ({ UserMenu: () => null }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('Language navigation', () => {
  it('marks the active route, closes on Escape and puts focus back on the trigger', () => {
    render(<Header />);
    const trigger = screen.getByRole('button', { name: 'nav.reading' });
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const current = screen.getByRole('link', { current: 'page' });
    expect(current.getAttribute('href')).toBe('/zh-Hans/es/epub');
    current.focus();
    fireEvent.keyDown(current, { key: 'Escape' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
    expect(requestCloseReader).not.toHaveBeenCalled();
  });

  it('preserves same-route reader close and dismisses the narrow drawer', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false, addEventListener() {}, removeEventListener() {},
    }));
    render(<Header />);
    const menu = screen.getByRole('button', { name: 'a11y.menu' });
    fireEvent.click(menu);
    const drawer = within(screen.getByRole('dialog', { name: 'a11y.menu' }));
    fireEvent.click(drawer.getByRole('link', { current: 'page' }));
    expect(requestCloseReader).toHaveBeenCalledOnce();
    expect(menu.getAttribute('aria-expanded')).toBe('false');
  });
});

it('offers a localized article from the active reader without closing the book', () => {
  render(<Header />);
  const link = screen.getByRole('link', { name: 'title.docs' });
  expect(link.getAttribute('href')).toBe('/docs/reading/epub?l1=zh-Hans');
  expect(link.getAttribute('target')).toBe('_blank');
  expect(requestCloseReader).not.toHaveBeenCalled();
});
