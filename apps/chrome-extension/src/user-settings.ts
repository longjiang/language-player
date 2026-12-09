/**
 * The synced `SettingsV2` row (`GET`/`PUT /user-settings`), shared by the
 * settings module and the promo-dismissal module so neither invents its own
 * blob (SPEC-039 5.2; SPEC-086 §4.1; SPEC-135 EXT-30).
 */

import { authorizedFetch } from './auth';
import { API_BASE } from './api-config';

/** Fetch the `settings_v2` blob, or null when signed out/offline. */
export async function fetchSettingsBlob(): Promise<Record<string, unknown> | null> {
  try {
    const res = await authorizedFetch(`${API_BASE}/user-settings`);
    if (!res?.ok) return null;
    const body = await res.json();
    const blob = body?.settings_v2;
    return blob && typeof blob === 'object' ? (blob as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Write the `settings_v2` blob (last-write-wins by `updatedAt`). */
export async function putSettingsBlob(blob: Record<string, unknown>): Promise<boolean> {
  try {
    const res = await authorizedFetch(`${API_BASE}/user-settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings_v2: blob, updatedAt: Date.now() }),
    });
    return !!res?.ok;
  } catch {
    return false;
  }
}
