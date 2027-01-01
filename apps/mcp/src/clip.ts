import type { SavedWordContext, SubtitleLine } from '../../../packages/shared/src/types';
import {
  buildPlaybackVideoFromContext,
  validateSavedWordSource,
} from '../../../packages/shared/src/saved-word-context';

export type Clip = {
  video: string;
  start: number;
  end: number;
  timing: 'duration' | 'next' | 'cue' | 'estimated';
};

export function subtitleClip(video: string, lines: SubtitleLine[], index: number): Clip | null {
  const line = lines[index];
  if (
    !line ||
    !Number.isFinite(line.starttime) ||
    line.starttime < 0 ||
    line.starttime >= 86400 ||
    !/^[\w-]{11}$/.test(video)
  )
    return null;
  const start = line.starttime;
  if (
    line.duration &&
    Number.isFinite(line.duration) &&
    line.duration > 0 &&
    start + line.duration > start
  )
    return { video, start, end: start + line.duration, timing: 'duration' };
  const next = lines.reduce(
    (end, l) => (l.starttime > start && l.starttime < end ? l.starttime : end),
    Infinity,
  );
  return Number.isFinite(next)
    ? { video, start, end: next, timing: 'next' }
    : { video, start, end: start + 5, timing: 'estimated' };
}

export function savedClip(ctx?: SavedWordContext): Clip | null {
  const video = buildPlaybackVideoFromContext(ctx);
  if (!video) return null;
  const cue = validateSavedWordSource(ctx?.source)?.location;
  if (cue?.kind !== 'cue' && ctx?.starttime == null) return null;
  const clip = subtitleClip(video.youtube_id, video.subs_l2, video.matchLineIndex);
  if (clip && cue?.kind === 'cue' && cue.endMs != null && cue.endMs > cue.startMs)
    return { ...clip, end: cue.endMs / 1000, timing: 'cue' };
  return clip;
}
