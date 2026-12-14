// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { YouTubeVideo } from '@langplayer/shared';
import { VideoPlayerProvider, useVideoPlayer } from '../contexts/VideoPlayerContext';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('expo-router', () => ({ router }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: vi.fn() }));

it('pushes once on entry and replaces the watch route for every queue change', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('requestIdleCallback', vi.fn(() => 1));
  vi.stubGlobal('cancelIdleCallback', vi.fn());
  const root = createRoot(document.createElement('div'));
  let player!: ReturnType<typeof useVideoPlayer>;
  function Probe() {
    player = useVideoPlayer();
    return null;
  }
  const videos = ['a', 'b', 'c'].map(youtube_id => ({ youtube_id } as YouTubeVideo));
  try {
    await act(async () => root.render(<VideoPlayerProvider><Probe /></VideoPlayerProvider>));
    act(() => player.playVideo(videos[0]!, videos, 'search', { searchTerm: 'viajes' }));
    act(() => player.playPrevious());
    for (let i = 0; i < 50; i++) {
      act(() => player.playNext());
      act(() => player.playPrevious());
    }
    act(() => player.playQueueItem('c'));
    act(() => player.playNext());
    act(() => player.playQueueItem('missing'));
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledTimes(101);
    expect(router.replace).toHaveBeenLastCalledWith('/(tabs)/(media)/watch/c?queueType=search');
    expect(player.queueState).toMatchObject({ currentIndex: 2, searchTerm: 'viajes' });
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
