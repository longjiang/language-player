import assert from 'node:assert/strict';
import { OwnerAdapter } from './owner-adapter';
import { newCard, rate } from '../../../packages/utils/src/fsrs-scheduler';
const now = Date.now() - 10 * 86400000,
  srs = rate(newCard(now), 'easy', now);
let calls = 0;
const mock: typeof fetch = async (input, init) => {
  const u = new URL(String(input));
  assert.equal(u.origin, 'https://languageplayer.io');
  assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer synthetic-token');
  calls++;
  const p = u.pathname;
  if (p.endsWith('/saved-words'))
    return Response.json({
      words: {
        es: [
          {
            id: 'w123',
            date: now,
            forms: ['ejemplo'],
            context: { form: 'ejemplo', text: 'Es un ejemplo.' },
          },
          { id: 'w456', date: now, forms: ['nuevo'] },
        ],
      },
    });
  if (p.endsWith('/srs'))
    return Response.json({ cards: { es: { w123: srs, w456: newCard(now), orphan: srs } } });
  if (p.endsWith('/dictionary/entry'))
    return Response.json({
      entry: {
        id: 'w123',
        head: 'ejemplo',
        definitions: ['example'],
        levels: [{ scale: 'cefr', value: 'A2', numeric: 2 }],
      },
    });
  throw Error('Unexpected path');
};
assert.throws(
  () =>
    new OwnerAdapter(
      { email: 'other@example.com', userId: 'other', token: 'synthetic-token' },
      'owner@example.com',
      mock,
    ),
);
const adapter = new OwnerAdapter(
  { email: 'owner@example.com', userId: 'test', token: 'synthetic-token' },
  'owner@example.com',
  mock,
);
const deck = await adapter.deck('es');
assert.equal(deck.saved, 2);
assert.equal(deck.existing, 1);
assert.equal(deck.due.length, 1);
const item = await adapter.resolve('es', 'en', deck.due[0]);
assert.equal(item.target, 'ejemplo');
assert.deepEqual(item.definitions, ['example']);
assert.equal(item.levels?.[0]?.value, 'A2');
assert.equal(calls, 3);
console.log(
  'PASS: designated owner restriction; existing reviewed cards only; exact dictionary ID and CEFR; no writes.',
);
