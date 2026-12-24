/** Read and prepare one selected file at a time to avoid retaining large
 * ArrayBuffers in memory. An explicit card tap promotes that file ahead of
 * background preparations; it does not wait for any cloud transfer. */
export function createBookPreparationQueue() {
  type Job = { id: number; run: () => Promise<string | null>; result: Promise<string | null> };
  const byId = new Map<number, Job>();
  const pending: Job[] = [];
  let running = false;

  async function drain() {
    if (running) return;
    running = true;
    try {
      while (pending.length) {
        const job = pending.shift()!;
        try {
          await job.run();
        } finally {
          byId.delete(job.id);
        }
      }
    } finally {
      running = false;
    }
  }

  return {
    enqueue(id: number, prepare: () => Promise<string | null>) {
      let resolve!: (id: string | null) => void;
      const result = new Promise<string | null>(done => { resolve = done; });
      const job: Job = {
        id, result,
        run: async () => {
          try {
            const prepared = await prepare();
            resolve(prepared);
            return prepared;
          } catch {
            resolve(null);
            return null;
          }
        },
      };
      byId.set(id, job);
      pending.push(job);
      // Publish all selection cards before starting file preparation.
      queueMicrotask(() => { void drain(); });
      return result;
    },
    prioritize(id: number) {
      const job = byId.get(id);
      if (!job) return null;
      const index = pending.indexOf(job);
      if (index > 0) {
        pending.splice(index, 1);
        pending.unshift(job);
      }
      return job.result;
    },
  };
}

/** Reserve the cloud-transfer scheduling order before preparing bytes. This
 * allows a prioritized local import to open without jumping the upload line.
 * The transfer callbacks themselves enqueue in the existing serial uploader. */
export function createBookTransferScheduler() {
  let tail = Promise.resolve();
  return (prepared: Promise<string | null>, schedule: () => void) => {
    tail = tail.then(async () => {
      if (await prepared) schedule();
    }).catch(() => {});
    return tail;
  };
}
