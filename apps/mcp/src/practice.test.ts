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
let hold = false;
let entered!: () => void, release!: () => void;
const started = new Promise<void>((resolve) => (entered = resolve));
const gate = new Promise<void>((resolve) => (release = resolve));
let revocations = 0;
const mock: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  if (hold && url.pathname.endsWith('/srs')) {
    entered();
    await gate;
  }
  if (url.pathname.endsWith('/lemmatize-normalized')) {
    assert.equal(init?.method, 'POST');
    return Response.json({
      tokens: [
        { text: 'Le', lemmas: [{ lemma: 'le' }] },
        { text: ' ', lemmas: [] },
        { text: 'chat', lemmas: [{ lemma: 'chat' }] },
        { text: '.', lemmas: [] },
      ],
    });
  }
  if (url.pathname.endsWith('/dictionary/lookup-batch')) {
    assert.equal(init?.method, 'POST');
    return Response.json({
      results: {
        le: [
          { id: 'a', head: 'le', definitions: ['the'] },
          { id: 'b', head: 'le', definitions: ['him'] },
        ],
      },
    });
  }
  assert.equal(init?.method ?? 'GET', 'GET');
  if (url.pathname.endsWith('/sketch-engine/examples'))
    return Response.json({ corpname: 'fixture', examples: [{ l2: 'Le chat.', l1: 'The cat.' }] });
  if (url.pathname.endsWith('/user-settings'))
    return Response.json({ settings_v2: { review: { dailyNewLimit: 30, dayStartHour: 3 } } });
  if (url.pathname.endsWith('/inflect-pattern'))
    return Response.json([{ table: 'noun', field: 'plural', form: 'chats' }]);
  if (url.pathname.endsWith('/subs-search'))
    return Response.json(
      Array.from({ length: 7 }, () => ({
        title: 'fixture',
        youtube_id: '5xxWBdpZPWk',
        subs_l2: 'starttime,line\n7,Le chat.',
      })),
    );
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
  revoke: () => {
    revocations++;
  },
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
  if (!live) {
    hold = true;
    const pending = call('get_review_summary', { l2 });
    await started;
    try {
      const stop = await client.callTool({ name: 'disconnect_display', arguments: {} });
      process.stdout.write(
        'During lookup: disconnect rejected=' +
          Boolean(stop.isError) +
          ', revocations=' +
          revocations +
          '\n',
      );
      assert.equal(revocations, 1);
    } finally {
      hold = false;
      release();
      await pending;
    }
  }
  for (const mode of ['recall', 'spell', 'scrabble', 'mixed', 'choose']) {
    process.stdout.write('Checking ' + mode + '\n');
    const front = await call('start_review', { l1: 'en', l2, mode });
    const id = front.id;
    assert.ok(id && shown.id === id && !('definitions' in front) && !('answer' in front));
    await call('next_review_card', { id }, true);
    await call('context_tokens', { id }, true);
    const back = await call('submit_review_answer', {
      id,
      answer: mode === 'choose' ? '1' : 'chat',
    });
    assert.ok(back.phase === 'revealed' && shown.id === id);
    if (mode === 'recall') {
      assert.ok(summary.newCardBudgets);
      assert.ok(Array.isArray((await call('review_references', { id })).links));
      if (!live) {
        const corpus = (await call('review_corpus', { id, kind: 'examples' })).corpus as {
          items: { translation: string }[];
        };
        assert.equal(corpus.items[0].translation, 'The cat.');
        assert.equal(
          ((await call('review_corpus', { id, kind: 'mistakes' })).corpus as { available: boolean })
            .available,
          false,
        );
      }
      const list = (await call('context_tokens', { id })).tokens as { index: number }[];
      if (list.length) {
        const index = list[0].index;
        const entries = (await call('inspect_context_token', { id, index })).entries as {
          entryId: string;
        }[];
        if (!live) assert.equal(entries.length, 2);
        if (entries.length)
          await call('inspect_context_token', { id, index, entryId: entries.at(-1)!.entryId });
        if (!live) await call('inspect_context_token', { id, index, entryId: 'wrong' }, true);
        process.stdout.write('Token lookup candidates: ' + entries.length + '\n');
      }
      const forms = await call('review_inflections', { id });
      const results = (await call('review_video_examples', { id, forms: true, sort: 'views' }))
        .results as { resultId: string }[];
      if (!live) assert.equal(results.length, 5);
      if (results.length) await call('select_video_example', { id, resultId: results[0].resultId });
      process.stdout.write(
        'Inflection rows: ' +
          (Array.isArray(forms.inflections) ? forms.inflections.length : 0) +
          ', clips: ' +
          results.length +
          '\n',
      );
    }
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
