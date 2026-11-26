import type { Session } from 'next-auth';

/**
 * The session's Supabase access token and user id.
 *
 * NextAuth's session callback (`apps/web/src/auth.ts`) copies both onto
 * `session.user`, not onto the session root — every other call site reads
 * `session.user.accessToken` for that reason. A component that reads
 * `session.accessToken` instead gets `undefined` and silently behaves as signed
 * out (this is exactly how task sync failed to start), so the read lives here
 * once and is unit-tested against the callback's shape.
 */
interface SessionUserWithAuth {
  id?: unknown;
  accessToken?: unknown;
}

export function sessionToken(session: Session | null | undefined): string | null {
  const user = session?.user as SessionUserWithAuth | undefined;
  return typeof user?.accessToken === 'string' && user.accessToken !== '' ? user.accessToken : null;
}

export function sessionUserId(session: Session | null | undefined): string | null {
  const user = session?.user as SessionUserWithAuth | undefined;
  return typeof user?.id === 'string' && user.id !== '' ? user.id : null;
}
