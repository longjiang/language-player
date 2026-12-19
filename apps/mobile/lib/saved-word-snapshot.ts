/**
 * Backup snapshots are separate from the durable per-word sync outbox.
 * Coalesce bursts and serialize writes so an older snapshot cannot finish last.
 */
export function createSavedWordSnapshotWriter<T>(
  write: (snapshot: T) => Promise<void>,
  onError: (error: unknown) => void,
  delayMs = 400,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: { snapshot: T } | undefined;
  let writing: Promise<void> | undefined;

  function stopTimer() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }

  function flush(): Promise<void> {
    stopTimer();
    if (writing) return writing;
    if (!pending) return Promise.resolve();
    writing = (async () => {
      while (pending !== undefined) {
        const { snapshot } = pending;
        pending = undefined;
        try {
          await write(snapshot);
        } catch (error) {
          onError(error);
        }
      }
    })().finally(() => {
      writing = undefined;
      if (pending) void flush();
    });
    return writing;
  }

  return {
    schedule(snapshot: T) {
      pending = { snapshot };
      if (timer === undefined && !writing) {
        timer = setTimeout(() => { void flush(); }, delayMs);
      }
    },
    flush,
    async discard() {
      stopTimer();
      pending = undefined;
      await writing;
    },
  };
}
