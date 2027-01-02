import { apiClient } from '@langplayer/api-client';
import { hostedReviewHeaders } from './hosted-review-session';
import { fsrs } from '@langplayer/utils';
import type { SrsFields } from '@langplayer/shared';
import {
  createGuardedReviewTransport, GuardedReviewPending, GuardedReviewClosed, resolveGuardedReview, submitGuardedReview,
  type GuardedReviewOperation, type GuardedReviewReceipt, type GuardedReviewTransport, type GuardedRating,
} from '../../../../packages/api-client/src/guarded-review';

/** A single session owns one pending operation and its latest undo. The
 * caller only moves the existing review UI after a confirmed receipt. */
export class GuardedReviewSession {
  pending: GuardedReviewOperation | null = null;
  lastRating: GuardedReviewReceipt | null = null;
  busy = false;
  outcome: 'persistence_unavailable' | 'stale_card' | 'write_pending' | 'never_applied' | null = null;
  constructor(private transport: GuardedReviewTransport = createGuardedReviewTransport({
      get: <T>(path: string) => apiClient.get<T>(path, { headers: hostedReviewHeaders() }),
      post: <T>(path: string, body: unknown) => apiClient.post<T>(path, body, { headers: hostedReviewHeaders() }),
    }),
    private id: () => string = () => crypto.randomUUID()) {}
  private async run(prepare: () => Promise<GuardedReviewOperation>) {
    if (this.busy || this.pending) throw Error('Resolve the pending review first');
    this.busy = true;
    this.outcome = null;
    try {
      const operation = await prepare();
      this.pending = operation;
      try {
        return this.accept(await submitGuardedReview(this.transport, operation));
      } catch (error) {
        if (!(error instanceof GuardedReviewPending)) this.pending = null;
        throw error;
      }
    } catch (error) {
      this.outcome = this.pending ? 'write_pending' :
        (error as {code?:string})?.code === '409' || (error instanceof Error && error.message === 'Refresh stale card')
          ? 'stale_card' : 'persistence_unavailable';
      throw error;
    } finally { this.busy = false; }
  }
  private accept(receipt: GuardedReviewReceipt) {
    this.pending = null;
    this.outcome = null;
    this.lastRating = receipt.kind === 'rate' ? receipt : null;
    return receipt;
  }
  rate(l2: string, wordId: string, shown: SrsFields, rating: GuardedRating) {
    return this.run(async () => {
      const row = await this.transport.card(l2, wordId);
      // Do not silently rate a different revision of material the learner
      // saw. The server additionally compares its exact row revision.
      if (row.state.reps !== shown.reps || row.state.lastReview !== shown.lastReview ||
          row.state.due !== shown.due || row.state.ratingId !== shown.ratingId ||
          row.state.state === 0 || !row.state.reps) throw Error('Refresh stale card');
      return { kind: 'rate', operationId: this.id(), l2, wordId, expectedRevision: row.revision,
        rating, state: fsrs.rate(row.state, rating) };
    });
  }
  undo(l2: string) {
    return this.run(async () => {
      const receipt = this.lastRating;
      if (!receipt || receipt.l2 !== l2) throw Error('No current rating to undo');
      return { kind: 'undo', l2, wordId: receipt.wordId, operationId: this.id(),
        expectedRevision: receipt.revision, ratingOperationId: receipt.operationId };
    });
  }
  async resolve() {
    if (this.busy || !this.pending) throw Error('No pending receipt');
    this.busy = true;
    try { return this.accept(await resolveGuardedReview(this.transport, this.pending)); }
    catch (error) {
      if (error instanceof GuardedReviewClosed) {
        this.pending = null;
        this.outcome = 'never_applied';
      } else this.outcome = 'write_pending';
      throw error;
    }
    finally { this.busy = false; }
  }
}
