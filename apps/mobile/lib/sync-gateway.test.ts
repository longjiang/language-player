import { describe, expect, it, vi } from 'vitest';
import {
  gatewaySkipError,
  gatewayStatusFromSkipError,
  isSyncGatewayStatus,
  pushBatchIsolatingGateway,
  type SyncGatewayStatus,
  type SyncPushBatchReply,
} from './sync-gateway';

type Op = { idempotency_key: string; blocked?: boolean };
const op = (key: string, blocked = false): Op => ({ idempotency_key: key, blocked });

function harness(handler: (batch: Op[]) => SyncPushBatchReply) {
  const sent: string[][] = [];
  const applied = vi.fn(async (batch: Op[]) => {});
  const skipped: Array<{ key: string; status: SyncGatewayStatus }> = [];
  const run = (batch: Op[]) =>
    pushBatchIsolatingGateway({
      batch,
      send: async (current) => {
        sent.push(current.map((o) => o.idempotency_key));
        return handler(current);
      },
      applyResults: async (batch, results) => {
        await applied(batch);
        expect(results.map((r) => r.idempotency_key)).toEqual(batch.map((o) => o.idempotency_key));
      },
      skipOp: (op, status) => {
        skipped.push({ key: op.idempotency_key, status });
      },
    });
  return { run, sent, applied, skipped };
}

const ok = (batch: Op[]): SyncPushBatchReply => ({
  kind: 'results',
  results: batch.map((o) => ({ ok: true, idempotency_key: o.idempotency_key })),
});

describe('sync gateway status classification', () => {
  it('recognises only the two gate-rejected statuses', () => {
    expect(isSyncGatewayStatus(413)).toBe(true);
    expect(isSyncGatewayStatus(418)).toBe(true);
    expect(isSyncGatewayStatus(401)).toBe(false);
    expect(isSyncGatewayStatus(500)).toBe(false);
    expect(isSyncGatewayStatus(502)).toBe(false);
  });

  it('round-trips the persisted skip marker', () => {
    expect(gatewaySkipError(418)).toBe('gateway_blocked:418');
    expect(gatewayStatusFromSkipError('gateway_blocked:413')).toBe(413);
    expect(gatewayStatusFromSkipError('gateway_blocked:500')).toBeNull();
    expect(gatewayStatusFromSkipError('push failed: HTTP 418')).toBeNull();
    expect(gatewayStatusFromSkipError(null)).toBeNull();
  });
});

describe('pushBatchIsolatingGateway', () => {
  it('splits a 418 batch until the blocked op is isolated and keeps the others moving', async () => {
    const h = harness((batch) =>
      batch.some((o) => o.blocked) ? { kind: 'gateway', status: 418 } : ok(batch),
    );
    const batch = [op('a'), op('b', true), op('c'), op('d'), op('e')];

    await h.run(batch);

    expect(h.skipped).toEqual([{ key: 'b', status: 418 }]);
    expect(h.applied.mock.calls.flatMap(([b]) => b.map((o: Op) => o.idempotency_key))).toEqual([
      'a',
      'c',
      'd',
      'e',
    ]);
    // The initial request is followed by two halves; every send carries more
    // than the single blocked op, which is the one that is marked skipped.
    expect(h.sent[0]).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(h.sent.length).toBeGreaterThan(1);
  });

  it('lets a batch-time 413 shrink into phrases that fit the gate', async () => {
    const h = harness((batch) =>
      batch.length > 2 ? { kind: 'gateway', status: 413 } : ok(batch),
    );
    const batch = ['a', 'b', 'c', 'd', 'e'].map((key) => op(key));

    await h.run(batch);

    expect(h.skipped).toEqual([]);
    expect(h.applied.mock.calls.flatMap(([b]) => b.map((o: Op) => o.idempotency_key))).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
    ]);
  });

  it('isolates every blocked op in a batch, not only the first one', async () => {
    const h = harness((batch) =>
      batch.some((o) => o.blocked) ? { kind: 'gateway', status: 418 } : ok(batch),
    );
    const batch = [op('a'), op('b', true), op('c'), op('d', true), op('e')];

    await h.run(batch);

    expect(h.skipped.map((s) => s.key).sort()).toEqual(['b', 'd']);
    expect(h.applied.mock.calls.flatMap(([b]) => b.map((o: Op) => o.idempotency_key))).toEqual([
      'a',
      'c',
      'e',
    ]);
  });

  it('marks a lone rejected op once and does not resend it', async () => {
    const h = harness(() => ({ kind: 'gateway', status: 418 }));

    await h.run([op('only', true)]);

    expect(h.sent).toEqual([['only']]);
    expect(h.applied).not.toHaveBeenCalled();
    expect(h.skipped).toEqual([{ key: 'only', status: 418 }]);
  });

  it('does not turn a thrown request error into a skipped op', async () => {
    const skipped = vi.fn();
    await expect(
      pushBatchIsolatingGateway({
        batch: [op('a')],
        send: async () => {
          throw new Error('network down');
        },
        applyResults: () => {},
        skipOp: skipped,
      }),
    ).rejects.toThrow('network down');
    expect(skipped).not.toHaveBeenCalled();
  });

  it('does nothing for an empty batch', async () => {
    const send = vi.fn();
    await pushBatchIsolatingGateway({
      batch: [],
      send,
      applyResults: () => {},
      skipOp: () => {},
    });
    expect(send).not.toHaveBeenCalled();
  });
});

it('keeps a long offline queue ordered within Flask’s operation cap', async () => {
  const { run, sent } = harness(ok);
  const batch = Array.from({ length: 401 }, (_, i) => op(String(i)));
  await run(batch);
  expect(sent.map(chunk => chunk.length)).toEqual([200, 200, 1]);
  expect(sent.flat()).toEqual(batch.map(entry => entry.idempotency_key));
});
