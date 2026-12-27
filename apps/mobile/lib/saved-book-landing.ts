/** SPEC-153: one explicit saved-book landing; no network or navigation after it
 * stops being current. The underlying shelf download may already be in flight
 * and is not abortable by this adapter. Do not mistake a declined open for a
 * failed transfer or automatically retry it. */
export type SavedBookLandingPhase = 'downloading' | 'opening' | 'failed';
export interface SavedBookLandingIO {
  current(): boolean;
  local(): string | undefined;
  download(): Promise<string | null>;
  verify(id: string): Promise<boolean>;
  refresh(): Promise<void>;
  phase(phase: SavedBookLandingPhase): void;
  open(id: string): Promise<void>;
}
export async function runSavedBookLanding(io: SavedBookLandingIO): Promise<'opened' | 'failed' | 'stale'> {
  if (!io.current()) return 'stale';
  try {
    let id = io.local();
    if (!id) {
      io.phase('downloading');
      id = (await io.download()) ?? undefined;
    }
    if (!io.current()) return 'stale';
    if (!id || !(await io.verify(id))) throw new Error('saved book unavailable');
    if (!io.current()) return 'stale';
    io.phase('opening');
    await io.refresh();
    if (!io.current()) return 'stale';
    await io.open(id);
    return io.current() ? 'opened' : 'stale';
  } catch {
    if (!io.current()) return 'stale';
    io.phase('failed');
    return 'failed';
  }
}

/** A measured page can still be the page preceding a deferred saved jump. */
export function savedPageReady<T>(pagination: {
  hasMeasured: boolean; measuring: boolean; flipping: boolean;
  blocks: T[] | null; visibleBlocks: T[] | null;
}, target?: number): boolean {
  const { hasMeasured, measuring, flipping, blocks, visibleBlocks } = pagination;
  if (!hasMeasured || measuring || flipping || !visibleBlocks?.length) return false;
  if (target === undefined) return true;
  const block = blocks?.[target];
  return block !== undefined && visibleBlocks.includes(block);
}
