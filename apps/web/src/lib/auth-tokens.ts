/**
 * Client-side mirror of the current session tokens, plus the ONE way a request
 * obtains them (ADR-0063).
 *
 * ApiClientProvider keeps this in sync whenever the NextAuth session changes
 * (during render, so child effects see the current pair) and after a successful
 * token refresh, so raw `fetch` callsites (subscription status, watch-history
 * recorder, channel preferences, the reader's progress sync, …) always read the
 * latest access token instead of a token captured in local state at mount time.
 *
 * **The mirror starts empty on every page load.** NextAuth resolves the session
 * asynchronously (`status === 'loading'` on the first commit), so a mount effect
 * that fires immediately reads `accessToken === null`. Sending the request
 * anyway makes Flask answer `401 Missing or invalid Authorization header` — the
 * bug fixed in ADR-0063 — so `authenticatedFetch` calls `waitForAccessToken()`
 * instead of guessing. A callsite must never need to wait for the session
 * itself, and a signed-out user is never delayed: with no session loading, the
 * wait settles immediately.
 */

export type RefreshAccess = (failedToken: string, body: unknown) => Promise<string | null>;

/** How long a request may wait for the session to resolve before going out
 *  unauthenticated (a slow NextAuth session read must not hang a request). */
export const SESSION_TOKEN_WAIT_MS = 5000;

let accessToken: string | null = null;
let refreshAccessToken: RefreshAccess | null = null;
/** When the mirrored access token expires (epoch ms); 0 when unknown. */
let expiresAt = 0;
/** True only while NextAuth is still resolving the session on this page. */
let sessionLoading = false;
let translationOwner:string|null=null;
export function setTranslationOwner(owner:string|null):void{translationOwner=owner;}
export function getTranslationOwner():string|null{return translationOwner;}
/** Callbacks waiting for the token (or for the session to settle). */
const waiters = new Set<() => void>();

export function setAuthTokens(
  access: string | null,
  refresh: RefreshAccess | null,
  expiry = 0,
): void {
  accessToken = access;
  refreshAccessToken = refresh;
  expiresAt = access ? expiry : 0;
  wakeWaiters();
}

/**
 * Publish NextAuth's session status. A request waiting for a token is released
 * as soon as the session settles — signed in (the token is mirrored by
 * `setAuthTokens`) or signed out (it resolves null, so the request goes out
 * exactly as an anonymous request always has).
 */
export function setSessionLoading(loading: boolean): void {
  sessionLoading = loading;
  if (!loading) wakeWaiters();
}

export function getAuthTokens(): {
  accessToken: string | null;
  refreshAccessToken: RefreshAccess | null;
  expiresAt: number;
} {
  return { accessToken, refreshAccessToken, expiresAt };
}

/**
 * The current access token, waiting for the session to resolve while it is
 * still loading. Resolves null when signed out, and after `timeoutMs` at the
 * latest, so no request can hang on a stuck session.
 */
export function waitForAccessToken(timeoutMs = SESSION_TOKEN_WAIT_MS): Promise<string | null> {
  if (accessToken) return Promise.resolve(accessToken);
  if (!sessionLoading) return Promise.resolve(null);
  return new Promise<string | null>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const settle = () => {
      if (timer) clearTimeout(timer);
      waiters.delete(settle);
      resolve(accessToken);
    };
    waiters.add(settle);
    timer = setTimeout(settle, timeoutMs);
  });
}

function wakeWaiters(): void {
  for (const settle of [...waiters]) settle();
}
