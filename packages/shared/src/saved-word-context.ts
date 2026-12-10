import type { SavedWordContext, SubsSearchVideo } from './types';

/**
 * Build a single-video `SubsSearchVideo` from a saved word's context so the
 * shared subs-search playback modal (`SubsSearchPlaybackModal`) can replay the
 * exact scene the word was saved from.
 *
 * Returns `null` when the context is not a video (or carries no `youtube_id`),
 * so callers can fall back to the non-playable source line.
 *
 * The context sentence becomes the one subtitle line, and `matchLineIndex` is
 * 0, so the modal cues/pauses the player exactly at `context.starttime` and
 * shows the sentence as the active subtitle — mirroring how a subs-search
 * result opens at its match line.
 */
export function buildPlaybackVideoFromContext(
  ctx: SavedWordContext | null | undefined,
): SubsSearchVideo | null {
  if (!ctx?.youtube_id) return null;
  return {
    id: 0,
    title: ctx.videoTitle ?? 'Video',
    youtube_id: ctx.youtube_id,
    subs_l2: [{ line: ctx.text ?? '', starttime: ctx.starttime ?? 0 }],
    matchLineIndex: 0,
  };
}

/** Which attribution a saved word's context renders (SPEC-066 §Card front). */
export type SavedWordSourceKind = 'video' | 'text' | 'none';

export interface SavedWordSourceInfo {
  /** `'video'` → video title, `'text'` → book/reader title, `'none'` → date only. */
  kind: SavedWordSourceKind;
  /** Title to render for `'video'` / `'text'`; absent for `'none'`. */
  title?: string;
  /** True when the context can be replayed — i.e. it carries a `youtube_id`. */
  replayable: boolean;
}

/**
 * Resolve how a saved word's source line should be attributed, shared by web
 * and mobile so the two surfaces cannot drift (they did: mobile required BOTH
 * `youtube_id` and `videoTitle`, so a context saved without a YouTube id — a
 * Netflix page via the Chrome extension, or the web player's overlay band —
 * lost its title and showed only the date).
 *
 * The title is INDEPENDENT of replayability: a video title is shown whenever
 * one was stored, while the play affordance appears only with a `youtube_id`
 * (the only field `buildPlaybackVideoFromContext` can build a video from).
 * A text title is the fallback when no video title is stored, matching the
 * pre-existing web order (video title → book title → date).
 */
export function resolveSavedWordSource(
  ctx: SavedWordContext | null | undefined,
): SavedWordSourceInfo {
  const replayable = !!ctx?.youtube_id;
  if (ctx?.videoTitle?.trim()) {
    return { kind: 'video', title: ctx.videoTitle, replayable };
  }
  if (ctx?.textTitle?.trim()) {
    return { kind: 'text', title: ctx.textTitle, replayable };
  }
  return { kind: 'none', replayable };
}
