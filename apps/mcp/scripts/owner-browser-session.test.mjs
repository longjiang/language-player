import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOwnerBrowserSession } from './owner-browser-session.mjs';
const directory = mkdtempSync(join(tmpdir(), 'lp-mcp-session-test-'));
try {
  let now = 1800000000000;
  const options = { email: 'fixture@invalid.example', id: '00000000-0000-4000-8000-000000000001', directory, now: () => now };
  const payload = { email: options.email, sub: options.id, exp: now / 1000 + 3600 };
  const bearer = 'Bearer synthetic-verified-access-token';
  const first = createOwnerBrowserSession(options);
  assert.equal(first.matches(bearer, payload), false);
  first.bindVerified(bearer, payload);
  const second = createOwnerBrowserSession(options);
  assert.equal(first.secret, second.secret);
  assert.equal(second.matches(bearer, payload), true);
  assert.equal(second.matches(bearer + '-different', payload), false);
  assert.equal(second.matches(bearer, { ...payload, sub: 'other' }), false);
  const file = join(directory, readdirSync(directory)[0]);
  assert.ok(!readFileSync(file, 'utf8').includes(bearer));
  now += 3601000;
  assert.equal(second.matches(bearer, payload), false);
  chmodSync(file, 0o644);
  assert.throws(() => createOwnerBrowserSession(options), /Unsafe/);
  console.log('Owner restart persistence, exact digest, expiry and private-file checks passed.');
} finally { rmSync(directory, { recursive: true, force: true }); }
