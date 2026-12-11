import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearCoverAvailabilityCache,
  filterVideosWithAvailableCovers,
  getCachedCoverAvailability,
  probeCoverAvailability,
  rememberCoverAvailability,
} from './video-availability';

/** A scripted `fetch` stand-in: per-URL status, or a throw / a hang. */
type Reply = { status: number } | 'throw' | 'hang';

interface ReplyResponse {
  status: number;
  body: { cancel: () => Promise<void> } | null;
}

function fakeFetch(replies: Record<string, Reply>, delayMs = 5) {
  const calls: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const cancelled: string[] = [];

  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    const reply = replies[url];
    if (reply === 'hang') {
      // Mirror real fetch: an aborted signal rejects the pending request.
      return new Promise<never>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    }
    if (reply === 'throw') throw new Error('network down');
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    inFlight -= 1;
    const body = {
      cancel: async () => {
        cancelled.push(url);
      },
    };
    return { status: reply?.status ?? 200, body } as unknown as ReplyResponse;
  }) as unknown as typeof fetch;

  return { impl, calls, cancelled, maxInFlight: () => maxInFlight };
}

const coverUrl = (youtubeId: string) => `https://i.ytimg.com/vi/${youtubeId}/mqdefault.jpg`;
const video = (youtubeId: string) => ({ youtube_id: youtubeId });

beforeEach(() => {
  clearCoverAvailabilityCache();
});

afterEach(() => {
  clearCoverAvailabilityCache();
  vi.restoreAllMocks();
});

describe('probeCoverAvailability', () => {
  it('maps 2xx to available', async () => {
    const { impl } = fakeFetch({ [coverUrl('a')]: { status: 200 } });
    await expect(probeCoverAvailability(coverUrl('a'), { fetchImpl: impl })).resolves.toBe(
      'available',
    );
  });

  it('maps 404 and 410 to unavailable', async () => {
    const gone = fakeFetch({ [coverUrl('a')]: { status: 404 } });
    await expect(
      probeCoverAvailability(coverUrl('a'), { fetchImpl: gone.impl }),
    ).resolves.toBe('unavailable');

    const gonePermanently = fakeFetch({ [coverUrl('b')]: { status: 410 } });
    await expect(
      probeCoverAvailability(coverUrl('b'), { fetchImpl: gonePermanently.impl }),
    ).resolves.toBe('unavailable');
  });

  it('treats other statuses as unknown (fail open)', async () => {
    for (const status of [403, 429, 500, 503]) {
      const { impl } = fakeFetch({ [coverUrl('a')]: { status } });
      await expect(probeCoverAvailability(coverUrl('a'), { fetchImpl: impl })).resolves.toBe(
        'unknown',
      );
    }
  });

  it('treats a thrown request (offline, blocked host) as unknown', async () => {
    const { impl } = fakeFetch({ [coverUrl('a')]: 'throw' });
    await expect(probeCoverAvailability(coverUrl('a'), { fetchImpl: impl })).resolves.toBe(
      'unknown',
    );
  });

  it('treats a timeout as unknown', async () => {
    const { impl } = fakeFetch({ [coverUrl('a')]: 'hang' });
    await expect(
      probeCoverAvailability(coverUrl('a'), { fetchImpl: impl, timeoutMs: 30 }),
    ).resolves.toBe('unknown');
  });

  it('probes with HEAD by default and cancels a GET body', async () => {
    const head = fakeFetch({ [coverUrl('a')]: { status: 200 } });
    await probeCoverAvailability(coverUrl('a'), { fetchImpl: head.impl });
    expect(head.calls).toEqual([`HEAD ${coverUrl('a')}`]);

    const get = fakeFetch({ [coverUrl('a')]: { status: 200 } });
    await probeCoverAvailability(coverUrl('a'), { fetchImpl: get.impl, method: 'GET' });
    expect(get.calls).toEqual([`GET ${coverUrl('a')}`]);
    expect(get.cancelled).toEqual([coverUrl('a')]);
  });
});

describe('filterVideosWithAvailableCovers', () => {
  it('drops only the ids whose cover is 404/410 and preserves order', async () => {
    const replies: Record<string, Reply> = {
      [coverUrl('alive')]: { status: 200 },
      [coverUrl('deleted')]: { status: 404 },
      [coverUrl('blocked')]: { status: 403 },
      [coverUrl('gone')]: { status: 410 },
    };
    const { impl } = fakeFetch(replies);
    const videos = ['alive', 'deleted', 'blocked', 'gone'].map(video);

    const kept = await filterVideosWithAvailableCovers(videos, { coverUrl, fetchImpl: impl });

    expect(kept.map((v) => v.youtube_id)).toEqual(['alive', 'blocked']);
  });

  it('keeps everything when every probe fails (offline / blocked host)', async () => {
    const { impl } = fakeFetch({
      [coverUrl('a')]: 'throw',
      [coverUrl('b')]: 'throw',
    });
    const videos = ['a', 'b'].map(video);

    const kept = await filterVideosWithAvailableCovers(videos, { coverUrl, fetchImpl: impl });

    expect(kept).toEqual(videos);
  });

  it('reports each unavailable id with the URL that was probed', async () => {
    const { impl } = fakeFetch({
      [coverUrl('alive')]: { status: 200 },
      [coverUrl('deleted')]: { status: 404 },
    });
    const onUnavailable = vi.fn();

    await filterVideosWithAvailableCovers(['alive', 'deleted'].map(video), {
      coverUrl,
      fetchImpl: impl,
      onUnavailable,
    });

    expect(onUnavailable).toHaveBeenCalledTimes(1);
    expect(onUnavailable).toHaveBeenCalledWith('deleted', coverUrl('deleted'));
  });

  it('probes an id repeated in a page only once', async () => {
    const { impl, calls } = fakeFetch({ [coverUrl('a')]: { status: 404 } });

    const kept = await filterVideosWithAvailableCovers(['a', 'a', 'a'].map(video), {
      coverUrl,
      fetchImpl: impl,
    });

    expect(calls).toHaveLength(1);
    expect(kept).toEqual([]);
  });

  it('caps probes in flight at the requested concurrency', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    const replies: Record<string, Reply> = {};
    for (const id of ids) replies[coverUrl(id)] = { status: 200 };
    const { impl, maxInFlight } = fakeFetch(replies, 10);

    await filterVideosWithAvailableCovers(ids.map(video), {
      coverUrl,
      fetchImpl: impl,
      concurrency: 2,
    });

    expect(maxInFlight()).toBeLessThanOrEqual(2);
  });

  it('gives up at the budget and keeps the unresolved videos', async () => {
    const { impl } = fakeFetch({
      [coverUrl('hangs')]: 'hang',
      [coverUrl('alive')]: { status: 200 },
    });

    const started = Date.now();
    const kept = await filterVideosWithAvailableCovers(['hangs', 'alive'].map(video), {
      coverUrl,
      fetchImpl: impl,
      budgetMs: 60,
      timeoutMs: 10_000,
      concurrency: 2,
    });

    expect(Date.now() - started).toBeLessThan(2000);
    // The hung probe is unknown — kept, not hidden.
    expect(kept.map((v) => v.youtube_id)).toEqual(['hangs', 'alive']);
  });

  it('stops probing when the caller aborts', async () => {
    const { impl, calls } = fakeFetch({ [coverUrl('a')]: { status: 200 } });
    const controller = new AbortController();
    controller.abort();

    const kept = await filterVideosWithAvailableCovers(['a'].map(video), {
      coverUrl,
      fetchImpl: impl,
      signal: controller.signal,
    });

    expect(calls).toEqual([]);
    expect(kept.map((v) => v.youtube_id)).toEqual(['a']);
  });
});

describe('cover verdict cache', () => {
  it('does not re-probe a settled id', async () => {
    const { impl, calls } = fakeFetch({
      [coverUrl('alive')]: { status: 200 },
      [coverUrl('deleted')]: { status: 404 },
    });
    const videos = ['alive', 'deleted'].map(video);

    await filterVideosWithAvailableCovers(videos, { coverUrl, fetchImpl: impl });
    expect(calls).toHaveLength(2);

    const kept = await filterVideosWithAvailableCovers(videos, { coverUrl, fetchImpl: impl });

    expect(calls).toHaveLength(2); // second page load: no requests
    expect(kept.map((v) => v.youtube_id)).toEqual(['alive']);
  });

  it('never caches an unknown verdict, so a transient failure is retried', async () => {
    const failing = fakeFetch({ [coverUrl('a')]: 'throw' });
    await filterVideosWithAvailableCovers(['a'].map(video), {
      coverUrl,
      fetchImpl: failing.impl,
    });
    expect(getCachedCoverAvailability('a')).toBe('unknown');

    const working = fakeFetch({ [coverUrl('a')]: { status: 404 } });
    const kept = await filterVideosWithAvailableCovers(['a'].map(video), {
      coverUrl,
      fetchImpl: working.impl,
    });

    expect(working.calls).toHaveLength(1);
    expect(kept).toEqual([]);
  });

  it('exposes the recorded verdict and clears it on request', () => {
    rememberCoverAvailability('a', 'unavailable');
    rememberCoverAvailability('b', 'unknown');

    expect(getCachedCoverAvailability('a')).toBe('unavailable');
    expect(getCachedCoverAvailability('b')).toBe('unknown');
    expect(getCachedCoverAvailability('never-probed')).toBe('unknown');

    clearCoverAvailabilityCache();
    expect(getCachedCoverAvailability('a')).toBe('unknown');
  });
});
