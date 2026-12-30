// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { YouTubeVideo } from '@langplayer/shared';
import { VideoCard } from './video-card';

const effects = vi.hoisted(() => ({ playVideo: vi.fn(), savePref: vi.fn(), clearL2: vi.fn() }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en' }, l2: { code: 'es' } }),
}));
vi.mock('@/providers/video-player-provider', () => ({ useVideoPlayer: () => effects }));
vi.mock('@/providers/explore-cache-provider', () => ({ useExploreCache: () => effects }));
vi.mock('@/hooks/use-channel-preference', () => ({ useChannelPreference: () => effects }));
vi.mock('@/hooks/use-difficulty-profile', () => ({ useDifficultyProfile: () => null }));
vi.mock('@/providers/user-library-provider', () => {
  const library = { getPlaylists: () => [], loaded: true, isSignedIn: true };
  return { useUserLibraryContext: () => library };
});

const video = { youtube_id: 'demo', title: '¿Cómo estás?', channel_id: 'sample' } as YouTubeVideo;

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [] }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each(['card', 'list'] as const)('separates the %s menu from queue playback', async layout => {
  render(<VideoCard video={video} videos={[video]} layout={layout} />);
  const link = screen.getByRole('link', { name: video.title });
  const more = screen.getByRole('button', { name: 'action.more' });
  expect(link.getAttribute('href')).toBe('/en/es/watch/demo');
  expect(more.closest('a')).toBeNull();
  fireEvent.click(more);
  const subscribe = await screen.findByRole('button', { name: 'action.subscribe' });
  fireEvent.keyDown(subscribe, { key: 'Escape' });
  await waitFor(() => expect(document.activeElement).toBe(more));
  expect(effects.playVideo).not.toHaveBeenCalled();
  expect(effects.savePref).not.toHaveBeenCalled();
  fireEvent.click(link);
  expect(effects.playVideo).toHaveBeenCalledWith(video, [video], 'recommended');
});

it('returns keyboard focus to the card after the playlist dialog closes', async () => {
  render(<VideoCard video={video} />);
  const more = screen.getByRole('button', { name: 'action.more' });
  fireEvent.click(more);
  fireEvent.click(await screen.findByRole('button', { name: 'action.add_to_playlist' }));
  const dialog = await screen.findByRole('dialog', { name: 'action.add_to_playlist' });
  fireEvent.keyDown(dialog, { key: 'Escape' });
  await waitFor(() => expect(document.activeElement).toBe(more));
  expect(effects.playVideo).not.toHaveBeenCalled();
});
