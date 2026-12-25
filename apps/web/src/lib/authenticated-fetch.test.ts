/**
 * `authenticatedFetch` must keep a request authenticated across the session
 * resolving and the token expiring (ADR-0063).
 *
 * Regression: the reader's progress pull fired in the first commit, before
 * NextAuth had resolved the session, so `getAuthTokens()` returned null and the
 * request went out with **no** `Authorization` header — Flask answered
 * `401 Missing or invalid Authorization header` on every fresh page load.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authenticatedFetch,authenticatedTranslationFetch } from './authenticated-fetch';
import { setAuthTokens, setSessionLoading,setTranslationOwner } from './auth-tokens';

const calls: { url: string; headers: Record<string, string> }[] = [];

function ok(): Response {
  return new Response(JSON.stringify({}), { status: 200 });
}

beforeEach(() => {
  calls.length = 0;
  setAuthTokens(null, null);
  setTranslationOwner(null);
  setSessionLoading(false);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), headers: (init?.headers as Record<string, string>) ?? {} });
    return ok();
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('authenticatedFetch', () => {
  it('waits for a loading session instead of sending an unauthenticated request', async () => {
    setSessionLoading(true);
    const pending = authenticatedFetch('http://api.test/epub-books');

    // Nothing may go out while the token is unknown.
    await Promise.resolve();
    expect(calls).toHaveLength(0);

    setAuthTokens('tok', null, Date.now() + 3600_000);
    setSessionLoading(false);
    const res = await pending;

    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers.Authorization).toBe('Bearer tok');
  });

  it('sends an anonymous request immediately when signed out', async () => {
    await authenticatedFetch('http://api.test/epub-books');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers.Authorization).toBeUndefined();
  });

  it('renews an expiring token before sending, instead of eating the 401', async () => {
    const refresh = vi.fn((failedToken: string) => Promise.resolve(`${failedToken}-renewed`));
    setAuthTokens('old', refresh, Date.now() + 1_000); // inside the skew window

    await authenticatedFetch('http://api.test/epub-books');

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh.mock.calls[0]![0]).toBe('old');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers.Authorization).toBe('Bearer old-renewed');
  });

  it('keeps the current token when the renewal fails', async () => {
    const refresh = vi.fn(async () => null);
    setAuthTokens('old', refresh, Date.now() + 1_000);

    await authenticatedFetch('http://api.test/epub-books');

    expect(calls[0]!.headers.Authorization).toBe('Bearer old');
  });

  it('does not renew a token that is comfortably valid', async () => {
    const refresh = vi.fn((failedToken: string) => Promise.resolve(`${failedToken}-renewed`));
    setAuthTokens('good', refresh, Date.now() + 3600_000);

    await authenticatedFetch('http://api.test/epub-books');

    expect(refresh).not.toHaveBeenCalled();
    expect(calls[0]!.headers.Authorization).toBe('Bearer good');
  });

  it('still refreshes and retries once on a 401', async () => {
    const refresh = vi.fn(async () => 'after-401');
    setAuthTokens('stale', refresh, Date.now() + 3600_000);
    let first = true;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), headers: (init?.headers as Record<string, string>) ?? {} });
      if (first) {
        first = false;
        return new Response(JSON.stringify({ error: 'invalid token' }), { status: 401 });
      }
      return ok();
    }));

    const res = await authenticatedFetch('http://api.test/epub-books');

    expect(res.status).toBe(200);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.headers.Authorization).toBe('Bearer after-401');
  });
});

describe('mandatory translation bearer and owner boundary',()=>{
 it('guest and unresolved sessions never dispatch, even with an unrelated mirrored token',async()=>{
   setAuthTokens('previous-token',null);
   await expect(authenticatedTranslationFetch(null,'http://api.test/translate')).rejects.toThrow('sign-in');
   await expect(authenticatedTranslationFetch('pending','http://api.test/translate')).rejects.toThrow('sign-in');
   expect(calls).toHaveLength(0);
 });
 it('refreshes a verified same-owner expiring credential before translation',async()=>{
   setTranslationOwner('owner');
   const refresh=vi.fn(async()=>{setAuthTokens('renewed-translation',null,Date.now()+600000);return 'renewed-translation';});
   setAuthTokens('expiring-translation',refresh,Date.now()+100);
   await authenticatedTranslationFetch('owner','http://api.test/translate_array');
   expect(refresh).toHaveBeenCalledTimes(1);
   expect(calls[0]?.headers.Authorization).toBe('Bearer renewed-translation');
 });
 it('prevents automatic repetition of a rejected bearer',async()=>{
   setTranslationOwner('owner');setAuthTokens('rejected-translation',null);
   const fetcher=vi.fn(async()=>new Response(null,{status:401}));
   vi.stubGlobal('fetch',fetcher);
   await expect(authenticatedTranslationFetch('owner','http://api.test/translate')).rejects.toThrow('sign-in');
   await expect(authenticatedTranslationFetch('owner','http://api.test/translate')).rejects.toThrow('sign-in');
   expect(fetcher).toHaveBeenCalledTimes(1);
 });
});
