// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const state = vi.hoisted(() => ({
  playlists: [
    {
      id: 7,
      title: 'Spanish stories',
      l2: 'es',
      videos: [
        { youtube_id: 'p1', title: 'First video', duration: 125 },
        { youtube_id: 'p2', title: 'Second video', duration: 'PT3M05S' },
      ],
    },
  ],
  liked: [
    { youtube_id: 'l1', title: 'Liked first', duration: 125 },
    { youtube_id: 'l2', title: 'Liked second', duration: 'PT3M05S' },
  ],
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
vi.mock('@/providers/user-library-provider', () => ({
  useUserLibraryContext: () => ({
    loaded: true,
    isSignedIn: true,
    getPlaylists: () => state.playlists,
    playlistsError: null,
    refresh: vi.fn(),
    getLikedVideos: () => state.liked,
    likesError: null,
  }),
}));
vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string) => key,
}));
vi.mock('@/lib/video-service', () => ({
  youtubeThumbnail: (id: string) => `yt-${id}`,
}));

import { PlaylistsWidget } from './playlists-widget';
import { LikedVideosWidget } from './liked-videos-widget';
import { resetDashboardCarouselMemory } from './widget-carousel';

beforeEach(() => {
  vi.clearAllMocks();
  resetDashboardCarouselMemory();
});
afterEach(cleanup);

describe('PlaylistsWidget 1×1 follow-up', () => {
  it('shows the title below the thumbnail, a play-count badge and a duration badge', () => {
    render(<PlaylistsWidget />);
    const link = screen.getByRole('link', { name: 'Spanish stories' });
    const thumb = link.querySelector('.aspect-video');
    expect(thumb).toBeTruthy();
    expect(thumb?.textContent).toContain('2');
    expect(thumb?.textContent).toContain('2:05');
    expect(link.textContent).toContain('Spanish stories');
    expect(thumb?.textContent).not.toContain('Spanish stories');
    expect(document.querySelector('[data-dashboard-widget="playlists"]')?.innerHTML).not.toContain(
      'bg-gradient-to-t',
    );
    expect(link.querySelector('svg.lucide-play')).toBeTruthy();
  });

  it('keeps the two-row 2×1 layout with the count over the thumbnail', () => {
    render(<PlaylistsWidget size={{ cols: 2, rows: 1 }} />);
    const links = [...document.querySelectorAll('a[href*="/playlists/7"]')];
    expect(links).toHaveLength(1);
    expect(links[0]!.textContent).toContain('Spanish stories');
    expect(links[0]!.textContent).not.toContain('msg.playlist_video_count');
    expect(links[0]!.querySelector('.aspect-video')?.textContent).toContain('2');
  });
});

describe('LikedVideosWidget 1×1 follow-up', () => {
  it('shows the title below the thumbnail and a duration badge without a gradient', () => {
    render(<LikedVideosWidget />);
    const link = screen.getByRole('link', { name: 'Liked first' });
    const thumb = link.querySelector('.aspect-video');
    expect(thumb?.textContent).toContain('2:05');
    expect(thumb?.textContent).not.toContain('Liked first');
    expect(link.textContent).toContain('Liked first');
    expect(document.querySelector('[data-dashboard-widget="liked-videos"]')?.innerHTML).not.toContain(
      'bg-gradient-to-t',
    );
  });

  it('2×1 shows two liked-video rows with duration badges', () => {
    render(<LikedVideosWidget size={{ cols: 2, rows: 1 }} />);
    const links = [...document.querySelectorAll('a[href*="/watch/l"]')];
    expect(links).toHaveLength(2);
    expect(links.every((link) => link.querySelector('.aspect-video')?.textContent?.match(/\d:\d\d/))).toBe(true);
  });
});
