import { describe, expect, it } from 'vitest';
import type { Session } from 'next-auth';
import { sessionToken, sessionUserId } from './session-token';

const withUser = (user: Record<string, unknown>) => ({ user }) as unknown as Session;

describe('sessionToken', () => {
  it('reads the token from session.user, where auth.ts writes it', () => {
    expect(sessionToken(withUser({ id: 'u1', accessToken: 'jwt-123' }))).toBe('jwt-123');
  });

  it('does not read a token off the session root', () => {
    // The regression: reading `session.accessToken` yields undefined, and every
    // caller then behaves as signed out without saying so.
    const session = { accessToken: 'jwt-123', user: {} } as unknown as Session;
    expect(sessionToken(session)).toBeNull();
  });

  it('is null without a session, a user or a string token', () => {
    expect(sessionToken(null)).toBeNull();
    expect(sessionToken(undefined)).toBeNull();
    expect(sessionToken(withUser({ id: 'u1' }))).toBeNull();
    expect(sessionToken(withUser({ accessToken: '' }))).toBeNull();
    expect(sessionToken(withUser({ accessToken: 42 }))).toBeNull();
  });
});

describe('sessionUserId', () => {
  it('reads the id from session.user', () => {
    expect(sessionUserId(withUser({ id: 'u1', accessToken: 'jwt-123' }))).toBe('u1');
  });

  it('is null for an anonymous session', () => {
    expect(sessionUserId(null)).toBeNull();
    expect(sessionUserId(withUser({}))).toBeNull();
    expect(sessionUserId(withUser({ id: '' }))).toBeNull();
  });
});
