/**
 * Dismissal state for cross-surface promos in the extension (SPEC-133 §9.5).
 *
 * The dismissal map lives in the synced `SettingsV2` blob
 * (`promoDismissals`, keyed `<scope>:<promoId>`), so a dismissal made here is
 * honoured on the web too — both are the `browser` scope. Reads are cached in
 * `chrome.storage.local` so the banner never flashes before it hides; writes
 * are best-effort and never block the UI.
 */

import {
  PROMO_IDS,
  isPromoDismissed,
  withPromoDismissed,
  type PromoDismissals,
} from '@langplayer/shared';
import { authorizedFetch } from './auth';
import { API_BASE } from './api-config';
import { log } from './i18n';

const CACHE_KEY = 'lpPromoDismissals';

/** The promo this module owns today. */
export const REVIEW_BANNER_PROMO = PROMO_IDS.extensionReviewBanner;

/** Read the cached map (synchronous cache, asynchronous freshness). */
export async function readCachedDismissals(): Promise<PromoDismissals> {
  try {
    const stored = await chrome.storage.local.get(CACHE_KEY);
    const value = stored?.[CACHE_KEY];
    return value && typeof value === 'object' ? (value as PromoDismissals) : {};
  } catch {
    return {};
  }
}

async function writeCachedDismissals(next: PromoDismissals): Promise<void> {
  try {
    await chrome.storage.local.set({ [CACHE_KEY]: next });
  } catch {
    // Cache is an optimisation; the synced blob is the source of truth.
  }
}

/** Fetch `SettingsV2` from the Flask gateway, or null when signed out/offline. */
async function fetchSettingsV2(): Promise<Record<string, unknown> | null> {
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

/**
 * The dismissals for this account: the cached map immediately, refreshed from
 * the synced blob when the user is signed in.
 */
export async function loadPromoDismissals(): Promise<PromoDismissals> {
  const cached = await readCachedDismissals();
  const blob = await fetchSettingsV2();
  const remote = (blob?.promoDismissals ?? null) as PromoDismissals | null;
  if (!remote) return cached;

  // Union, newest timestamp wins for a shared key.
  const merged: PromoDismissals = { ...cached };
  for (const [key, at] of Object.entries(remote)) {
    const existing = merged[key];
    if (!existing || String(at) > String(existing)) merged[key] = at;
  }
  await writeCachedDismissals(merged);
  return merged;
}

export async function isPromoDismissedForAccount(
  promo: { id: string; scope: 'browser' | 'mobile' },
): Promise<boolean> {
  const dismissals = await loadPromoDismissals();
  return isPromoDismissed(dismissals, promo);
}

/**
 * Record a dismissal and persist it to the synced settings blob.
 *
 * The write is read-modify-write on the blob the server just returned: the
 * extension does not keep its own copy of the user's settings, so it must not
 * invent one. `updatedAt` is "now" so the write wins last-write-wins, and the
 * tiny race with another device's simultaneous settings change is accepted
 * (§9.5) — a dismissal is never the thing that matters most.
 */
export async function dismissPromoForAccount(
  promo: { id: string; scope: 'browser' | 'mobile' },
): Promise<void> {
  const cached = await readCachedDismissals();
  const next = withPromoDismissed(cached, promo);
  await writeCachedDismissals(next);

  const blob = await fetchSettingsV2();
  if (!blob) {
    log('[LP Extension] promo: dismissal cached locally only', { promo: promo.id });
    return;
  }

  const updated = {
    ...blob,
    ts: new Date().toISOString(),
    promoDismissals: withPromoDismissed(
      (blob.promoDismissals ?? null) as PromoDismissals | null,
      promo,
    ),
  };

  try {
    const res = await authorizedFetch(`${API_BASE}/user-settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings_v2: updated, updatedAt: Date.now() }),
    });
    log('[LP Extension] promo: dismissal saved', { promo: promo.id, ok: !!res?.ok });
  } catch {
    log('[LP Extension] promo: dismissal will stay local', { promo: promo.id });
  }
}
