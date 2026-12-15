import { normalizeSettingsV2, type SettingsV2 } from '@langplayer/shared';

/** localStorage key for the V2 settings blob (web). */
export const SETTINGS_STORAGE_KEY = 'lp_settings';

/**
 * Parse a `storage`-event value from another tab into settings.
 *
 * The settings blob is the cross-tab source of truth (SPEC-143). Only a
 * complete V2 blob is accepted: malformed JSON, a non-object, and anything
 * with a different schema version are ignored rather than normalized into a
 * defaults blob that could overwrite the user's settings.
 */
export function parseSettingsStorageValue(raw: string | null): SettingsV2 | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed === null ||
      typeof parsed !== 'object' ||
      (parsed as { v?: unknown }).v !== 2
    ) {
      return null;
    }
    return normalizeSettingsV2(parsed as Partial<SettingsV2>);
  } catch {
    return null;
  }
}

/**
 * LWW guard for cross-tab updates. `ts` is an ISO timestamp (comparable as a
 * string), and an equal timestamp is ignored so two tabs cannot bounce the
 * same blob between each other.
 */
export function isNewerSettings(
  incoming: SettingsV2,
  current: SettingsV2,
): boolean {
  return incoming.ts > current.ts;
}
