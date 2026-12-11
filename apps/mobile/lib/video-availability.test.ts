import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCoverAvailabilityCache } from '@langplayer/utils';
import { dropUnavailableVideos } from './video-availability';
import { videoCoverUrl } from './video-thumbnail';
import type { YouTubeVideo } from '@langplayer/shared';

const video = (youtubeId: string) => ({ youtube_id: youtubeId } as YouTubeVideo);

interface Call {
  url: string;
  method: string;
}

function stubFetch(statusByUrl: Record<string, number>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, method: init?.method ?? 'GET' });
      return { status: statusByUrl[url] ?? 200, body: null } as unknown as Response;
    }),
  );
  return calls;
}

beforeEach(() => {
  clearCoverAvailabilityCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  clearCoverAvailabilityCache();
});

describe('videoCoverUrl', () => {
  it('builds the same host the card loads, at the card quality', () => {
    expect(videoCoverUrl('dQw4w9WgXcQ')).toBe(
      'https://img.youtube.com/vi/dQw4w9WgXcQ/mqdefault.jpg',
    );
  });

  it('encodes the id so a malformed value cannot change the path', () => {
    expect(videoCoverUrl('a/b')).toBe('https://img.youtube.com/vi/a%2Fb/mqdefault.jpg');
  });
});

describe('dropUnavailableVideos', () => {
  it('probes the cover URL with HEAD', async () => {
    const calls = stubFetch({ [videoCoverUrl('alive')]: 200 });

    await dropUnavailableVideos([video('alive')]);

    expect(calls).toEqual([{ url: videoCoverUrl('alive'), method: 'HEAD' }]);
  });

  it('drops 404/410 covers and keeps everything else', async () => {
    stubFetch({
      [videoCoverUrl('alive')]: 200,
      [videoCoverUrl('deleted')]: 404,
      [videoCoverUrl('gone')]: 410,
      [videoCoverUrl('offline')]: 503,
    });

    const kept = await dropUnavailableVideos([
      video('alive'),
      video('deleted'),
      video('gone'),
      video('offline'),
    ]);

    expect(kept.map((v) => v.youtube_id)).toEqual(['alive', 'offline']);
  });

  it('keeps a page when the probe cannot reach YouTube at all', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network down');
      }),
    );
    const videos = ['a', 'b'].map(video);

    await expect(dropUnavailableVideos(videos)).resolves.toEqual(videos);
  });

  it('does not re-probe a video it already judged', async () => {
    const calls = stubFetch({ [videoCoverUrl('deleted')]: 404 });
    const videos = [video('deleted')];

    await dropUnavailableVideos(videos);
    await dropUnavailableVideos(videos);

    expect(calls).toHaveLength(1);
  });
});
