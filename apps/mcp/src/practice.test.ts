import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { OwnerAdapter } from './owner-adapter';
import { ownerSession } from './owner-session';
import { practice } from './practice';
import { newCard, rate } from '../../../packages/utils/src/fsrs-scheduler';
const words = ['chat', 'loup', 'ours', 'lion'].map((form, i) => ({
  forms: [form],
  id: 'w' + (100 + i),
  date: 1,
  context: { text: 'Le ' + form + '.', form },
}));
const mock: typeof fetch = async (input, init) => {
  assert.equal(init?.method ?? 'GET', 'GET');
  const url = new URL(String(input));
  if (url.pathname.endsWith('/saved-words')) return Response.json({ words: { fr: words } });
  if (url.pathname.endsWith('/srs'))
    return Response.json({
      cards: {
        fr: Object.fromEntries(words.map((w) => [w.id, rate(newCard(10000), 'good', 10000)])),
      },
    });
  assert.ok(url.pathname.endsWith('/dictionary/entry'));
  const i = words.findIndex(
    (w) => w.id.slice(1) === url.searchParams.get('id') || w.id === url.searchParams.get('id'),
  );
  return Response.json({
    entry: {
      id: words[i].id,
      head: words[i].forms[0],
      definitions: [['cat', 'wolf', 'bear', 'lion'][i]],
    },
  });
};
const live = process.argv[2];
const { adapter, expires } = live
  ? ownerSession(live)
  : {
      adapter: new OwnerAdapter(
        { userId: '1', email: 'test@example.com', token: 'mock' },
        'test@example.com',
        mock,
      ),
      expires: Date.now() + 60000,
    };
let shown: Record<string, unknown> = {};
const server = practice(adapter, expires, {
  push: (v) => (shown = v),
  revoke: () => {},
  status: () => ({}),
});
const client = new Client({ name: 'test', version: '1' });
const [a, b] = InMemoryTransport.createLinkedPair();
await server.connect(a);
await client.connect(b);
async function call(name: string, args: Record<string, unknown> = {}, reject = false) {
  const r = await client.callTool({ name, arguments: args });
  if (Boolean(r.isError) !== reject) throw Error('Unexpected outcome for ' + name);
  return r.structuredContent as Record<string, unknown>;
}
try {
  const l2 = live ? 'es' : 'fr';
  const summary = await call('get_review_summary', { l2 });
  if (!summary.due) throw Error('No due cards');
  if (!live) assert.equal((await call('get_review_summary', { l2: 'de' })).due, 0);
  for (const mode of live ? ['recall'] : ['recall', 'spell', 'scrabble', 'mixed', 'choose']) {
    const front = await call('start_review', { l1: 'en', l2, mode });
    const id = front.id;
    assert.ok(id && shown.id === id && !('definitions' in front) && !('answer' in front));
    await call('next_review_card', { id }, true);
    const back = await call('submit_review_answer', {
      id,
      answer: mode === 'choose' ? '1' : 'chat',
    });
    assert.ok(back.phase === 'revealed' && shown.id === id);
    if (!live && mode === 'choose')
      assert.equal(back.correct, (front.choices as string[])[0] === back.answer);
    assert.equal((await call('preview_rating', { id, rating: 'good' })).saved, false);
    assert.ok((await call('get_review_card')).id === id);
    await call('next_review_card', { id });
    await call('next_review_card', { id }, true);
    process.stdout.write(mode + ' passed, exact entry available: ' + Boolean(back.entryId) + '\n');
  }
} finally {
  await client.close();
  await server.close();
}
