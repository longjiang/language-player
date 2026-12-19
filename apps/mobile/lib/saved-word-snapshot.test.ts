import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSavedWordSnapshotWriter } from './saved-word-snapshot';

describe('saved-word snapshot writer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('does no work inline and persists only the latest save or unsave in a burst', async () => {
    const write = vi.fn(async (_snapshot: string[]) => {});
    const writer = createSavedWordSnapshotWriter(write, vi.fn(), 400);
    writer.schedule(['previous', 'new']);
    writer.schedule(['previous']);
    writer.schedule(['previous', 'different']);
    expect(write).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(400);
    expect(write.mock.calls).toEqual([[['previous', 'different']]]);
  });

  it('flushes on demand without waiting for the timer', async () => {
    const write = vi.fn(async (_snapshot: string[]) => {});
    const writer = createSavedWordSnapshotWriter(write, vi.fn(), 400);
    writer.schedule(['word']);
    await writer.flush();
    await vi.advanceTimersByTimeAsync(400);
    expect(write.mock.calls).toEqual([[['word']]]);
  });

  it('never allows a slower older write to overwrite the latest snapshot', async () => {
    let finishFirst!: () => void;
    const write = vi.fn(async (_snapshot: string[]) => {})
      .mockImplementationOnce(() => new Promise<void>((resolve) => { finishFirst = resolve; }));
    const writer = createSavedWordSnapshotWriter(write, vi.fn());
    writer.schedule(['older']);
    const flush = writer.flush();
    writer.schedule(['middle']);
    writer.schedule(['newest']);
    expect(write.mock.calls).toEqual([[['older']]]);
    finishFirst();
    await flush;
    expect(write.mock.calls).toEqual([[['older']], [['newest']]]);
  });

  it('drops pending account data and waits for active writes on logout', async () => {
    let finish!: () => void;
    const write = vi.fn((_snapshot: string) => new Promise<void>(r => { finish = r; }));
    const writer = createSavedWordSnapshotWriter(write, vi.fn());
    writer.schedule('first');
    void writer.flush();
    writer.schedule('second');
    const done = vi.fn();
    const wipe = writer.discard().then(done);
    await vi.advanceTimersByTimeAsync(500);
    expect(done).not.toHaveBeenCalled();
    finish();
    await wipe;
    expect(write.mock.calls).toEqual([['first']]);
  });

  it('reports a failed write and accepts subsequent backups', async () => {
    const failure = new Error('disk full');
    const write = vi.fn(async (_snapshot: string[]) => {}).mockRejectedValueOnce(failure);
    const onError = vi.fn();
    const writer = createSavedWordSnapshotWriter(write, onError);
    writer.schedule(['first']);
    await writer.flush();
    writer.schedule(['next']);
    await writer.flush();
    expect(onError).toHaveBeenCalledWith(failure);
    expect(write.mock.calls).toEqual([[['first']], [['next']]]);
  });
});
