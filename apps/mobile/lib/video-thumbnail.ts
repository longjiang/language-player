/**
 * YouTube cover-image URLs for the mobile app.
 *
 * Mobile has no same-origin asset proxy (unlike web — ADR-0046 covers the
 * browser only), so covers are loaded straight from YouTube's image host, which
 * is also the host the availability probe in `lib/video-availability.ts`
 * queries (SPEC-138). Keeping the URL in one place means the image the card
 * renders and the URL the probe asks about can never drift apart.
 */

/** Cover quality used by the video cards. 320×180 for a live video. */
export type CoverQuality = 'mqdefault' | 'hqdefault' | 'maxresdefault';

/**
 * Build the cover URL for a YouTube id.
 *
 * `img.youtube.com` is the host the mobile cards have always loaded from (web
 * reaches the same CDN through its own proxy). A video that was deleted or made
 * private answers **404** for every quality with the same 120×90 grey
 * placeholder; that status is what marks it unavailable.
 */
export function videoCoverUrl(youtubeId: string, quality: CoverQuality = 'mqdefault'): string {
  return `https://img.youtube.com/vi/${encodeURIComponent(youtubeId)}/${quality}.jpg`;
}
