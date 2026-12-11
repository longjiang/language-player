import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCoverAvailabilityCache } from '@langplayer/utils';
import { dropUnavailableVideos } from './video-availability';
import type { YouTubeVideo } from '@langplayer/shared';

const video = (youtubeId: string) => ({ youtube_id: youtubeId } as YouTubeVideo);

/** The proxy path `youtubeThumbnail` builds for an id. */
const proxyPath = (youtubeId: string) =>
  `/api/asset-proxy/img.youtube.com/vi/${youtubeId}/mqdefault.jpg`;

interface Call {
  url: string;
  method: string;
}

function stubFetch(statusByPath: Record<string, number>) {
  const calls: Call[] = [];
  const impl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? 'GET' });
    return { status: statusByPath[url] ?? 200, body: null } as unknown as Response;
  });
  vi.stubGlobal('fetch', impl);
  return calls;
}

beforeEach(() => {
  clearCoverAvailabilityCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  clearCoverAvailabilityCache();
});

describe('dropUnavailableVideos', () => {
  it('probes the same-origin asset proxy with HEAD, never img.youtube.com', async () => {
    const calls = stubFetch({ [proxyPath('alive')]: 200 });

    await dropUnavailableVideos([video('alive')]);

    expect(calls).toEqual([{ url: proxyPath('alive'), method: 'HEAD' }]);
    // ADR-0046: the browser must not request a blocked host directly.
    expect(calls[0]!.url.startsWith('/api/asset-proxy/')).toBe(true);
  });

  it('drops a 404 cover and keeps the rest in order', async () => {
    stubFetch({
      [proxyPath('alive')]: 200,
      [proxyPath('deleted')]: 404,
      [proxyPath('rate-limited')]: 429,
    });

    const kept = await dropUnavailableVideos([
      video('alive'),
      video('deleted'),
      video('rate-limited'),
    ]);

    expect(kept.map((v) => v.youtube_id)).toEqual(['alive', 'rate-limited']);
  });

  it('returns an empty page untouched without probing', async () => {
    const calls = stubFetch({});

    await expect(dropUnavailableVideos([])).resolves.toEqual([]);
    expect(calls).toEqual([]);
  });

  it('does not re-probe a video it already judged', async () => {
    const calls = stubFetch({ [proxyPath('deleted')]: 404 });
    const videos = [video('deleted')];

    await dropUnavailableVideos(videos);
    const kept = await dropUnavailableVideos(videos);

    expect(calls).toHaveLength(1);
    expect(kept).toEqual([]);
  });
});
