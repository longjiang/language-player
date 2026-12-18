// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const state = vi.hoisted(() => ({
  videos: Array.from({ length: 12 }, (_, index) => ({
    youtube_id: `v${index}`,
    id: String(index),
    title: `Video ${index}`,
  })),
  useVideosArgs: null as Record<string, unknown> | null,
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
    l2: { code: 'es', name: 'Spanish' },
  }),
}));
vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => ({
    loaded: true,
    getL2: () => ({
      content: {
        explore: {
          selection: 3,
          excludeMusic: true,
          category: null,
          locale: null,
          levelAtSelection: 3,
        },
      },
    }),
  }),
}));
vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string) => key,
}));
vi.mock('@/hooks/use-videos', () => ({
  useVideos: (args: Record<string, unknown>) => {
    state.useVideosArgs = args;
    return {
      videos: state.videos,
      loading: false,
      error: null,
      hasMore: false,
      loadMore: vi.fn(),
      retry: vi.fn(),
    };
  },
}));
vi.mock('@/lib/video-service', () => ({
  youtubeThumbnail: (id: string) => `yt-${id}`,
}));

import { ExploreMediaWidget } from './explore-media-widget';
import { resetDashboardCarouselMemory } from './widget-carousel';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('121893')));
  vi.clearAllMocks();
  resetDashboardCarouselMemory();
  state.useVideosArgs = null;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('links the full language count to Explore independent of feed filters', async () => {
  render(<ExploreMediaWidget />);
  const link = (await screen.findByText('121,893')).closest('a');
  expect(link?.getAttribute('href')).toBe('/en/es/explore');
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/videos\/count\?l2=es$/), expect.anything());
});

describe('ExploreMediaWidget follow-up', () => {
  it('uses the saved Explore filters and the 2×2 default shows four 16:9 thumbnails per page', () => {
    render(<ExploreMediaWidget profileLevel={3} size={{ cols: 2, rows: 2 }} />);
    expect(state.useVideosArgs).toMatchObject({
      l2: 'es',
      level: 3,
      madeForKids: false,
      excludeMusic: true,
      category: undefined,
      locale: undefined,
    });
    const links = [...document.querySelectorAll('a[href*="/watch/"]')];
    expect(links).toHaveLength(4);
    expect(links.every((link) => link.querySelector('.aspect-video'))).toBe(true);
    expect(links.every((link) => link.textContent?.includes('Video '))).toBe(true);
    expect(screen.getByText('CEFR A2')).toBeTruthy();
  });

  it('4×2 shows one lead and four 16:9 thumbnails in a four-column grid and pages through the rest', () => {
    const { rerender } = render(<ExploreMediaWidget profileLevel={3} size={{ cols: 4, rows: 2 }} />);
    let links = [...document.querySelectorAll('a[href*="/watch/"]')];
    expect(links).toHaveLength(5);
    expect(links[0]!.className).toContain('row-span-2');
    expect(links.every((link) => link.querySelector('.aspect-video'))).toBe(true);
    expect(links[0]!.closest('div.grid')?.className).toContain('grid-cols-4');

    rerender(<ExploreMediaWidget profileLevel={3} size={{ cols: 2, rows: 2 }} />);
    links = [...document.querySelectorAll('a[href*="/watch/"]')];
    expect(links).toHaveLength(4);
    expect(links[0]!.closest('div.grid')?.className).toContain('grid-cols-2');
  });
});
