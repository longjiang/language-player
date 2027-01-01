import { receiver } from './display';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { setTimeout as wait } from 'node:timers/promises';
import { createInterface } from 'node:readline';
const manual = process.argv[2] === 'browser';
const port = manual ? 8791 : 8792,
  origin = 'http://127.0.0.1:' + port;
const d = receiver(port, Date.now() + (manual ? 600000 : 15000));
await once(d.http, 'listening');
const front = {
  phase: 'front',
  id: 'fixture',
  target: 'brújula',
  context: 'Usamos una brújula para orientarnos en el bosque.',
  remaining: 1,
  mode: 'recall',
  l2: 'es',
};
const back = {
  ...front,
  phase: 'revealed',
  definitions: ['compass'],
  clip: { video: 'vlK9AQ1t9RM', start: 240.569, end: 244.76, timing: 'duration' },
};
d.push(front);
if (manual) {
  process.stdout.write('Fixture display ready\n');
  for await (const cmd of createInterface({ input: process.stdin })) {
    try {
      if (cmd === 'quit') break;
      else if (cmd === 'back') d.push(back);
      else if (cmd === 'stop') d.revoke();
      else if (cmd === 'play' || cmd === 'pause' || cmd === 'replay') d.control({ action: cmd });
      else if (cmd === 'seek') d.control({ action: 'seek', offset: 4 });
      else d.confirm(cmd);
      process.stdout.write('Accepted\n');
    } catch {
      process.stdout.write('Rejected\n');
    }
  }
  d.close();
  process.stdin.pause();
} else {
  const open = (o = origin) => new WebSocket('ws://127.0.0.1:' + port + '/events', { origin: o });
  const read = async (s: WebSocket) => JSON.parse((await once(s, 'message'))[0].toString());
  async function join() {
    const s = open(),
      challenge = await read(s);
    s.send(JSON.stringify({ type: 'pair', token: challenge.token }));
    await wait(30);
    return { s, challenge };
  }
  try {
    const bad = open('https://example.com');
    await once(bad, 'error');
    const first = await join();
    const closed = once(first.s, 'close');
    assert.throws(() => d.confirm('wrong'));
    await closed;
    const { s, challenge } = await join();
    const frontMessage = read(s);
    d.confirm(challenge.code);
    assert.deepEqual((await frontMessage).review, front);
    assert.throws(() => d.confirm(challenge.code));
    assert.throws(() => d.control({ action: 'play' }));
    const ack = (seq: number) => s.send(JSON.stringify({ type: 'ack', sequence: seq }));
    ack(1);
    await wait(30);
    assert.equal(d.status().acknowledged, true);
    const next = read(s);
    d.push(back);
    assert.deepEqual((await next).review, back);
    ack(2);
    await wait(30);
    assert.throws(() => d.control({ action: 'seek', offset: 30 }));
    for (const offset of [-1, 4.191, 4.2, Infinity, NaN])
      assert.throws(() => d.control({ action: 'seek', offset }));
    const event = read(s);
    d.control({ action: 'seek', offset: 3 });
    assert.equal((await event).command.offset, 3);
    const pause = read(s);
    d.control({ action: 'pause' });
    assert.equal((await pause).command.action, 'pause');
    const disconnected = once(s, 'close');
    ack(2);
    await disconnected;
    const reconnect = await join(),
      snapshot = read(reconnect.s);
    d.confirm(reconnect.challenge.code);
    const current = await snapshot;
    assert.deepEqual(current.review, back);
    assert.equal(current.command, undefined);
    const ended = once(reconnect.s, 'close');
    d.revoke();
    await ended;
    assert.equal(d.status().connected, false);
    const short = receiver(port + 2, Date.now() + 250);
    await once(short.http, 'listening');
    const expiring = new WebSocket('ws://127.0.0.1:' + (port + 2) + '/events', {
      origin: 'http://127.0.0.1:' + (port + 2),
    });
    await read(expiring);
    await once(expiring, 'close');
    assert.ok(!short.http.listening);
    process.stdout.write(
      'Display origin, one-use pairing, ACK, seek, reconnect and revoke passed\n',
    );
  } finally {
    d.close();
  }
}
