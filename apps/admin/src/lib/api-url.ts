/**
 * Centralised Python backend URL (same convention as apps/web).
 *
 * Set NEXT_PUBLIC_API_URL in your env to switch between local and production:
 *   - Local:  http://127.0.0.1:5001   (default)
 *   - Prod:   https://pythonvps.zerotohero.ca
 */

const LOCAL_DEFAULT = 'http://127.0.0.1:5001';

/** Browser dev calls to the Mac's loopback backend must stay same-origin.
 * Auth.js runs on the server so it can continue calling Flask directly.
 * Explicit non-local URLs and production builds retain their existing routing.
 */
export function resolvePythonApiUrl(configured: string | undefined, development: boolean, browser: boolean): string {
  const base = configured || LOCAL_DEFAULT;
  if (development && browser && /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\/?$/.test(base)) return '/api/python';
  return base.replace(/\/$/, '');
}

export const PYTHON_API_URL = resolvePythonApiUrl(
  process.env.NEXT_PUBLIC_API_URL,
  process.env.NODE_ENV === 'development',
  typeof window !== 'undefined',
);
