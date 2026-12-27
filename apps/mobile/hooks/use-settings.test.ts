// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createSettingsV2, type SettingsChange } from '@langplayer/shared';
import { useSettings } from './use-settings';

const fixture = vi.hoisted(() => ({
  enqueue: vi.fn(async (op: { payload: { changes: SettingsChange[] } }) => op.payload.changes),
  pull: () => {},
  getUserSettings: vi.fn(async () => ({ settings_v2: null })),
  cache: vi.fn(),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'fixture' }, loading: false }) }));
vi.mock('@langplayer/api-client', () => ({ useUserDataColumns: () => fixture }));
vi.mock('@/lib/logger', () => ({ bootLogger: { log: vi.fn(), logwarn: vi.fn() } }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {} }));
vi.mock('@/lib/offline-mode', () => ({ initOfflineMode: async () => false, isOfflineModeEnabled: () => false }));
vi.mock('@/lib/sync-engine', () => ({
  enqueueSyncOp: fixture.enqueue,
  subscribeEntity: (_entity: string, cb: () => void) => { fixture.pull = cb; return () => {}; },
}));
vi.mock('@/lib/sync-db', () => ({
  getEntityCacheRow: fixture.cache,
  pendingSettings: async () => fixture.enqueue.mock.calls.flatMap(([op]) => op.payload.changes),
}));
afterEach(cleanup);

it('keeps an optimistic mobile control through a stale pull and sends no bootstrap defaults', async () => {
  const { result } = renderHook(useSettings);
  await waitFor(() => expect(result.current.cloudHydrated).toBe(true));
  act(() => result.current.ensureL2('es'));
  expect(fixture.enqueue).not.toHaveBeenCalled();
  act(() => result.current.updateReview({ dailyNewLimit: 200 }));
  expect(fixture.enqueue).toHaveBeenCalledWith(expect.objectContaining({
    payload: { owner: 'fixture', changes: [expect.objectContaining({ path: ['review', 'dailyNewLimit'], value: 200 })] },
  }));
  const cloud = createSettingsV2('fr');
  cloud.tokenizedText.quickGloss = false;
  fixture.cache.mockResolvedValue({ payload: JSON.stringify({ settings_v2: cloud }) });
  act(() => fixture.pull());
  await waitFor(() => expect(result.current.tokenizedText.quickGloss).toBe(false));
  expect(result.current.review.dailyNewLimit).toBe(200);
  expect(result.current.settings.l2.fr).toBeDefined();
});
