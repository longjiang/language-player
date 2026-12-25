import type { SubtitleLine, SubtitleSyncedLine } from '@langplayer/shared';

/** ADR-0067: the free preview must be bounded before requesting translation,
 * including legacy callers that still receive a longer transcript. */
export const FREE_TRANSCRIPT_LINES = 10;
export function subtitleTranslationInput(lines: SubtitleSyncedLine[], isPro: boolean): SubtitleLine[] {
  return (isPro ? lines : lines.slice(0, FREE_TRANSCRIPT_LINES)).map(
    line => ({line: line.l2Line, starttime: line.starttime}),
  );
}
