/**
 * Playhead publication for the watch screen.
 *
 * `YouTubePlayer` samples the iframe playhead every 125 ms while a video plays
 * (`pollIntervalMs`), so the highlighted transcript line can change on its cue
 * instead of up to half a second late. The expensive half is not the read — it
 * is publishing the value into React, which re-renders the whole watch screen
 * and the virtualized transcript list on every sample.
 *
 * So a sample is published only when the screen would actually look different:
 *
 * - the video is paused (a scrub or seek must paint immediately),
 * - the playhead moved backwards (a rewind),
 * - the next subtitle cue has been reached (the highlighted line changes),
 * - the published value is already `interval` old, which keeps the progress bar
 *   and auto-pause progressing (twice a second normally).
 *
 * The sampled value in between is not lost: the player keeps it on its own ref
 * (`getCurrentTime()`), which is what a rewind, a resume or a word lookup reads.
 *
 * Karaoke mode paints each word at a fraction of the line read from
 * `currentTime`, so it passes the shorter `KARAOKE_PUBLISH_INTERVAL`: four
 * updates a second still sweep the highlight smoothly without repainting the
 * screen eight times a second.
 */

/** Publish at least this often while playing, in seconds. */
export const PLAYHEAD_PUBLISH_INTERVAL = 0.45;

/** Publish at least this often while karaoke word highlighting is on. */
export const KARAOKE_PUBLISH_INTERVAL = 0.25;

export function shouldPublishPlayhead(
  published: number,
  sample: number,
  nextCue: number | undefined,
  playing: boolean,
  interval: number = PLAYHEAD_PUBLISH_INTERVAL,
): boolean {
  if (!playing) return true;
  if (sample < published) return true;
  if (sample - published >= interval) return true;
  // `nextCue > published` guards a duplicate cue time (two lines starting at
  // the same second): the cue can never be "ahead" of what is already shown,
  // and the interval above still publishes.
  return nextCue !== undefined && nextCue > published && sample >= nextCue;
}
