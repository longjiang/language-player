import type { YouTubeVideo } from '@langplayer/shared';
import { filterVideosWithAvailableCovers } from '@langplayer/utils';
import { youtubeThumbnail } from './video-service';
import { log } from './logger';

/**
 * Drop videos whose YouTube cover image no longer exists (SPEC-138).
 *
 * A deleted or private video keeps answering 200 for its watch page metadata
 * but its thumbnails are gone: every size answers 404 with the grey "…"
 * placeholder. This probes a freshly fetched page and returns the videos the
 * grid should render, so no card is ever painted and then removed.
 *
 * Call it with the page's own loading state in place — the probes (bounded by
 * `COVER_PROBE_BUDGET_MS`) ride along with the fetch the screen already made.
 *
 * Fail-open: a probe that times out, is offline, or is refused (403/429/5xx)
 * keeps its video. Only a 404/410 hides one.
 *
 * The URL is the same-origin asset proxy, never `img.youtube.com` directly
 * (ADR-0046 — that host is blocked in mainland China). In production the proxy
 * path is a Netlify CDN rewrite, so a probe costs no function invocation
 * (SPEC-108) and shares the `<img>`'s cached object.
 */
export async function dropUnavailableVideos(
  videos: YouTubeVideo[],
  options: { signal?: AbortSignal } = {},
): Promise<YouTubeVideo[]> {
  if (videos.length === 0) return videos;

  const hidden: string[] = [];
  const kept = await filterVideosWithAvailableCovers(videos, {
    coverUrl: (youtubeId) => youtubeThumbnail(youtubeId),
    signal: options.signal,
    onUnavailable: (youtubeId) => hidden.push(youtubeId),
  });

  if (hidden.length > 0) {
    log(`[LP Web] hid ${hidden.length} video(s) with no cover image: ${hidden.join(', ')}`);
  }

  return kept;
}
