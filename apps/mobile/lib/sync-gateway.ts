/**
 * Request-level sync rejections from the production gate (SPEC-113/SPEC-053).
 *
 * The gate in front of the Flask API answers 413 for a body above its cap and
 * 418 for a request its WAF blocks before Flask runs. Neither is an answer
 * from `/sync/push`: no op in that request has been applied, and no op list is
 * returned. Retrying the same batch forever would leave every row behind the
 * blocked one pending indefinitely.
 *
 * A rejected batch is split in half (keeping the original order) until the
 * ordinary rows get through. Only a request carrying one single op that is
 * still rejected is an indivisible failure; it is marked error so it stops
 * blocking the rest. This module owns those rules and their persisted error
 * spelling; the engine owns the network round-trip and database writes.
 */

export type SyncGatewayStatus = 413 | 418;

export interface SyncPushResult {
  ok: boolean;
  idempotency_key: string;
  entity?: string;
  entity_id?: string;
  error?: string;
  dropped?: boolean;
}

export type SyncPushBatchReply =
  | { kind: 'results'; results: SyncPushResult[] }
  | { kind: 'gateway'; status: SyncGatewayStatus };

/** Statuses documented as the production gate refusing the wire request. */
export function isSyncGatewayStatus(status: number): status is SyncGatewayStatus {
  return status === 413 || status === 418;
}

const GATEWAY_SKIP_PREFIX = 'gateway_blocked:';

/** Stored in `outbox.last_error`; the Sync Status UI translates it. */
export function gatewaySkipError(status: SyncGatewayStatus): string {
  return `${GATEWAY_SKIP_PREFIX}${status}`;
}

/** Parse the persisted marker, returning null for every other error string. */
export function gatewayStatusFromSkipError(error: string | null | undefined): SyncGatewayStatus | null {
  if (!error?.startsWith(GATEWAY_SKIP_PREFIX)) return null;
  const value = Number(error.slice(GATEWAY_SKIP_PREFIX.length));
  return isSyncGatewayStatus(value) ? value : null;
}

export interface IsolateGatewayBatchArgs<T extends { idempotency_key: string }> {
  batch: T[];
  /** One POST to `/sync/push`; must classify the gate's statuses, not throw. */
  send: (batch: T[]) => Promise<SyncPushBatchReply>;
  applyResults: (batch: T[], results: SyncPushResult[]) => Promise<void> | void;
  skipOp: (op: T, status: SyncGatewayStatus) => Promise<void> | void;
  onSplit?: (size: number, status: SyncGatewayStatus) => void;
}

/**
 * Push one batch; on a gate-level rejection split it in original order until
 * each surviving op succeeds or an op is rejected on its own. Results are
 * applied as soon as their sub-batch answers, so unrelated ops do not wait
 * for (or fail with) a blocked neighbour.
 */
export async function pushBatchIsolatingGateway<T extends { idempotency_key: string }>(
  args: IsolateGatewayBatchArgs<T>,
): Promise<void> {
  const { batch } = args;
  if (batch.length === 0) return;

  // Immutable settings edits can fill a long offline queue. Flask rejects
  // more than MAX_PUSH_OPS before evaluating any individual operation.
  const limit = 200;
  if (batch.length > limit) {
    for (let i = 0; i < batch.length; i += limit) {
      await pushBatchIsolatingGateway({ ...args, batch: batch.slice(i, i + limit) });
    }
    return;
  }

  const reply = await args.send(batch);
  if (reply.kind === 'results') {
    await args.applyResults(batch, reply.results);
    return;
  }

  if (batch.length === 1) {
    await args.skipOp(batch[0]!, reply.status);
    return;
  }

  args.onSplit?.(batch.length, reply.status);
  const mid = Math.ceil(batch.length / 2);
  await pushBatchIsolatingGateway({ ...args, batch: batch.slice(0, mid) });
  await pushBatchIsolatingGateway({ ...args, batch: batch.slice(mid) });
}
