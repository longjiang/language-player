/** Flask utils_auth.py. A proxy 401 or a rejected operation alone is not
 * proof that an access-only session is dead. */
export function isRejectedAccessToken(body: unknown): boolean {
  const message = (body as { error?: unknown } | null)?.error;
  return message === 'Invalid token' || message === 'Token expired' || message === 'No sub in JWT payload';
}

/** Only Flask's grant rejection can end a refreshable session. */
export function isRejectedRefresh(status: number, body: unknown): boolean {
  if (status !== 400 && status !== 401) return false;
  const error = (body as { errors?: Array<{ message?: unknown; code?: unknown }> } | null)?.errors?.[0];
  if (!error || error.code === 'rate_limited') return false;
  if (typeof error.code === 'string' && [
    'refresh_token_not_found', 'refresh_token_already_used', 'session_not_found',
    'session_expired', 'invalid_grant', 'user_not_found', 'user_banned',
  ].includes(error.code)) return true;
  // Older GoTrue responses omit the machine-readable code. Unknown errors
  // are inconclusive, even if a gateway sends an errors array.
  return typeof error.message === 'string' &&
    /invalid[_ ]grant|invalid refresh token|refresh token (?:not found|expired|already used|revoked)|session (?:expired|not found)/i.test(error.message);
}
