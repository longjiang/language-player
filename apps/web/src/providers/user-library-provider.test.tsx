// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  owner: 'first-owner',
  api: { getLikes: vi.fn(), getPlaylists: vi.fn(), createPlaylist: vi.fn() },
}));
vi.mock('next-auth/react', () => ({
  useSession: () => ({ status: 'authenticated', data: { user: { id: state.owner } } }),
}));
vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({ l1: { code: 'en' }, l2: { code: 'es' } }),
}));
vi.mock('@langplayer/api-client', () => ({ useUserLibrary: () => state.api }));
vi.mock('@/lib/logger', () => ({ logwarn: vi.fn() }));

import { UserLibraryProvider, useUserLibraryContext } from './user-library-provider';

function Harness() {
  const library = useUserLibraryContext();
  return (
    <>
      <div>{library.loaded ? 'loaded' : 'pending'}</div>
      <output aria-label="counts">{JSON.stringify(library.collectionCounts)}</output>
      <output>{library.getLikedVideos('es').map(item => item.title).join(',')}</output>
      <output>{library.getPlaylists('es').map(item => item.title).join(',')}</output>
      <button type="button" onClick={() => { void library.createPlaylist('es', 'An earlier session draft'); }}>Create</button>
    </>
  );
}

const page = () => <UserLibraryProvider><Harness /></UserLibraryProvider>;

beforeEach(() => {
  state.owner = 'first-owner';
  state.api.getLikes.mockReset().mockResolvedValue({ likes: [] });
  state.api.getPlaylists.mockReset().mockResolvedValue({ playlists: [] });
  state.api.createPlaylist.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('dashboard reuses the user library provider', () => {
  it('does not read while offline and refreshes both feeds once on reconnect', async () => {
    const connection = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    state.api.getLikes.mockResolvedValue({ likes: [{ id: 1, l2: 'es', title: 'New liked video' }] });
    render(page());
    expect(state.api.getLikes).not.toHaveBeenCalled();
    expect(screen.getByLabelText('counts').textContent).toBe('{"playlists":null,"likedVideos":null}');
    expect(state.api.getPlaylists).not.toHaveBeenCalled();
    act(() => {
      connection.mockReturnValue(true);
      window.dispatchEvent(new Event('online'));
    });
    expect(await screen.findByText('New liked video')).toBeTruthy();
    expect(screen.getByLabelText('counts').textContent).toBe('{"playlists":0,"likedVideos":1}');
    expect(state.api.getLikes).toHaveBeenCalledTimes(1);
    expect(state.api.getPlaylists).toHaveBeenCalledTimes(1);
    expect(state.api.getPlaylists).toHaveBeenCalledWith('es');
  });

  it('distinguishes a failed collection read from a successful empty list', async () => {
    state.api.getLikes.mockRejectedValue(new Error('unavailable'));
    render(page());
    await screen.findByText('loaded');
    expect(screen.getByLabelText('counts').textContent).toBe('{"playlists":0,"likedVideos":null}');
  });

  it('rejects an old owner’s delayed library read and mutation', async () => {
    let finishOldList: (value: unknown) => void = () => {};
    let finishOldDraft: (value: unknown) => void = () => {};
    state.api.getLikes.mockImplementationOnce(() => new Promise(resolve => { finishOldList = resolve; }));
    state.api.createPlaylist.mockImplementationOnce(() => new Promise(resolve => { finishOldDraft = resolve; }));
    const view = render(page());
    await waitFor(() => expect(state.api.getLikes).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(state.api.createPlaylist).toHaveBeenCalledTimes(1);
    state.owner = 'second-owner';
    state.api.getLikes.mockResolvedValue({ likes: [{ id: 2, l2: 'es', title: 'Current liked video' }] });
    view.rerender(page());
    expect(screen.getByLabelText('counts').textContent).toBe('{"playlists":null,"likedVideos":null}');
    expect(await screen.findByText('Current liked video')).toBeTruthy();
    await act(async () => {
      finishOldList({ likes: [{ id: 1, l2: 'es', title: 'Previous owner’s like' }] });
      finishOldDraft({ id: 123 });
    });
    expect(screen.queryByText('Previous owner’s like')).toBeNull();
    expect(screen.queryByText('An earlier session draft')).toBeNull();
    expect(screen.getByText('Current liked video')).toBeTruthy();
  });
});
