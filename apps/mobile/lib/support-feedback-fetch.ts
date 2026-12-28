import { readTranslationSession, refreshAccessToken } from '@/contexts/AuthContext';

/** Use the existing session-serialized owner snapshot. Never attach another
 * account's token to an old report after an account switch. */
export async function supportFeedbackFetch(owner: string, input: string, init: RequestInit): Promise<Response> {
  const unauthorized = () => new Response(null, { status: 401 });
  const session = !init.signal?.aborted ? await readTranslationSession(owner) : null;
  if (!session || init.signal?.aborted) return unauthorized();
  const send = (token: string) => fetch(input, {
    ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` },
  });
  let res = await send(session.token);
  if (res.status === 401 && !init.signal?.aborted) {
    const body = await res.clone().json().catch(() => null);
    await refreshAccessToken(session.token, body);
    const next = await readTranslationSession(owner, session.revision);
    if (next && next.token !== session.token && !init.signal?.aborted) res = await send(next.token);
  }
  return !init.signal?.aborted && await readTranslationSession(owner, session.revision) ? res : unauthorized();
}
