import { apiClient } from './client';
import type { SrsFields } from '@langplayer/shared';

export type GuardedRating = 'again' | 'hard' | 'good' | 'easy';
export type GuardedReviewRow = { state: SrsFields; revision: string };
type OperationBase = { operationId: string; l2: string; wordId: string; expectedRevision: string };
export type GuardedReviewOperation =
  | (OperationBase & { kind: 'rate'; rating: GuardedRating; state: SrsFields })
  | (OperationBase & { kind: 'undo'; ratingOperationId: string });
export type GuardedReviewReceipt = GuardedReviewRow & {
  operationId: string;
  requestDigest: string;
  kind: 'rate' | 'undo';
  l2: string;
  wordId: string;
  previousState: SrsFields;
  ratingId: string | null;
  voidedRatingId: string | null;
};
export interface GuardedReviewTransport {
  card(l2: string, wordId: string): Promise<GuardedReviewRow>;
  apply(operation: GuardedReviewOperation): Promise<GuardedReviewReceipt>;
  receipt(operationId: string): Promise<GuardedReviewReceipt>;
}
export function createGuardedReviewTransport(client: Pick<typeof apiClient, "get" | "post"> = apiClient): GuardedReviewTransport {
  return {
  card: (l2, wordId) =>
    client.get<GuardedReviewRow>(`/srs/review-card/${encodeURIComponent(l2)}/${encodeURIComponent(wordId)}`),
  apply: operation => client.post<GuardedReviewReceipt>('/srs/review-operations', operation),
  receipt: operationId =>
    client.get<GuardedReviewReceipt>(`/srs/review-operations/${encodeURIComponent(operationId)}`),
  };
}
export const guardedReviewTransport = createGuardedReviewTransport();

// Keep the exact request on an uncertain outcome. Never construct a new
// operation ID or resubmit a POST merely because the response was lost.
export class GuardedReviewPending extends Error {
  constructor(readonly operation: GuardedReviewOperation) { super('Review outcome uncertain; resolve its receipt first'); }
}
function match(operation: GuardedReviewOperation, receipt: GuardedReviewReceipt) {
  if (!receipt || receipt.operationId !== operation.operationId || receipt.kind !== operation.kind ||
      receipt.l2 !== operation.l2 || receipt.wordId !== operation.wordId ||
      !/^[a-f0-9]{64}$/.test(receipt.revision) ||
      !/^[a-f0-9]{64}$/.test(receipt.requestDigest) ||
      !receipt.state || !receipt.previousState ||
      (operation.kind === 'rate' && (receipt.ratingId !== `mcp:${operation.operationId}` ||
        receipt.state.rating !== operation.rating)) ||
      (operation.kind === 'undo' && receipt.voidedRatingId !== `mcp:${operation.ratingOperationId}`))
    throw new GuardedReviewPending(operation);
  return receipt;
}
export async function resolveGuardedReview(
  transport: GuardedReviewTransport, operation: GuardedReviewOperation,
): Promise<GuardedReviewReceipt> {
  try { return match(operation, await transport.receipt(operation.operationId)); }
  catch { throw new GuardedReviewPending(operation); }
}
export async function submitGuardedReview(
  transport: GuardedReviewTransport, operation: GuardedReviewOperation,
): Promise<GuardedReviewReceipt> {
  try { return match(operation, await transport.apply(operation)); }
  catch (error) {
    const code = (error as {code?: string})?.code;
    // Definitive client/auth/stale errors do not need a new mutation.
    if (code && ['400','401','403','404','409'].includes(code)) throw error;
    return resolveGuardedReview(transport, operation);
  }
}
