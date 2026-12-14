/**
 * Small async helpers for the reader's best-effort work.
 *
 * Every step the bookshelf waits on before it can render is bounded (ADR-0063's
 * lesson, applied to storage/parsing as well as the network): a record that
 * hangs or an archive that never finishes must cost that one book its extra, not
 * the shelf.
 */

/** Reject when `promise` has not settled within `ms` (the timer is cleared). */
export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
