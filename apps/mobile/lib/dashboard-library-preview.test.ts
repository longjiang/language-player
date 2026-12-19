import { describe, expect, it } from 'vitest';
import {
  likedCards,
  likedPreviewImages,
  playlistCards,
  playlistPreviewImages,
  resolveLibraryPreview,
} from './dashboard-library-preview';

describe('native Dashboard user-library previews', () => {
  it('keeps only display metadata and the first video artwork for a playlist', () => {
    const cards = playlistCards([{
      id: 2, title: 'Lesson queue', l2: 'es', createdOn: '2026-12-01',
      videos: [
        { youtube_id: 'thumb-1', title: 'First title', duration: 'PT3M' },
        { youtube_id: 'not-prefetched', title: 'Second title' },
      ],
    }, { id: 3, title: 'Empty', videos: [] }]);
    expect(cards).toEqual([
      { id: 2, title: 'Lesson queue', count: 2, coverVideo: 'thumb-1', duration: 'PT3M' },
      { id: 3, title: 'Empty', count: 0, coverVideo: undefined, duration: undefined },
    ]);
    expect(playlistPreviewImages(cards)).toEqual([
      { id: 'thumb-1', url: 'https://img.youtube.com/vi/thumb-1/mqdefault.jpg' },
    ]);
  });

  it('identifies artwork by the current cover video, not the mutable playlist ID', () => {
    const first = playlistCards([{ id: 1, title: 'Playlist', videos: [{ youtube_id: 'old' }] }]);
    const next = playlistCards([{ id: 1, title: 'Playlist', videos: [{ youtube_id: 'new' }] }]);
    expect(playlistPreviewImages(first)[0]?.id).toBe('old');
    expect(playlistPreviewImages(next)[0]?.id).toBe('new');
  });

  it('does not retain tags, timestamps, or nonplayable rows in liked-video metadata', () => {
    const cards = likedCards([{
      id: 2, likeId: 15, l2Code: 'es', youtube_id: 'vid', title: 'Video', duration: 40,
      tags: 'private notes', createdOn: '2026-12-01',
    }, { id: 3, youtube_id: '' }]);
    expect(cards).toEqual([{ id: 2, youtube_id: 'vid', title: 'Video', duration: 40 }]);
    expect(likedPreviewImages(cards)[0]?.id).toBe('vid');
  });

  it('keeps last good through offline, refresh failure, and reconnect loading, but not successful empty', () => {
    const cached = [{ id: 2 }];
    expect(resolveLibraryPreview(true, { status: 'ready', items: [{ id: 3 }] }, cached))
      .toMatchObject({ items: cached, saved: true, offlineEmpty: false });
    expect(resolveLibraryPreview(false, { status: 'error' }, cached))
      .toMatchObject({ items: cached, saved: true, error: false });
    expect(resolveLibraryPreview(false, { status: 'loading' }, cached))
      .toMatchObject({ items: cached, saved: true, loading: false });
    expect(resolveLibraryPreview(false, { status: 'ready', items: [] }, cached))
      .toMatchObject({ items: [], saved: false, loading: false, error: false });
  });

  it('distinguishes first-visit offline from a verified empty result and a failed request', () => {
    expect(resolveLibraryPreview(true, { status: 'loading' })).toMatchObject({ offlineEmpty: true });
    expect(resolveLibraryPreview(true, { status: 'loading' }, [])).toMatchObject({ offlineEmpty: false, items: [] });
    expect(resolveLibraryPreview(false, { status: 'error' })).toMatchObject({ offlineEmpty: false, error: true });
  });
});
