/**
 * Local-only memory of the last live TV channel the learner was watching
 * (SPEC-146 follow-up § Live TV local memory).
 *
 * Deliberately device-local (AsyncStorage on mobile, the platform equivalent
 * of web's localStorage): a device preference, never part of `lp_settings` and
 * never synced. Both the dashboard widget and the full Live TV page read and
 * write the same per-L2 key.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { baseCode } from '@langplayer/utils';

export function liveTvLastChannelKey(l2Code: string): string {
  return `lp:live-tv:last-channel:v1:${baseCode(l2Code)}`;
}

export async function readLiveTvLastChannel(l2Code: string): Promise<number | null> {
  try {
    const raw = await AsyncStorage.getItem(liveTvLastChannelKey(l2Code));
    if (raw == null) return null;
    const id = Number(raw);
    return Number.isFinite(id) ? id : null;
  } catch {
    return null;
  }
}

export async function writeLiveTvLastChannel(l2Code: string, channelId: number): Promise<void> {
  try {
    await AsyncStorage.setItem(liveTvLastChannelKey(l2Code), String(channelId));
  } catch {
    // Storage unavailable: last-channel memory is best-effort.
  }
}
