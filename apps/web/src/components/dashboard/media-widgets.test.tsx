// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const state = vi.hoisted(() => ({ fetch: vi.fn() }));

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
  useT: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}));
vi.mock('@/hooks/use-channel-preferences', () => ({
  useChannelPreferences: () => ({
    subscribed: ['c2'],
    refresh: vi.fn(),
  }),
}));
vi.mock('@/lib/api-url', () => ({ PYTHON_API_URL: 'http://api.test' }));
vi.mock('@/lib/video-service', () => ({
  youtubeThumbnail: (id: string, quality = 'maxresdefault') => `yt-${id}-${quality}`,
}));

import { TvShowsWidget } from './tv-shows-widget';
import { ChannelsWidget } from './channels-widget';
import { resetDashboardCarouselMemory } from './widget-carousel';

beforeEach(() => {
  vi.clearAllMocks();
  resetDashboardCarouselMemory();
  vi.stubGlobal('fetch', state.fetch);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('TvShowsWidget follow-up', () => {
  it('hides shows without a thumbnail and uses 16:9 tiles', async () => {
    state.fetch.mockResolvedValue({
      ok: true,
      json: async () => [
        { id: 'a', title: 'Poster Show', locale: 'ja', poster: '/a.jpg', youtube_id: 'a', avg_views: 10 },
        { id: 'b', title: 'YouTube Show', locale: 'ja', poster: null, youtube_id: 'b', avg_views: 20 },
        { id: 'c', title: 'No Image Show', locale: 'ja', poster: null, youtube_id: null, avg_views: 30 },
        { id: 'd', title: 'Broken Poster Show', locale: 'ja', poster: '/broken.jpg', youtube_id: null, avg_views: 40 },
      ],
    });
    render(<TvShowsWidget />);
    await screen.findByRole('link', { name: 'YouTube Show' });

    expect(screen.getByRole('link', { name: 'YouTube Show' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'No Image Show' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Broken Poster Show' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'YouTube Show' }).querySelector('.aspect-video')).toBeTruthy();

    // A failing poster hides its tile when no fallback thumbnail exists.
    const broken = await screen.findByRole('link', { name: 'Broken Poster Show' });
    fireEvent.error(broken.querySelector('img')!);
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Broken Poster Show' })).toBeNull());
    // With the broken tile gone the remaining Poster Show lands on page one.
    expect((await screen.findByRole('link', { name: 'Poster Show' })).querySelector('.aspect-video')).toBeTruthy();
  });
});

describe('ChannelsWidget follow-up', () => {
  it('shows four avatar-over-name channels per slide without a card border/background', async () => {
    const channels = Array.from({ length: 6 }, (_, index) => ({
      channel_id: `c${index + 1}`,
      title: `Channel ${index + 1}`,
    }));
    state.fetch.mockResolvedValue({ ok: true, json: async () => ({ channels }) });
    const { rerender } = render(<ChannelsWidget />);
    await screen.findByRole('link', { name: 'Channel 2 — title.subscribed' });

    const firstPageLinks = [...document.querySelectorAll('[data-dashboard-widget="channels"] a[href*="/channel/"]')];
    expect(firstPageLinks).toHaveLength(4);
    expect(firstPageLinks.map((link) => link.getAttribute('aria-label'))).toEqual([
      'Channel 2 — title.subscribed',
      'Channel 1',
      'Channel 3',
      'Channel 4',
    ]);
    for (const link of firstPageLinks) {
      expect(link.className).not.toMatch(/(?:^|\s)border(?:\s|$)/);
      expect(link.className).not.toMatch(/(?:^|\s)bg-/);
      expect(link.className).toContain('justify-center');
      expect(link.children[1]?.className).toContain('h-[2.75em]');
      // Avatar is above (precedes) the name.
      expect(link.firstElementChild?.tagName).toBe('SPAN');
      expect(link.firstElementChild?.querySelector('img')).toBeTruthy();
      expect(link.children[1]?.textContent).toContain('Channel');
    }
    // The subscribed check sits outside the avatar's overflow-hidden clip, so
    // the whole checkmark is visible.
    const check = firstPageLinks[0]!.querySelector('span.absolute');
    expect(check).toBeTruthy();
    expect(check?.parentElement?.className).not.toContain('overflow-hidden');

    fireEvent.click(screen.getByRole('button', { name: /dashboard\.carousel_next/ }));
    expect(await screen.findByRole('link', { name: 'Channel 5' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Channel 6' })).toBeTruthy();

    // 2×2 makes room for all six channels on one page.
    rerender(<ChannelsWidget size={{ cols: 2, rows: 2 }} />);
    expect(document.querySelectorAll('[data-dashboard-widget="channels"] a[href*="/channel/"]')).toHaveLength(6);
    expect(screen.queryByRole('button', { name: /dashboard\.carousel_next/ })).toBeNull();
  });
});
