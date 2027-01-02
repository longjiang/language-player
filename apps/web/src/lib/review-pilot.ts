import { PYTHON_API_URL } from '@/lib/api-url';

// The disposable fixture and owner relay have separate authorization gates.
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

export const ownerHistory =
  reviewPilot && !reviewWritableFixture && process.env.NEXT_PUBLIC_MCP_OWNER_HISTORY === '1';
export const ownerWrites = ownerHistory && process.env.NEXT_PUBLIC_MCP_OWNER_WRITES === '1';
export const ownerStudy = ownerWrites && process.env.NEXT_PUBLIC_MCP_OWNER_STUDY === '1';
export const ownerAI = ownerHistory && process.env.NEXT_PUBLIC_MCP_OWNER_AI === '1';

// Separate public opt-in feature flag; the ordinary review page remains unchanged.
export const publicReviewMcp = process.env.NEXT_PUBLIC_MCP_REVIEW_PUBLIC === '1' && !reviewPilot;
