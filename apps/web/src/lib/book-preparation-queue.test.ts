import { describe, expect, it } from 'vitest';
import { createBookImports, type BookImport } from '@langplayer/shared';
import { createBookPreparationQueue, createBookTransferScheduler } from './book-preparation-queue';

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
};

describe('local-first book imports', () => {
  it('shows every card, promotes tapped local preparation, and reserves serial transfers in drop order', async () => {
    let cards: BookImport[] = [];
    const imports = createBookImports(rows => { cards = rows; });
    const preparation = createBookPreparationQueue();
    const schedule = createBookTransferScheduler();
    const handles = imports.begin(['a.epub', 'b.epub', 'c.epub'], 1000);
    const aGate = deferred();
    const bGate = deferred();
    const uploadGate = deferred();
    const prepared: number[] = [];
    const uploaded: number[] = [];
    const completed: Promise<void>[] = [];
    const jobs = handles.map((card, index) => {
      const ready = preparation.enqueue(card.id, async () => {
        if (index === 0) await aGate.promise;
        if (index === 1) await bGate.promise;
        prepared.push(index);
        card.update({ localId: String(index) });
        return String(index);
      });
      void schedule(ready, () => completed.push(card.upload(async () => {
        uploaded.push(index);
        if (index === 0) await uploadGate.promise;
      })));
      return ready;
    });
    expect(cards.map(c => [c.fileName, c.addedAt])).toEqual([['a.epub', 1000], ['b.epub', 999], ['c.epub', 998]]);
    await Promise.resolve(); // first local preparation has started
    const tapped = preparation.prioritize(handles[2]!.id);
    expect(tapped).toBe(jobs[2]);
    expect(preparation.prioritize(handles[2]!.id)).toBe(tapped);
    aGate.resolve();
    expect(await tapped).toBe('2');
    expect(prepared).toEqual([0, 2]);
    // C is locally openable while B is still preparing and A uploading.
    expect(cards[2]?.localId).toBe('2');
    bGate.resolve();
    await Promise.all(jobs);
    await schedule(Promise.resolve('done'), () => {});
    expect(prepared).toEqual([0, 2, 1]);
    expect(uploaded).toEqual([0]);
    uploadGate.resolve();
    await Promise.all(completed);
    expect(uploaded).toEqual([0, 1, 2]);
    expect(cards).toEqual([]);
  });

  it('continues after a preparation fails and never starts its transfer', async () => {
    const preparation = createBookPreparationQueue();
    const schedule = createBookTransferScheduler();
    const events: string[] = [];
    const failed = preparation.enqueue(1, async () => { throw new Error('bad file'); });
    const success = preparation.enqueue(2, async () => 'good');
    void schedule(failed, () => events.push('failed'));
    await schedule(success, () => events.push('good'));
    expect(await failed).toBeNull();
    expect(events).toEqual(['good']);
  });
});
