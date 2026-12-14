/**
 * The token mirror and its wait primitive (ADR-0063).
 *
 * The mirror is empty on every page load until NextAuth resolves the session,
 * so a request that fires in the first commit must be able to *wait* for the
 * token instead of going out unauthenticated.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getAuthTokens,
  setAuthTokens,
  setSessionLoading,
  waitForAccessToken,
  SESSION_TOKEN_WAIT_MS,
} from './auth-tokens';

beforeEach(() => {
  setAuthTokens(null, null);
  setSessionLoading(false);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('waitForAccessToken', () => {
  it('returns the mirrored token immediately', async () => {
    setAuthTokens('tok', null, Date.now() + 3600_000);
    await expect(waitForAccessToken()).resolves.toBe('tok');
    expect(getAuthTokens().expiresAt).toBeGreaterThan(Date.now());
  });

  it('does not delay a request when no session is loading (signed out)', async () => {
    await expect(waitForAccessToken()).resolves.toBeNull();
  });

  it('waits while the session is loading, then returns the token', async () => {
    setSessionLoading(true);
    const wait = waitForAccessToken();
    let settled = false;
    void wait.then(() => { settled = true; });

    await Promise.resolve();
    expect(settled).toBe(false);

    setAuthTokens('fresh', null, Date.now() + 3600_000);
    setSessionLoading(false);
    await expect(wait).resolves.toBe('fresh');
  });

  it('resolves null when the session settles signed out', async () => {
    setSessionLoading(true);
    const wait = waitForAccessToken();
    setSessionLoading(false);
    await expect(wait).resolves.toBeNull();
  });

  it('resolves null after the bound, so no request can hang', async () => {
    vi.useFakeTimers();
    setSessionLoading(true);
    const wait = waitForAccessToken(200);
    vi.advanceTimersByTime(200);
    await expect(wait).resolves.toBeNull();
  });

  it('bounds the default wait to a few seconds', () => {
    expect(SESSION_TOKEN_WAIT_MS).toBeGreaterThan(0);
    expect(SESSION_TOKEN_WAIT_MS).toBeLessThanOrEqual(10_000);
  });
});

describe('setAuthTokens', () => {
  it('clears the expiry when the session is signed out', () => {
    setAuthTokens('tok', null, Date.now() + 3600_000);
    setAuthTokens(null, null);
    expect(getAuthTokens()).toEqual({ accessToken: null, refreshAccessToken: null, expiresAt: 0 });
  });
});
