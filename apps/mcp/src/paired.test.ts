// Opt-in owner check. Never print the challenge, card content or account identity.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { WebSocket } from 'ws';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
const client = new Client({ name: 'paired-test', version: '1' });
const email = process.argv[2];
if (!email) throw Error('Designated email required');
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ['apps/mcp/scripts/local.mjs', 'owner-server', email, '--isolated-test'],
});
await client.connect(transport);
const origin = 'http://127.0.0.1:8795';
async function call(name: string, args: Record<string, unknown> = {}) {
  const r = await client.callTool({ name, arguments: args });
  if (r.isError || !r.structuredContent) throw Error('Failed ' + name);
  return r.structuredContent as Record<string, unknown>;
}
let socket: WebSocket | undefined;
try {
  const front = await call('start_review', { l1: 'en', l2: 'es', mode: 'recall' });
  if (!front.id) throw Error('No due cards');
  const ws = (socket = new WebSocket('ws://127.0.0.1:8795/events', { origin }));
  const read = async () =>
    JSON.parse((await once(ws, 'message', { signal: AbortSignal.timeout(10000) }))[0].toString());
  const proof = await read();
  ws.send(JSON.stringify({ type: 'pair', token: proof.token }));
  await wait(75);
  async function match(event: Promise<{ review: unknown; sequence: number }>, expected: unknown) {
    const data = await event;
    if (JSON.stringify(data.review) !== JSON.stringify(expected)) throw Error('Display mismatch');
    ws.send(JSON.stringify({ type: 'ack', sequence: data.sequence }));
  }
  const initial = read();
  await call('pair_display', { code: proof.code });
  await match(initial, front);
  const revealed = read();
  await match(revealed, await call('submit_review_answer', { id: front.id }));
  const { results } = await call('review_video_examples', {
    id: front.id,
    forms: true,
    sort: 'views',
  });
  const hit = (results as { resultId: string; start: number; end: number }[])[0];
  if (hit) {
    const selected = read();
    const example = await call('select_video_example', { id: front.id, resultId: hit.resultId });
    await match(selected, example);
    await wait(50);
    const clip = example.clip as { start: number; end: number };
    if (!(clip.start === hit.start && clip.end === hit.end && clip.end > clip.start))
      throw Error('Invalid cue');
    const denied = await client.callTool({
      name: 'display_video_example',
      arguments: { id: front.id, action: 'seek', offset: clip.end - clip.start },
    });
    if (!denied.isError) throw Error('Seek at end allowed');
    const event = read();
    await call('display_video_example', { id: front.id, action: 'replay' });
    const replay = await event;
    if (replay.command?.action !== 'replay' || replay.review.clip.end !== clip.end)
      throw Error('Replay changed bounds');
    ws.send(JSON.stringify({ type: 'ack', sequence: replay.sequence }));
    process.stdout.write('Owner clip bounds, exclusive seek and replay passed.\n');
  }
  const next = read();
  await match(next, await call('next_review_card', { id: front.id }));
  const closed = once(ws, 'close');
  await call('disconnect_display');
  await closed;
  process.stdout.write(
    'Owner stdio and paired receiver matched through reveal, next and revoke.\n',
  );
} finally {
  socket?.terminate();
  await client.close();
}
