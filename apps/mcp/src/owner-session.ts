import { lstatSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { OwnerAdapter, type Identity } from './owner-adapter';
export function ownerSession(expected: string) {
  const path = homedir() + '/.config/language-player-mcp-pilot/owner-session.json';
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.uid !== process.getuid?.() || stat.mode & 0o077)
    throw Error('Private session file required');
  const session: Identity = JSON.parse(readFileSync(path, 'utf8'));
  // Local mismatch/expiry guard only. Flask authenticates every request.
  const claims = JSON.parse(Buffer.from(session.token.split('.')[1], 'base64url').toString());
  const expires = Number(claims.exp) * 1000;
  if (
    !Number.isFinite(expires) ||
    expires <= Date.now() ||
    claims.sub !== session.userId ||
    claims.email?.toLowerCase() !== session.email.toLowerCase()
  )
    throw Error('Sign in again');
  return { adapter: new OwnerAdapter(session, expected), expires };
}
