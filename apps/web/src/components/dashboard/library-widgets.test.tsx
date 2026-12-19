// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

const state = vi.hoisted(() => ({
  loaded: true,
  playlistError: null as string | null,
  likesError: null as string | null,
  refresh: vi.fn(),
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
    loaded: state.loaded,
    isSignedIn: true,
    getPlaylists: () => state.playlists,
    playlistsError: state.playlistError,
    refresh: state.refresh,
    getLikedVideos: () => state.liked,
    likesError: state.likesError,
  }),
}));
vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string) => key,
}));
vi.mock('@/lib/video-service', () => ({
  youtubeThumbnail: (id: string) => `yt-${id}`,
}));

import { bindDashboardPreviewOwner, clearDashboardPreviews } from '@/lib/dashboard-preview-cache';
import { DashboardPreviewProvider } from './offline-preview';
import { PlaylistsWidget } from './playlists-widget';
import { LikedVideosWidget } from './liked-videos-widget';
import { resetDashboardCarouselMemory } from './widget-carousel';

const initialLikes = state.liked;
const initialPlaylists = state.playlists;
beforeEach(() => {
  vi.clearAllMocks();
  resetDashboardCarouselMemory();
  state.loaded = true;
  state.playlistError = null;
  state.likesError = null;
  state.liked = initialLikes;
  state.playlists = initialPlaylists;
});
afterEach(() => {
  cleanup();
  clearDashboardPreviews();
  vi.restoreAllMocks();
});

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

describe('Playlists and Liked Videos offline previews', () => {
  it('remounts the saved first page with remote actions disabled, without saving playlist videos', async () => {
    bindDashboardPreviewOwner('u1');
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const dashboard = (shown = true, refreshToken = 0) => (
      <DashboardPreviewProvider owner="u1" l1="en" l2="es">
        {shown && <><PlaylistsWidget refreshToken={refreshToken} /><LikedVideosWidget refreshToken={refreshToken} /></>}
      </DashboardPreviewProvider>
    );
    const view = render(dashboard());
    expect(await screen.findByRole('link', { name: 'Spanish stories' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Liked first' })).toBeTruthy();
    const recorded = JSON.stringify(localStorage);
    expect(recorded).toContain('Spanish stories');
    expect(recorded).toContain('Liked first');
    expect(recorded).not.toMatch(/First video|Second video|p2|Liked second/);

    view.rerender(dashboard(false));
    state.loaded = false;
    state.playlists = [];
    state.liked = [];
    act(() => {
      online.mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
    });
    view.rerender(dashboard());
    for (const title of [/Spanish stories.*requires_connection/, /Liked first.*requires_connection/]) {
      const link = await screen.findByRole('link', { name: title });
      expect(link.getAttribute('aria-disabled')).toBe('true');
      expect(link.getAttribute('href')).toBeNull();
    }
    expect(screen.queryByText('Liked second')).toBeNull();
    expect(state.refresh).not.toHaveBeenCalled();
    view.rerender(dashboard(true, 1));
    act(() => {
      online.mockReturnValue(true);
      window.dispatchEvent(new Event('online'));
    });
    // The provider owns reconnect itself; the widgets must not repeat it.
    expect(state.refresh).not.toHaveBeenCalled();
    state.loaded = true;
    view.rerender(dashboard(true, 1));
    expect(await screen.findByText('msg.no_playlists')).toBeTruthy();
    expect(await screen.findByText('msg.no_liked_videos')).toBeTruthy();
  });

  it('keeps a saved first page on failure and distinguishes a confirmed empty page from no offline cache', async () => {
    bindDashboardPreviewOwner('u1');
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const dashboard = () => (
      <DashboardPreviewProvider owner="u1" l1="en" l2="es"><LikedVideosWidget /></DashboardPreviewProvider>
    );
    const view = render(dashboard());
    await screen.findByRole('link', { name: 'Liked first' });
    state.liked = [];
    state.likesError = 'temporary outage';
    view.rerender(dashboard());
    expect(await screen.findByText('dashboard.saved_preview')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Liked first' })).toBeTruthy();
    expect(screen.queryByText('msg.no_liked_videos')).toBeNull();

    state.likesError = null;
    view.rerender(dashboard());
    expect(await screen.findByText('msg.no_liked_videos')).toBeTruthy();
    act(() => {
      online.mockReturnValue(false);
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByText('msg.no_liked_videos')).toBeTruthy();
    expect(screen.queryByText('dashboard.offline_preview_unavailable')).toBeNull();
    expect(screen.queryByRole('link', { name: 'action.find_videos_to_like' })).toBeNull();
  });
});
