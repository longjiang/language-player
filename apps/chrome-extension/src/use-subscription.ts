/**
 * useSubscription — check if the authenticated user has a Pro subscription.
 *
 * Calls GET /user-subscription with the stored Supabase JWT (the Flask
 * endpoint resolves the user from the verified `sub` claim — SPEC-039).
 * Mirrors web/mobile: Pro = lifetime OR a non-free, unexpired subscription
 * (ARCH-022 / ADR-0034).
 *
 * SPEC-135 EXT-5: a check that did not really happen (offline, background
 * relay failure, non-2xx, unparseable body) must never downgrade a Pro
 * learner. The response is interpreted by the shared, unit-tested
 * `classifySubscriptionResponse` (SPEC-053) and the last known plan is kept
 * in `chrome.storage.local` per user id, so the first paint of a Pro learner
 * is Pro even before the network check resolves.
 */

import { useState, useEffect, useCallback } from 'react';
import { classifySubscriptionResponse } from '@langplayer/utils';
import { authorizedFetch, getAuthState } from './auth';
import { API_BASE } from './api-config';
import { log, logwarn } from './i18n';

interface SubscriptionInfo {
  id?: number;
  type?: string;
  expires_on?: string | null;
  payment_processor?: string;
  payment_customer_id?: string;
  status?: string;
}

export interface UseSubscriptionResult {
  confirmed: boolean;
  generation: number;
  isPro: boolean;
  isLifetime: boolean;
  /** True until the first authoritative answer (or the cached plan) is known.
   *  Surfaces must render their loading state, not the free state, while it is
   *  true. */
  loading: boolean;
  /** Inverse of `loading`, kept as a positive flag for gating code. */
  loaded: boolean;
  isExpired: boolean;
  sub: SubscriptionInfo | null;
}

// ── Shared, per-context store ──────────────────────────────────────────────
// Several components (transcript, dictionary modal, line explanation) call
// the hook in the same JS context. They all read this one state and share one
// in-flight check, so the extension fires a single /user-subscription request
// per context instead of one per component (SPEC-135 EXT-5).

const CACHE_KEY = 'lpv_subscription_cache';

interface CachedPlan {
  userId: string;
  sub: SubscriptionInfo | null;
  checkedAt: number;
}

interface SubState {
  confirmed: boolean;
  generation: number;
  loaded: boolean;
  isPro: boolean;
  isLifetime: boolean;
  isExpired: boolean;
  sub: SubscriptionInfo | null;
}

const EMPTY_STATE: SubState = {
  loaded: false,
  confirmed: false,
  generation: 0,
  isPro: false,
  isLifetime: false,
  isExpired: false,
  sub: null,
};

let state: SubState = { ...EMPTY_STATE };
const listeners = new Set<() => void>();
let loadPromise: Promise<void> | null = null;
/** When the last check resolved, so a second component mounting a second later
 *  reuses the answer instead of firing a redundant request. */
let lastCheckAt = 0;
const MIN_CHECK_INTERVAL_MS = 60_000;

function publish(patch: Partial<SubState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

/** Derive the Pro flags from a subscription record (same rule as web/mobile). */
function derive(sub: SubscriptionInfo | null): Omit<SubState, 'loaded' | 'confirmed' | 'generation'> {
  const planType = sub?.type ?? 'free';
  const lifetime = planType === 'lifetime';
  const expiresOn = sub?.expires_on
    ? new Date(String(sub.expires_on).replace(' ', 'T'))
    : null;
  const expired = expiresOn ? expiresOn < new Date() : false;
  return {
    sub,
    isLifetime: lifetime,
    isExpired: expired,
    isPro: lifetime || (expiresOn !== null && !expired),
  };
}

async function readCachedPlan(): Promise<CachedPlan | null> {
  try {
    const stored = await chrome.storage.local.get(CACHE_KEY);
    const value = stored?.[CACHE_KEY] as CachedPlan | undefined;
    if (value && typeof value === 'object' && typeof value.userId === 'string') {
      return value;
    }
  } catch {
    // Storage is best-effort.
  }
  return null;
}

async function writeCachedPlan(userId: string, sub: SubscriptionInfo | null): Promise<void> {
  try {
    await chrome.storage.local.set({
      [CACHE_KEY]: { userId, sub, checkedAt: Date.now() } satisfies CachedPlan,
    });
  } catch {
    // Storage is best-effort.
  }
}

async function clearCachedPlan(): Promise<void> {
  try {
    await chrome.storage.local.remove(CACHE_KEY);
  } catch {
    // Storage is best-effort.
  }
}

/**
 * Run one authoritative check. `sub` / `none` are the server's answers and
 * replace the state; `failed` keeps whatever we already knew (the hydrated
 * cache or the previous check), which is the SPEC-053 rule.
 */
async function checkSubscription(generation: number): Promise<void> {
  const auth = await getAuthState();
  if (generation !== state.generation) return;
  if (!auth) {
    // Logged out is authoritative: a signed-out learner is free.
    await clearCachedPlan();
    if (generation !== state.generation) return;
    publish({ ...derive(null), loaded: true, confirmed: true });
    log('[LP Extension] subscription: no session — free');
    return;
  }

  // Hydrate the last known plan for THIS user before the network check, so a
  // Pro learner's first paint is Pro even offline.
  const cached = await readCachedPlan();
  if (generation !== state.generation) return;
  if (cached && cached.userId === auth.userId && !state.confirmed) {
    publish({ ...derive(cached.sub), loaded: true, confirmed: false });
    log('[LP Extension] subscription: hydrated last known plan', {
      isPro: derive(cached.sub).isPro,
      checkedAt: cached.checkedAt,
    });
  } else if (cached && cached.userId !== auth.userId) {
    // Another account's plan must never leak into this session.
    await clearCachedPlan();
    if (generation !== state.generation) return;
  }

  let status = 0;
  let body: unknown;
  try {
    const res = await authorizedFetch(`${API_BASE}/user-subscription`);
    if (res) {
      status = res.status;
      body = await res.json().catch(() => undefined);
    }
  } catch {
    status = 0;
  }

  const outcome = classifySubscriptionResponse(status, body);
  if (generation !== state.generation) return;
  if (outcome.kind === 'sub') {
    const sub = outcome.sub as unknown as SubscriptionInfo;
    const derived = derive(sub);
    publish({ ...derived, loaded: true, confirmed: true });
    await writeCachedPlan(auth.userId, sub);
    log('[LP Extension] subscription: authoritative', {
      type: sub.type ?? 'free',
      isPro: derived.isPro,
    });
  } else if (outcome.kind === 'none') {
    publish({ ...derive(null), loaded: true, confirmed: true });
    await writeCachedPlan(auth.userId, null);
    log('[LP Extension] subscription: authoritative free');
  } else {
    // The check did not really happen — never downgrade on it.
    publish({ loaded: true });
    log('[LP Extension] subscription: check failed — keeping last known plan', {
      reason: outcome.reason,
    });
    if (!state.isPro && !cached) {
      // Nothing to keep: a first-ever check failed, so the learner is shown
      // the free state and the next mount retries.
      logwarn('[LP Extension] subscription: no known plan after a failed check; showing free until retry');
    }
  }
}

/** Deduped check shared by every hook instance in this JS context. */
function loadSubscription(force = false): Promise<void> {
  if (loadPromise) return loadPromise;
  if (!force && state.loaded && Date.now() - lastCheckAt < MIN_CHECK_INTERVAL_MS) {
    return Promise.resolve();
  }
  const generation = state.generation;
  loadPromise = checkSubscription(generation)
    .catch((err) => {
      if (generation !== state.generation) return;
      logwarn('[LP Extension] subscription check crashed', err);
      publish({ loaded: true });
    })
    .finally(() => {
      if (generation !== state.generation) return;
      loadPromise = null;
      lastCheckAt = Date.now();
    });
  return loadPromise;
}

// One listener across consumers. Obsolete checks cannot publish after sign-out.
function onStorageChange(changes: Record<string, chrome.storage.StorageChange>, area: string) {
  const change = changes.lpv_auth;
  if (area !== 'local' || !change) return;
  if (!change.newValue?.userId || change.oldValue?.userId !== change.newValue.userId) {
    publish({ ...EMPTY_STATE, generation: state.generation + 1 });
    loadPromise = null;
  }
  void loadSubscription(true);
}

export function useSubscription(): UseSubscriptionResult {
  const [snapshot, setSnapshot] = useState<SubState>(state);

  const sync = useCallback(() => setSnapshot(state), []);

  useEffect(() => {
    listeners.add(sync);
    sync();
    void loadSubscription();

    if (listeners.size === 1) chrome.storage.onChanged.addListener(onStorageChange);
    return () => {
      listeners.delete(sync);
      if (!listeners.size) {
        chrome.storage.onChanged.removeListener(onStorageChange);
        // Auth can change while the panel has no listeners.
        state = { ...EMPTY_STATE, generation: state.generation + 1 };
        loadPromise = null;
      }
    };
  }, [sync]);

  return {
    confirmed: snapshot.confirmed,
    generation: snapshot.generation,
    isPro: snapshot.isPro,
    isLifetime: snapshot.isLifetime,
    loading: !snapshot.loaded,
    loaded: snapshot.loaded,
    isExpired: snapshot.isExpired,
    sub: snapshot.sub,
  };
}
