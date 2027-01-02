import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { createHmac, randomUUID } from 'node:crypto';
import { WebSocket } from 'ws';
import assert from 'node:assert/strict';
import {
  validIntent,
  reviewModes,
  previewRatings,
} from '../../../packages/shared/src/review-bridge';
const email = process.argv[2] || 'test@example.com';
const client = new Client({ name: 'review-page-test', version: '1' });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: ['apps/mcp/scripts/local.mjs', 'review-page', email],
  }),
);
let revision = '',
  videos: string[] = [];
async function call(name: string, args: Record<string, unknown> = {}) {
  const r = await client.callTool({ name, arguments: args });
  if (r.isError) return null;
  const v = r.structuredContent as Record<string, unknown>;
  if (v.revision) revision = String(v.revision);
  return v;
}
try {
  if (process.argv[2]) {
    process.stdout.write('Page controller ready\n');
    for await (const input of createInterface({ input: process.stdin })) {
      if (input === 'quit') break;
      const [kind, arg] = input.split(' ');
      const intent =
        kind === 'mode'
          ? { kind, mode: arg }
          : kind === 'tab'
            ? { kind, tab: arg }
            : kind === 'video'
              ? { kind, video: videos[Number(arg)] }
              : kind === 'media'
                ? { kind, action: arg }
                : kind === 'seek'
                  ? { kind, offset: Number(arg) }
                  : kind === 'corpus'
                    ? { kind, section: arg }
                    : kind === 'filter'
                      ? { kind, forms: true, sort: 'views', filter: 'all' }
                      : { kind };
      const r = /^\d{8}$/.test(input)
        ? await call('pair_display', { code: input })
        : kind === 'state'
          ? await call('get_review_card')
          : kind === 'stop'
            ? await call('disconnect_display')
            : await call('review_action', { revision, intent });
      if (!r) {
        process.stdout.write('Rejected\n');
        continue;
      }
      const list = (r.videos as { items: { video: string }[] } | undefined)?.items ?? [];
      videos = list.map((i) => i.video);
      const player = r.player as
        | { start: number; end: number; activated: boolean; time: number; playing: boolean }
        | undefined;
      process.stdout.write(
        JSON.stringify({
          phase: r.phase,
          mode: r.mode,
          remaining: r.remaining,
          tab: r.tab,
          entries: !!r.definitions,
          clips: list.length,
          corpus: !!r.corpus,
          player: player && {
            start: player.start,
            end: player.end,
            time: player.time,
            playing: player.playing,
            activated: player.activated,
          },
          writable: r.writable,
        }) + '\n',
      );
    }
    process.stdin.pause();
  } else {
    const url = 'ws://127.0.0.1:8797/review',
      origin = 'http://127.0.0.1:3000';
    const denied = new WebSocket(url, { origin: 'https://example.com' });
    await once(denied, 'error');
    const socket = new WebSocket(url, { origin });
    await once(socket, 'open');
    const nonce = randomUUID(),
      code = '12345678';
    const proof = (role: string) =>
      createHmac('sha256', code).update([role, nonce, email].join('|')).digest('hex');
    socket.send(JSON.stringify({ nonce, proof: proof('page') }));
    let revision = randomUUID(),
      count = 0;
    socket.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'approved') {
        assert.equal(msg.proof, proof('controller'));
        return;
      }
      const ok = msg.intent.kind === 'state' || msg.revision === revision;
      if (ok && msg.intent.kind !== 'state') {
        count++;
        revision = randomUUID();
      }
      socket.send(
        JSON.stringify({
          type: 'ack',
          version: 1,
          sequence: msg.sequence,
          request: msg.request,
          ok,
          revision,
          state: { writable: false },
        }),
      );
    });
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.ok(await call('pair_display', { code }));
    assert.equal(await call('pair_display', { code }), null);
    for (const kind of ['rate', 'undo', 'delete', 'navigate', 'script'])
      assert.equal(await call('review_action', { revision, intent: { kind } }), null);
    const args = { revision, intent: { kind: 'reveal' } };
    assert.ok(await call('review_action', args));
    assert.equal(await call('review_action', args), null);
    assert.equal(count, 1);
    for (const intent of [
      ...reviewModes.map((mode) => ({ kind: 'mode' as const, mode })),
      ...previewRatings.map((rating) => ({ kind: 'preview' as const, rating })),
      { kind: 'token', index: 0 },
      { kind: 'sense', key: 'fixture' },
      { kind: 'dismiss' },
      { kind: 'answer', text: 'test' },
      { kind: 'answer', text: 'test', responseTimeMs: 2000 },
    ] as const) {
      assert.ok(validIntent(intent));
      assert.ok(await call('review_action', { revision, intent }));
    }
    for (const intent of [
      { kind: 'token', index: -1 },
      { kind: 'token', index: 100 },
      { kind: 'sense', key: '' },
      { kind: 'preview', rating: 'good', save: true },
      { kind: 'tab', tab: 'deepseek' },
      { kind: 'answer', text: 'test', responseTimeMs: -1 },
      { kind: 'answer', text: 'test', responseTimeMs: 1800001 },
      { kind: 'answer', text: 'test', responseTimeMs: 2.5 },
    ] as const) {
      assert.equal(validIntent(intent as Parameters<typeof validIntent>[0]), false);
      assert.equal(await call('review_action', { revision, intent }), null);
    }
    await call('disconnect_display');
    assert.equal(await call('get_review_card'), null);
    process.stdout.write(
      'Origin, pairing, forbidden mutations, stale request and disconnect passed\n',
    );
  }
} finally {
  await client.close();
}
