import assert from 'node:assert/strict';
import { ownerPath, ownerPolicy } from './owner-policy.mjs';
const flags = { LP_MCP_OWNER_WRITES: '1', LP_MCP_OWNER_AI: '1', LP_MCP_OWNER_STUDY: '1' };
const inactive = ownerPolicy(flags);
assert.throws(() => ownerPolicy({ LP_MCP_OWNER_HISTORY: '1' }));
const read = { LP_MCP_OWNER_HISTORY: '1', LP_MCP_OWNER_ID: '00000000-0000-4000-8000-000000000000' };
const history = ownerPolicy(read),
  owner = ownerPolicy({ ...read, ...flags });
for (const policy of [inactive, history, owner]) {
  for (const route of [
    '/srs/cards',
    '/srs/cards/reconcile',
    '/saved-words',
    '/admin',
    '/srs/review-operations/other',
  ]) {
    assert.equal(ownerPath(policy, 'POST', route), null);
    assert.equal(ownerPath(policy, 'DELETE', route), null);
  }
  for (const route of ['/chatgpt', '/translate']) {
    assert.equal(ownerPath(policy, 'POST', route), null);
    assert.equal(ownerPath(policy, 'POST', route, 'explicit'), policy === owner ? route : null);
  }
  assert.equal(ownerPath(policy, 'GET', '/srs'), policy === inactive ? null : '/srs/review-deck');
  for (const path of ['/srs/review-operations', '/study-time/intervals']) {
    assert.equal(ownerPath(policy, 'POST', path), policy === owner ? path : null);
  }
}
process.stdout.write('Owner route allowlist and independent gates passed\n');
