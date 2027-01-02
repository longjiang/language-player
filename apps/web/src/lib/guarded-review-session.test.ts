import { describe, expect, it, vi } from 'vitest';
import { fsrs } from '@langplayer/utils';
import { GuardedReviewSession } from './guarded-review-session';
import type { GuardedReviewTransport, GuardedReviewOperation, GuardedReviewReceipt } from '../../../../packages/api-client/src/guarded-review';

function fixture() {
  const state = fsrs.rate(fsrs.newCard(Date.now()-86400000), 'easy', Date.now()-86400000);
  const mock: GuardedReviewTransport = {
    card: vi.fn(async () => ({ state, revision: 'a'.repeat(64) })),
    apply: vi.fn(async (op: GuardedReviewOperation): Promise<GuardedReviewReceipt> => receipt(op)),
    receipt: vi.fn(async () => { throw { code: '409' }; }),
  };
  function receipt(op: GuardedReviewOperation): GuardedReviewReceipt {
    return { operationId: op.operationId, l2: op.l2, wordId: op.wordId, kind: op.kind,
      revision: 'b'.repeat(64), requestDigest: 'c'.repeat(64), previousState: state,
      ratingId: op.kind==='rate' ? 'mcp:'+op.operationId : null,
      voidedRatingId: op.kind==='undo' ? 'mcp:'+op.ratingOperationId : null,
      state: op.kind==='rate' ? { ...op.state, rating: op.rating, ratingId:'mcp:'+op.operationId } : state };
  }
  const session = new GuardedReviewSession(mock, () => 'fixture-unique-id');
  return { state, mock, session, receipt };
}
describe('guarded review session', () => {
  it('rates authoritative state and undoes its exact receipt', async () => {
    const { state, mock, session } = fixture();
    const rate = await session.rate('es','word',state,'easy');
    expect(rate.state.reps).toBe(state.reps+1);
    const undo = await session.undo('es');
    expect(undo.state).toEqual(state);
    expect(mock.apply).toHaveBeenLastCalledWith(expect.objectContaining({ kind:'undo', expectedRevision:rate.revision, ratingOperationId:rate.operationId }));
    expect(session.lastRating).toBeNull();
  });
  it('does not send a rating for a changed card', async () => {
    const { state, mock, session } = fixture();
    await expect(session.rate('es','word',{ ...state,reps:state.reps+1 },'again')).rejects.toThrow('stale');
    expect(mock.apply).not.toHaveBeenCalled();
  });
  it('does not issue a competing write during an in-flight operation', async () => {
    const { state, mock, session } = fixture();
    const first = session.rate('es','word',state,'easy');
    await expect(session.rate('es','word',state,'good')).rejects.toThrow('pending');
    await first;
    expect(mock.apply).toHaveBeenCalledTimes(1);
  });
  it('resolves a lost response by receipt without a second POST', async () => {
    const { state, mock, session, receipt } = fixture();
    let op: GuardedReviewOperation|undefined;
    vi.mocked(mock.apply).mockImplementationOnce(async request => { op=request; throw {code:'NETWORK_ERROR'}; });
    vi.mocked(mock.receipt).mockImplementationOnce(async () => receipt(op!));
    const r = await session.rate('es','word',state,'good');
    expect(r.operationId).toBe(op!.operationId);
    expect(mock.apply).toHaveBeenCalledTimes(1);
  });
  it('blocks other writes while a receipt is uncertain, then resolves only it', async () => {
    const { state, mock, session, receipt } = fixture();
    let op: GuardedReviewOperation|undefined;
    vi.mocked(mock.apply).mockImplementationOnce(async request => { op=request; throw {code:'NETWORK_ERROR'}; });
    await expect(session.rate('es','word',state,'good')).rejects.toThrow('uncertain');
    await expect(session.undo('es')).rejects.toThrow('pending');
    vi.mocked(mock.receipt).mockImplementationOnce(async () => receipt(op!));
    const resolved = await session.resolve();
    expect(resolved.operationId).toBe(op!.operationId);
    expect(mock.apply).toHaveBeenCalledTimes(1);
  });
});

// A terminal missing receipt is distinct from an uncertain network failure.
it('closes the exact unapplied request and permits a new authorized decision', async () => {
  const { state, mock, session } = fixture();
  vi.mocked(mock.apply).mockRejectedValueOnce({ code: 'NETWORK_ERROR' });
  await expect(session.rate('es','word',state,'good')).rejects.toThrow('uncertain');
  const pending = session.pending!;
  mock.resolve = vi.fn(async (op: GuardedReviewOperation) => ({ kind:'closed' as const, operationKind:op.kind, outcome:'never_applied' as const, operationId:op.operationId, l2:op.l2, wordId:op.wordId, expectedRevision:op.expectedRevision, requestDigest:'c'.repeat(64) }));
  await expect(session.resolve()).rejects.toThrow('closed without changes');
  expect(mock.resolve).toHaveBeenCalledWith(pending);
  expect(session.pending).toBeNull();
  expect(session.outcome).toBe('never_applied');
  expect(mock.apply).toHaveBeenCalledTimes(1);
});
