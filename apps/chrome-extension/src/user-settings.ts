/**
 * Authenticated settings transport (SPEC-135 EXT-30). Only the settings module
 * may reconcile/write the full row until the atomic leaf-patch API lands.
 */
import { authorizedFetch } from './auth';
import { API_BASE } from './api-config';
import { getOrCreateDeviceId } from '@langplayer/utils';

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
export async function putSettingsBlob(
  owner: string, blob: Record<string, unknown>, isCurrent: () => boolean,
): Promise<boolean> {
  try {
    const updatedAt = Date.parse(String(blob.ts ?? ''));
    if (!Number.isFinite(updatedAt) || updatedAt <= 0 || !isCurrent()) return false;
    const deviceId = await getOrCreateDeviceId({
      async getItem(key) {
        const stored = await chrome.storage.local.get(key);
        return typeof stored[key] === 'string' ? stored[key] : null;
      },
      async setItem(key, value) { await chrome.storage.local.set({ [key]: value }); },
    });
    const res = await authorizedFetch(`${API_BASE}/user-settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings_v2: blob, updatedAt, deviceId }),
    }, owner, isCurrent);
    return !!res?.ok;
  } catch {
    return false;
  }
}
