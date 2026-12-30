// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import type { DashboardSettings } from '@langplayer/shared';

const state = vi.hoisted(() => ({
  settingsLoaded: true,
  cloudHydrated: true,
  dashboard: { widgets: {}, updatedAt: {} } as DashboardSettings,
}));

vi.mock('next-auth/react', () => ({ useSession: () => ({ status: 'unauthenticated' }) }));

const ALL_WIDGET_IDS = [
  'continue-watching', 'explore-media', 'playlists', 'liked-videos', 'review', 'study-time',
  'image-reader', 'books', 'web-reader', 'tv-shows', 'live-tv', 'channels', 'notes',
  'ai-chat', 'saved-words', 'study-tools',
] as const;

vi.mock('@/components/dashboard/continue-watching-widget', () => ({
  ContinueWatchingWidget: () => <div data-rendered-widget="continue-watching" />,
}));
vi.mock('@/components/dashboard/explore-media-widget', () => ({
  ExploreMediaWidget: () => <div data-rendered-widget="explore-media" />,
}));
vi.mock('@/components/dashboard/playlists-widget', () => ({
  PlaylistsWidget: () => <div data-rendered-widget="playlists" />,
}));
vi.mock('@/components/dashboard/liked-videos-widget', () => ({
  LikedVideosWidget: () => <div data-rendered-widget="liked-videos" />,
}));
vi.mock('@/components/dashboard/study-time-widget', () => ({ StudyTimeWidget: () => <div data-rendered-widget="study-time" /> }));
vi.mock('@/components/dashboard/review-widget', () => ({
  ReviewWidget: () => <div data-rendered-widget="review" />,
}));
vi.mock('@/components/dashboard/image-reader-widget', () => ({
  ImageReaderWidget: () => <div data-rendered-widget="image-reader" />,
}));
vi.mock('@/components/dashboard/books-widget', () => ({
  BooksWidget: () => <div data-rendered-widget="books" />,
}));
vi.mock('@/components/dashboard/web-reader-widget', () => ({
  WebReaderWidget: () => <div data-rendered-widget="web-reader" />,
}));
vi.mock('@/components/dashboard/tv-shows-widget', () => ({
  TvShowsWidget: () => <div data-rendered-widget="tv-shows" />,
}));
vi.mock('@/components/dashboard/live-tv-widget', () => ({
  LiveTvWidget: () => <div data-rendered-widget="live-tv" />,
}));
vi.mock('@/components/dashboard/channels-widget', () => ({
  ChannelsWidget: () => <div data-rendered-widget="channels" />,
}));
vi.mock('@/components/dashboard/notes-widget', () => ({
  NotesWidget: () => <div data-rendered-widget="notes" />,
}));
vi.mock('@/components/dashboard/ai-chat-widget', () => ({
  AiChatWidget: () => <div data-rendered-widget="ai-chat" />,
}));
vi.mock('@/components/dashboard/saved-words-widget', () => ({
  SavedWordsWidget: () => <div data-rendered-widget="saved-words" />,
}));
vi.mock('@/components/dashboard/study-tools-widget', () => ({
  StudyToolsWidget: () => <div data-rendered-widget="study-tools" />,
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
vi.mock('next/navigation', () => ({
  usePathname: () => '/en/es/dashboard',
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({
    l1: { code: 'en', name: 'English', direction: 'ltr' },
    l2: { code: 'es', name: 'Spanish' },
  }),
}));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({
    loaded: state.settingsLoaded,
    cloudHydrated: state.cloudHydrated,
    dashboard: state.dashboard,
  }),
}));
vi.mock('@/hooks/use-progress', () => ({
  useProgress: () => ({ level: 4, loaded: true }),
}));
vi.mock('@/hooks/use-t', () => {
  const t = (key: string, values?: Record<string, unknown>) => {
    if (key === 'dashboard.page_title') return `${values?.language} Dashboard`;
    return values ? `${key}:${JSON.stringify(values)}` : key;
  };
  Object.assign(t, {
    rich: (key: string, tags: Record<string, (chunks: React.ReactNode) => React.ReactNode>) => {
      if (key === 'dashboard.subtitle') {
        return <>Widgets can be turned off and on from the {tags.settings?.('Settings')}.</>;
      }
      return key;
    },
    raw: (key: string) => key,
  });
  return { useT: () => t };
});

import DashboardPage from './page';

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1280 });
  state.settingsLoaded = true;
  state.cloudHydrated = true;
  state.dashboard = { widgets: {}, updatedAt: {} };
});

afterEach(cleanup);

function renderedWidgets(): string[] {
  return [...document.querySelectorAll('[data-rendered-widget]')].map(
    (el) => el.getAttribute('data-rendered-widget') ?? '',
  );
}

describe('Dashboard page (SPEC-146)', () => {
  it('keeps an accessible heading and Customize link, even with no widgets on', () => {
    state.dashboard = {
      widgets: Object.fromEntries(ALL_WIDGET_IDS.map((id) => [id, false])),
      updatedAt: {},
    };
    render(<DashboardPage />);

    const title = screen.getByRole('heading', { level: 1 });
    expect(title.textContent).toBe('Spanish Dashboard');
    expect(title.closest('.sr-only')).toBeNull();
    const settings = screen.getByRole('link', { name: 'dashboard.customize' });
    expect(settings.getAttribute('href')).toBe('/en/es/settings/dashboard');
    expect(screen.getByTestId('dashboard-empty')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'dashboard.empty_action' }).getAttribute('href'))
      .toBe('/en/es/settings/dashboard');
    // The single empty card replaces the grid: no widget is mounted at all.
    expect(renderedWidgets()).toEqual([]);
  });

  it('never mounts a widget before settings settled, and skips disabled widgets entirely', () => {
    state.dashboard = {
      widgets: { review: false, 'continue-watching': false },
      updatedAt: {},
    };
    state.settingsLoaded = false;
    state.cloudHydrated = false;
    const { rerender } = render(<DashboardPage />);
    const pending = screen.getByTestId('dashboard-pending');
    expect(pending.getAttribute('aria-busy')).toBe('true');
    expect(pending.getAttribute('data-dashboard-columns')).toBe('8');
    // Disabled widgets must not fetch: nothing is mounted until the saved map
    // is known, so they cannot make a data request on boot.
    expect(renderedWidgets()).toEqual([]);

    state.settingsLoaded = true;
    state.cloudHydrated = true;
    rerender(<DashboardPage />);

    expect(screen.queryByTestId('dashboard-pending')).toBeNull();
    // Preserve the measured grid while switching from placeholders to live data.
    expect(screen.getByTestId('dashboard-grid')).toBe(pending);
    expect(pending.hasAttribute('aria-busy')).toBe(false);
    expect(renderedWidgets()).not.toContain('review');
    expect(renderedWidgets()).not.toContain('continue-watching');
    expect(renderedWidgets()).toContain('explore-media');
    expect(renderedWidgets()).toContain('playlists');
    expect(renderedWidgets()).toHaveLength(14);
  });

  it('lays out 1280px with 8 columns and priority widgets in the top band', () => {
    render(<DashboardPage />);
    const grid = screen.getByTestId('dashboard-grid');
    expect(grid.getAttribute('data-dashboard-columns')).toBe('8');

    const cw = grid.querySelector('[data-dashboard-cell="continue-watching"]') as HTMLElement;
    const explore = grid.querySelector('[data-dashboard-cell="explore-media"]') as HTMLElement;
    expect(cw.style.gridColumn).toContain('1 / span 2');
    expect(cw.style.gridRow).toContain('1 / span 1');
    expect(explore.style.gridColumn).toContain('3 / span 2');
    expect(explore.style.gridRow).toContain('1 / span 2');
    // With all 16 widgets, the fixed 2×1 Study Time consumes former
    // Books expansion space without adding a row.
    const books = grid.querySelector('[data-dashboard-cell="books"]') as HTMLElement;
    expect(books.style.gridColumn).toContain('6 / span 2');
    expect(books.style.gridRow).toContain('1 / span 1');
    expect(renderedWidgets()).toContain('study-time');
    expect(renderedWidgets()).toContain('live-tv');

    // DOM reading order is the packed grid order, starting with the priorities.
    const rendered = renderedWidgets();
    expect(rendered[0]).toBe('continue-watching');
    expect(rendered[1]).toBe('explore-media');
    expect(rendered).toContain('review');
    expect(rendered).toContain('study-tools');
  });

  it('reflows immediately when the viewport crosses a breakpoint', () => {
    const { rerender } = render(<DashboardPage />);
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 375 });
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    rerender(<DashboardPage />);
    const grid = screen.getByTestId('dashboard-grid');
    expect(grid.getAttribute('data-dashboard-columns')).toBe('2');
    const explore = grid.querySelector('[data-dashboard-cell="explore-media"]') as HTMLElement;
    expect(explore.style.gridRow).toContain('3 / span 2');
  });
});
