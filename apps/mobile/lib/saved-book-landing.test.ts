import { describe, expect, it, vi } from 'vitest';
import { runSavedBookLanding, type SavedBookLandingIO } from './saved-book-landing';

function fixture(local?: string) {
  let active = true;
  const io: SavedBookLandingIO = {
    current: () => active, local: () => local,
    download: vi.fn(async () => 'verified-id'), verify: vi.fn(async () => true),
    refresh: vi.fn(async () => {}), phase: vi.fn(), open: vi.fn(async () => {}),
  };
  return { io, leave: () => { active = false; } };
}

describe('saved book source landing', () => {
  it('shows one download and opens the verified saved resource once', async () => {
    const { io } = fixture();
    expect(await runSavedBookLanding(io)).toBe('opened');
    expect(io.download).toHaveBeenCalledTimes(1);
    expect(io.phase).toHaveBeenNthCalledWith(1, 'downloading');
    expect(io.phase).toHaveBeenNthCalledWith(2, 'opening');
    expect(io.verify).toHaveBeenCalledWith('verified-id');
    expect(io.open).toHaveBeenCalledWith('verified-id');
    expect(io.open).toHaveBeenCalledTimes(1);
  });
  it('existing local book never downloads, still checks identity before opening', async () => {
    const { io } = fixture('local-id');
    expect(await runSavedBookLanding(io)).toBe('opened');
    expect(io.download).not.toHaveBeenCalled();
    expect(io.verify).toHaveBeenCalledWith('local-id');
    expect(io.open).toHaveBeenCalledWith('local-id');
  });
  it('Back/account switch during download cannot open, even if transport completes', async () => {
    const { io, leave } = fixture();
    let complete!: (id: string) => void;
    io.download = vi.fn(() => new Promise<string>(resolve => { complete = resolve; }));
    const pending = runSavedBookLanding(io);
    expect(io.phase).toHaveBeenCalledWith('downloading');
    leave(); complete('verified-id');
    expect(await pending).toBe('stale');
    expect(io.open).not.toHaveBeenCalled();
    expect(io.verify).not.toHaveBeenCalled();
    expect(io.phase).not.toHaveBeenCalledWith('failed');
  });
  it('leaving during refresh prevents navigation after verification', async () => {
    const { io, leave } = fixture('local-id');
    io.refresh = vi.fn(async () => { leave(); });
    expect(await runSavedBookLanding(io)).toBe('stale');
    expect(io.open).not.toHaveBeenCalled();
  });
  it('keeps failure explicit and permits an explicit retry of the same source', async () => {
    const { io } = fixture();
    io.download = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce('verified-id');
    expect(await runSavedBookLanding(io)).toBe('failed');
    expect(io.phase).toHaveBeenLastCalledWith('failed');
    expect(io.open).not.toHaveBeenCalled();
    expect(await runSavedBookLanding(io)).toBe('opened');
    expect(io.download).toHaveBeenCalledTimes(2);
    expect(io.open).toHaveBeenCalledTimes(1);
  });
  it('identity mismatch does not refresh or open an unrelated resource', async () => {
    const { io } = fixture();
    io.verify = vi.fn(async () => false);
    expect(await runSavedBookLanding(io)).toBe('failed');
    expect(io.refresh).not.toHaveBeenCalled();
    expect(io.open).not.toHaveBeenCalled();
  });
  it('stale attempt at entry starts no download', async () => {
    const { io, leave } = fixture(); leave();
    expect(await runSavedBookLanding(io)).toBe('stale');
    expect(io.download).not.toHaveBeenCalled();
  });
});
