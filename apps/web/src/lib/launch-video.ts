import bundled from '@/data/launch-video-manifest.json';
import { SUPPORTED_L1S } from '@langplayer/shared';

export type LaunchChapter = 'subtitles' | 'word' | 'reading' | 'review';
export type LaunchQuality = 'normal' | 'low';

export interface LaunchVideoEntry {
  locale: string;
  label: string;
  audioLocale: string;
  durationMs: number;
  sources: Record<LaunchQuality, string>;
  captions: string;
  transcript: Array<{ startMs: number; endMs: number; text: string }>;
  chapters: Record<LaunchChapter, number>;
}

export const launchManifest: { version: string; entries: LaunchVideoEntry[] } = bundled;

export const launchMediaBase =
  process.env.NEXT_PUBLIC_LAUNCH_MEDIA_BASE_URL ??
  `https://server.chinesezerotohero.com/data/launch-video/${launchManifest.version}/`;
export const launchMediaFallback = process.env.NEXT_PUBLIC_LAUNCH_MEDIA_FALLBACK_BASE_URL;

/** Explicit choices survive a UI-locale change. Only published entries appear. */
export function resolveLaunchVideo(
  locale: string,
  manual: string | null,
  entries = launchManifest.entries,
): LaunchVideoEntry | undefined {
  return (
    (manual ? entries.find((entry) => entry.locale === manual) : undefined) ??
    entries.find((entry) => entry.locale === locale) ??
    (locale === 'zh-Hant' ? entries.find((entry) => entry.locale === 'zh-Hans') : undefined) ??
    entries.find((entry) => entry.locale === 'en')
  );
}

export function launchVideoURL(entry: LaunchVideoEntry, quality: LaunchQuality, fallback = false): string {
  const base = fallback && launchMediaFallback ? launchMediaFallback : launchMediaBase;
  return base.replace(/\/$/, '') + '/' + entry.sources[quality];
}

export function launchClock(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
function vttClock(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, '0')).join(':') + '.' + String(ms % 1000).padStart(3, '0');
}
/** Track is created on activation from the page-bundled reviewed transcript;
 * captions/transcript still exist if the video host is unreachable. */
export function launchVtt(entry: LaunchVideoEntry): string {
  return 'WEBVTT\n\n' + entry.transcript.map((cue) =>
    vttClock(cue.startMs) + ' --> ' + vttClock(cue.endMs) + '\n' + cue.text.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '\n'
  ).join('\n');
}

export function initialLaunchQuality(): LaunchQuality {
  if (typeof navigator === 'undefined') return 'normal';
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return connection?.saveData ? 'low' : 'normal';
}

export function validLaunchEntry(entry: LaunchVideoEntry): boolean {
  if (!SUPPORTED_L1S.includes(entry.locale as (typeof SUPPORTED_L1S)[number])) return false;
  if (!Number.isInteger(entry.durationMs) || entry.durationMs <= 0) return false;
  if (entry.sources.normal !== entry.locale + '-720.mp4' || entry.sources.low !== entry.locale + '-540.mp4' || entry.captions !== entry.locale + '.vtt') return false;
  const chapters = [entry.chapters.subtitles, entry.chapters.word, entry.chapters.reading, entry.chapters.review];
  return chapters.every((ms, i) => Number.isInteger(ms) && ms >= 0 && ms < entry.durationMs && (!i || ms > chapters[i - 1]!)) &&
    entry.transcript.length > 0 && entry.transcript.every((cue, i) =>
      Number.isInteger(cue.startMs) && Number.isInteger(cue.endMs) && cue.startMs >= 0 && cue.endMs > cue.startMs &&
      cue.endMs <= entry.durationMs + 100 && Boolean(cue.text.trim()) && (!i || cue.startMs >= entry.transcript[i - 1]!.startMs));
}
