import { baseCode } from '@/lib/language-data';

/**
 * Local-only memory of the last live TV channel the learner was watching.
 * Deliberately localStorage-only: it is a device preference, not account data
 * and must not be synced through settings.
 */
export function liveTvLastChannelKey(l2Code: string): string {
  return `lp:live-tv:last-channel:v1:${baseCode(l2Code)}`;
}

export function readLiveTvLastChannel(l2Code: string): number | null {
  try {
    const raw = localStorage.getItem(liveTvLastChannelKey(l2Code));
    if (raw == null) return null;
    const id = Number(raw);
    return Number.isFinite(id) ? id : null;
  } catch {
    return null;
  }
}

export function writeLiveTvLastChannel(l2Code: string, channelId: number): void {
  try {
    localStorage.setItem(liveTvLastChannelKey(l2Code), String(channelId));
  } catch {
    // Private mode/storage pressure: last-channel memory is best-effort.
  }
}
