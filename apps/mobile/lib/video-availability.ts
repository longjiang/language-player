import type { YouTubeVideo } from '@langplayer/shared';
import { filterVideosWithAvailableCovers } from '@langplayer/utils';
import { log } from './logger';
import { videoCoverUrl } from './video-thumbnail';

/**
 * Drop videos whose YouTube cover image no longer exists (SPEC-138).
 *
 * A deleted or private video keeps its catalogue row (title, duration, level)
 * but YouTube stops serving its thumbnails: every size answers 404 with the
 * grey "…" placeholder. iOS would otherwise show a blank box, because
 * `RCTImageLoader` rejects any non-200 response.
 *
 * Call this with the page's own loading state in place, on the freshly fetched
 * page, so no card is painted and then removed. The probes ride along with the
 * fetch the screen already made and are bounded by `COVER_PROBE_BUDGET_MS`.
 *
 * Fail-open: a timeout, an offline device or a refused request keeps the video.
 * Only a 404/410 hides one.
 */
export async function dropUnavailableVideos(
  videos: YouTubeVideo[],
  options: { signal?: AbortSignal } = {},
): Promise<YouTubeVideo[]> {
  if (videos.length === 0) return videos;

  const hidden: string[] = [];
  const kept = await filterVideosWithAvailableCovers(videos, {
    // The same host the card's <Image> loads (no proxy on mobile).
    coverUrl: (youtubeId) => videoCoverUrl(youtubeId),
    method: 'HEAD',
    signal: options.signal,
    onUnavailable: (youtubeId) => hidden.push(youtubeId),
  });

  if (hidden.length > 0) {
    log(`[LP Mobile] hid ${hidden.length} video(s) with no cover image: ${hidden.join(', ')}`);
  }

  return kept;
}
