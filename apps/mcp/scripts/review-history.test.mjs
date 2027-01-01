// Start only the disposable HTTP fixture, never the Next dev server.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
const child = spawn(process.execPath, ['apps/mcp/scripts/review-write-fixture.mjs', '--api-only'], {
  stdio: ['ignore', 'pipe', 'inherit'],
});
try {
  const [ready] = await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => {
      throw Error('fixture unavailable');
    }),
  ]);
  assert.equal(String(ready).trim(), 'fixture ready');
  let token;
  async function query(path, data) {
    const r = await fetch('http://127.0.0.1:8798' + path, {
      redirect: 'error',
      method: data ? 'POST' : 'GET',
      headers: token ? { authorization: 'Bearer ' + token } : {},
      body: data ? JSON.stringify(data) : undefined,
    });
    assert.equal(r.ok, true);
    return r.json();
  }
  token = (
    await query('/auth/login', { email: 'mcp-fixture@invalid.example', password: 'synthetic-only' })
  ).token;
  const wordId = 'fixture-es-compass',
    l2 = 'es';
  const detail = () => query('/srs/review-detail/es/' + wordId);
  const initial = await detail();
  assert.equal(initial.history.length, 2);
  assert.ok(initial.translation && initial.explanation);
  const { revision, state } = await query('/srs/review-card/es/' + wordId);
  const op = {
    operationId: crypto.randomUUID(),
    kind: 'rate',
    l2,
    wordId,
    rating: 'easy',
    expectedRevision: revision,
    state: { ...state, reps: state.reps + 1 },
  };
  const receipt = await query('/srs/review-operations', op);
  await query('/srs/review-operations', op);
  assert.equal((await detail()).history.length, 3);
  await query('/srs/review-operations', {
    operationId: crypto.randomUUID(),
    kind: 'undo',
    l2,
    wordId,
    ratingOperationId: op.operationId,
    expectedRevision: receipt.revision,
  });
  const { history } = await detail();
  assert.equal(history.length, 4);
  assert.equal(history.at(-1).voidedRatingId, receipt.ratingId);
  assert.equal((await query('/srs/review-detail/es/fixture-es-map')).history.length, 2);
  process.stdout.write('Synthetic history, translation, explanation, retry and undo passed\n');
} finally {
  child.kill();
}
