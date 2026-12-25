import { getAuthTokens, getTranslationOwner, waitForAccessToken, type RefreshAccess } from './auth-tokens';

type HeaderRecord = Record<string, string>;

function mergeHeaders(init: RequestInit | undefined, token: string | null): HeaderRecord {
  const base = (init?.headers as HeaderRecord | undefined) ?? {};
  return { ...base, ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

/** Refresh this long before expiry instead of waiting for the 401 it causes. */
export const TOKEN_REFRESH_SKEW_MS = 60_000;

/**
 * `fetch` wrapper for authenticated Flask calls that bypass the shared
 * apiClient. Attaches the current access token and keeps the request
 * *authenticated* across the two things that used to make it fail (ADR-0063):
 *
 * 1. **The session has not resolved yet.** The token mirror is empty on the
 *    first commit, and a mount effect that fires before NextAuth settles used to
 *    send no `Authorization` header at all — Flask answered
 *    `401 Missing or invalid Authorization header` for endpoints that require
 *    one (the reader's progress pull on every fresh page load). Waiting for the
 *    token is the fix; a signed-out visitor is not delayed, because the wait
 *    settles as soon as the session reports that it is not loading.
 * 2. **The token is expiring.** A long-lived tab can reach expiry between
 *    session refetches, so a token within `TOKEN_REFRESH_SKEW_MS` of `exp` is
 *    renewed first, through the same single-flight refresh the 401 path uses.
 *
 * A `401` still triggers the refresh-and-retry once (the session mirror can be
 * stale even after both checks), mirroring Classic's `$axios` behavior.
 */
export async function authenticatedFetch(
  input: string,
  init?: RequestInit,
  requiredOwner?: string|null,
): Promise<Response> {
  const guard=()=>{
    if(requiredOwner!==undefined&&(!requiredOwner||getTranslationOwner()!==requiredOwner||!getAuthTokens().accessToken))throw new Error('Translation requires sign-in');
    if(init?.signal?.aborted)throw new DOMException('Aborted','AbortError');
  };
  if(requiredOwner!==undefined)guard();
  let { accessToken, refreshAccessToken, expiresAt } = getAuthTokens();

  if (!accessToken) {
    // Do NOT send an unauthenticated request to an endpoint that needs one:
    // wait for the session instead (bounded — see SESSION_TOKEN_WAIT_MS).
    accessToken = await waitForAccessToken();
    ({ refreshAccessToken, expiresAt } = getAuthTokens());
  }

  if (accessToken && refreshAccessToken && expiresAt && expiresAt - Date.now() < TOKEN_REFRESH_SKEW_MS) {
    const renewed = await renew(refreshAccessToken, accessToken);
    if (renewed) {
      accessToken = renewed;
      // The refresh path mirrors the new pair; re-read so the retry below uses
      // the same token this request was sent with.
      ({ refreshAccessToken } = getAuthTokens());
    }
  }

  guard();
  if(requiredOwner!==undefined)accessToken=getAuthTokens().accessToken;
  let res = await fetch(input, { ...init, headers: mergeHeaders(init, accessToken) });

  guard();
  if (res.status === 401 && accessToken && refreshAccessToken) {
    const body = await res.clone().json().catch(() => null);
    const newToken = await renew(refreshAccessToken, accessToken, body);
    if (newToken) {
      guard();
      res = await fetch(input, { ...init, headers: mergeHeaders(init, newToken) });
    }
  }

  guard();
  return res;
}

/** Refresh without throwing: a failed grant keeps the current token. */
async function renew(
  refresh: RefreshAccess,
  failedToken: string,
  body: unknown = null,
): Promise<string | null> {
  try {
    return (await refresh(failedToken, body)) ?? null;
  } catch {
    return null;
  }
}

/** Mandatory authenticated translation transport; no anonymous fallback. */
let rejectedTranslationToken:string|null=null;
export async function authenticatedTranslationFetch(ownerId:string|null,input:string,init?:RequestInit):Promise<Response>{
  const token=getAuthTokens().accessToken;
  if(!ownerId||!token||getTranslationOwner()!==ownerId||token===rejectedTranslationToken)throw new Error('Translation requires sign-in');
  const res=await authenticatedFetch(input,{...init,cache:'no-store'},ownerId);
  if(res.status===401){rejectedTranslationToken=getAuthTokens().accessToken;throw new Error('Translation requires sign-in');}
  return res;
}
