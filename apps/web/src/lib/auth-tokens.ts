/**
 * Client-side mirror of the current session tokens.
 *
 * ApiClientProvider keeps this in sync whenever the NextAuth session changes
 * and after a successful token refresh, so raw `fetch` callsites (subscription
 * status, watch-history recorder, channel preferences) always read the latest
 * access token instead of a token captured in local state at mount time.
 */
type RefreshAccess = (failedToken: string, body: unknown) => Promise<string | null>;
let accessToken: string | null = null;
let refreshAccessToken: RefreshAccess | null = null;

export function setAuthTokens(
  access: string | null,
  refreshAccess: RefreshAccess | null,
): void {
  accessToken = access;
  refreshAccessToken = refreshAccess;
}

export function getAuthTokens(): {
  accessToken: string | null;
  refreshAccessToken: RefreshAccess | null;
} {
  return { accessToken, refreshAccessToken };
}
