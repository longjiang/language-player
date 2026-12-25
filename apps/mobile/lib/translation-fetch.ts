import { readTranslationSession, refreshAccessToken } from '@/contexts/AuthContext';

/** Required-account transport for translation only. No anonymous fallthrough,
 * including on a refresh race or missing SecureStore session. */
export function translationFetcher(owner: string | null) {
  return async (url: string, init?: RequestInit): Promise<Response> => {
    const unauthorized = () => new Response(null, { status: 401 });
    const send = (token: string) => {
      const headers = new Headers(init?.headers);
      headers.set('Authorization', `Bearer ${token}`);
      return fetch(url, { ...init, headers });
    };
    const session = owner && !init?.signal?.aborted ? await readTranslationSession(owner) : null;
    if (!owner || !session || init?.signal?.aborted) return unauthorized();
    let response = await send(session.token);
    if (response.status === 401 && !init?.signal?.aborted) {
      const body = await response.clone().json().catch(() => null);
      await refreshAccessToken(session.token, body);
      const refreshed = await readTranslationSession(owner, session.revision);
      if (refreshed && refreshed.token !== session.token && !init?.signal?.aborted) {
        response = await send(refreshed.token);
      }
    }
    // Ignore a late response from a session that has ended (including logout
    // followed by a login to the same account).
    return !init?.signal?.aborted && await readTranslationSession(owner, session.revision)
      ? response : unauthorized();
  };
}
