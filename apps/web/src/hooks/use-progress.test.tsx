// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readStoredLevel, readStoredLevels, useProgress } from './use-progress';

const api = vi.hoisted(() => ({ getProgress: vi.fn(), putProgress: vi.fn() }));
vi.mock('next-auth/react', () => ({ useSession: () => ({ status: 'authenticated' }) }));
vi.mock('@langplayer/api-client', () => ({ useUserDataColumns: () => api }));

describe('clear a profile level', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    api.getProgress.mockResolvedValue({ progress: { tr: { level: 1, time: 1000, weeklyHours: 5 } } });
    api.putProgress.mockResolvedValue({ success: true });
  });
  afterEach(() => vi.useRealTimers());

  it('clears only the active L2 and sends explicit clear without losing progress', async () => {
    localStorage.setItem('zthProgress', JSON.stringify({ tr: { level: 1, time: 1000, weeklyHours: 5 }, fr: { level: 3 } }));
    const { result } = renderHook(() => useProgress('tr'));
    await waitFor(() => expect(result.current.level).toBe(1));
    vi.useFakeTimers();
    act(() => result.current.setLevel(undefined));
    expect(result.current.level).toBeUndefined();
    expect(readStoredLevel('tr')).toBeUndefined();
    expect(readStoredLevels()).toEqual({ fr: 3 });
    expect(JSON.parse(localStorage.getItem('zthProgress')!)).toEqual({ tr: { level: null, time: 1000, weeklyHours: 5 }, fr: { level: 3 } });
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(api.putProgress).toHaveBeenCalledWith('tr', expect.objectContaining({ level: null, clearLevel: true, time: 1000, weeklyHours: 5 }));
    act(() => result.current.setLevel(2));
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(api.putProgress.mock.calls.at(-1)?.[1]).not.toHaveProperty('clearLevel');
  });

  it('honors a server-cleared level instead of restoring a local stale selection', async () => {
    localStorage.setItem('zthProgress', JSON.stringify({ tr: { level: 1, time: 1000 } }));
    api.getProgress.mockResolvedValue({ progress: { tr: { level: null, time: 1000 } } });
    const { result } = renderHook(() => useProgress('tr'));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('zthProgress')!).tr.level).toBeNull());
    expect(result.current.level).toBeUndefined();
    expect(readStoredLevels()).toEqual({});
  });
});
