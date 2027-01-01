import { PYTHON_API_URL } from '@/lib/api-url';

// Only the isolated local dev launcher can enable practice. Never fall back
// to a writable session when the controller is absent or disconnected.
// Write acceptance is restricted to a distinct loopback fixture, never the
// actual owner-data relay or a production API.
export const reviewWritableFixture =
  process.env.NODE_ENV === 'development' &&
  process.env.NEXT_PUBLIC_MCP_REVIEW === '1' &&
  process.env.NEXT_PUBLIC_MCP_REVIEW_WRITE_FIXTURE === '1' &&
  PYTHON_API_URL === 'http://127.0.0.1:8798';
export const isWritableFixtureOwner = (email: string | null | undefined) =>
  reviewWritableFixture && email === 'mcp-fixture@invalid.example';

export const reviewPilot =
  process.env.NODE_ENV === 'development' &&
  process.env.NEXT_PUBLIC_MCP_REVIEW === '1' &&
  (PYTHON_API_URL === 'http://127.0.0.1:8796' || reviewWritableFixture);

// Flask verifies the bearer. Use its expiry only to shorten the pairing lifetime.
export function practiceExpiry(user: { accessToken?: unknown } | object): number {
  try {
    if (!('accessToken' in user) || typeof user.accessToken !== 'string') return 0;
    const payload = user.accessToken.split('.')[1]!;
    const { exp } = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    return Number.isSafeInteger(exp) ? exp * 1000 : 0;
  } catch {
    return 0;
  }
}
