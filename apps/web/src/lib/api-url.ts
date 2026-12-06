/**
 * Centralised Python backend URL.
 *
 * Set NEXT_PUBLIC_API_URL in your env to switch between local and production:
 *   - Local:  http://127.0.0.1:5001   (default)
 *   - Prod:   https://pythonvps.zerotohero.ca
 *
 * Every component that calls the Python API should import this module
 * instead of hard-coding or reading process.env directly.
 */

import { log } from '@/lib/logger';

const LOCAL_DEFAULT = 'http://127.0.0.1:5001';

/** The configured base URL of the Python/Flask backend. */
const CONFIGURED: string =
  (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_API_URL) ||
  LOCAL_DEFAULT;

/**
 * True for a host that is only reachable inside a local network: an RFC 1918
 * IPv4 address, a link-local one, or a `.local` mDNS name.
 *
 * Deliberately narrow. It is the gate on the dev rewrite below, so a
 * production host (`languageplayer.io`, `pythonvps.…`) can never take that
 * branch.
 */
function isLocalNetworkHost(host: string): boolean {
  if (/\.local$/i.test(host)) return true;
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return false;
  const [, a, b] = match;
  const first = Number(a);
  const second = Number(b);
  if (first === 10) return true;
  if (first === 192 && second === 168) return true;
  if (first === 172 && second >= 16 && second <= 31) return true;
  // Link-local (169.254.x.x) — seen when a device falls back to self-assigned
  // addressing, and still "not the public internet".
  return first === 169 && second === 254;
}

function isLoopback(host: string): boolean {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
}

/**
 * Resolve the backend URL for the current runtime.
 *
 * Dev convenience: a loopback URL is baked into the client bundle by
 * `NEXT_PUBLIC_API_URL` (the `.env.local` default), which is only correct when
 * the page is *also* opened over loopback. Opening the dev server from another
 * device — `http://192.168.1.70:3000` on an iPad or a second laptop, which is
 * the normal way to test on a real device — makes `127.0.0.1` mean *that*
 * device, so every API call fails with `ERR_CONNECTION_REFUSED` while the page
 * itself renders fine. That failure looks exactly like a dead backend even
 * though the Flask server is up and answering.
 *
 * So when (a) the page was loaded from a local-network host and (b) the
 * configured API URL is loopback, send the API requests to the page's own host
 * and keep the configured port. Nothing else is touched: the server runtime
 * keeps the configured URL, and any non-loopback configuration (i.e. every
 * production deployment) is returned unchanged.
 */
function resolvePythonApiUrl(): string {
  if (typeof window === 'undefined') return CONFIGURED;
  try {
    const pageHost = window.location.hostname;
    if (!pageHost || !isLocalNetworkHost(pageHost)) return CONFIGURED;
    const api = new URL(CONFIGURED);
    if (!isLoopback(api.hostname)) return CONFIGURED;
    api.hostname = pageHost;
    const resolved = api.origin;
    log('[API] loopback API URL follows the page host', {
      configured: CONFIGURED,
      pageHost,
      resolved,
    });
    return resolved;
  } catch {
    // A malformed configured URL is not this helper's problem — hand it back
    // untouched so the real error surfaces at the call site.
    return CONFIGURED;
  }
}

/** The base URL of the Python/Flask backend. */
export const PYTHON_API_URL: string = resolvePythonApiUrl();
