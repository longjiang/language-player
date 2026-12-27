/**
 * Authenticated settings transport (SPEC-135 EXT-30). Only the settings module
 * may dispatch explicit field edits.
 */
import { authorizedFetch } from './auth';
import { API_BASE } from './api-config';
import { acknowledgesSettings, type SettingsChange, type SettingsV2 } from '@langplayer/shared';

export type SettingsBlobRead =
  | { status: 'existing'; blob: Record<string, unknown> }
  | { status: 'absent' }
  | { status: 'unknown' };

/** A successful JSON response explicitly containing null confirms absence.
 * A failed, malformed, authenticated-owner-mismatched read never does. */
export async function fetchSettingsBlob(owner: string): Promise<SettingsBlobRead> {
  try {
    const res = await authorizedFetch(`${API_BASE}/user-settings`, {}, owner);
    if (!res?.ok) return { status: 'unknown' };
    const body = await res.json();
    const blob = body?.settings_v2;
    if (blob === null) return { status: 'absent' };
    if (blob && typeof blob === 'object' && !Array.isArray(blob)) {
      return { status: 'existing', blob: blob as Record<string, unknown> };
    }
    return { status: 'unknown' };
  } catch {
    return { status: 'unknown' };
  }
}

/** Only a settings reconciliation based on a confirmed GET may call this.
 * The transport checks owner again on both original and refreshed dispatch. */
export async function patchSettingsFields(
  owner: string, changes: SettingsChange[], isCurrent: () => boolean,
): Promise<SettingsV2 | null> {
  try {
    if (!changes.length || !isCurrent()) return null;
    const res = await authorizedFetch(`${API_BASE}/user-settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ owner, changes }),
    }, owner, isCurrent);
    if (!res?.ok) return null;
    const body = await res.json();
    return acknowledgesSettings(body, changes) ? body.settings_v2 : null;
  } catch {
    return null;
  }
}
