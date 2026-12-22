import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredLevelTestResult } from '@langplayer/shared';
import { canImportLevelTestHistory, importLevelTestHistory, loadLevelTestHistory, refreshLevelTestHistory, saveLevelTestResult } from './level-test';
const mocks = vi.hoisted(() => ({ store: new Map<string,string>(), sync: vi.fn() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => mocks.store.get(key) ?? null,
    setItem: async (key: string, value: string) => { mocks.store.set(key, value); },
    removeItem: async (key: string) => { mocks.store.delete(key); },
  },
}));
vi.mock('./connectivity', () => ({ getConnectivity: () => 'online' }));
vi.mock('./offline-mode', () => ({ isOfflineModeEnabled: () => false }));
vi.mock('@langplayer/api-client', () => ({ syncLevelTestHistory: mocks.sync }));
function result(day: number): StoredLevelTestResult {
  return {
    l2: 'fr', engine: 'level-test-2pl-v1', scale: 'cefr', theta: 1, se: .2,
    level: 4, levelLow: 3, levelHigh: 5, bands: [], ladder: [], answered: 24,
    responses: [], startedAt: new Date(2026,11,day).toISOString(), completedAt: new Date(2026,11,day).toISOString(), durationMs: 0,
  };
}
describe('mobile level test history', () => {
  beforeEach(() => { mocks.store.clear(); mocks.sync.mockReset(); });
  it('retries local offline history and merges the other device’s history without exposing another account', async () => {
    mocks.sync.mockRejectedValue(new Error('offline'));
    await saveLevelTestResult('fr', result(20), 'alice');
    expect(await loadLevelTestHistory('fr','alice')).toHaveLength(1);
    expect(await loadLevelTestHistory('fr','bob')).toEqual([]);
    mocks.sync.mockImplementation(async (accountId, _l2, attempts) => ({ accountId, results: [result(21), ...attempts] }));
    expect(await refreshLevelTestHistory('fr','alice')).toHaveLength(2);
  });
  it('only imports unowned device history once, into the explicitly selected account', async () => {
    await saveLevelTestResult('fr', result(20));
    expect(await canImportLevelTestHistory('fr')).toBe(true);
    expect(await loadLevelTestHistory('fr','alice')).toEqual([]);
    mocks.sync.mockImplementation(async (accountId, _l2, attempts) => ({ accountId, results: attempts }));
    expect(await importLevelTestHistory('fr','alice')).toHaveLength(1);
    expect(await canImportLevelTestHistory('fr')).toBe(false);
    expect(await importLevelTestHistory('fr','bob')).toEqual([]);
    expect(await loadLevelTestHistory('fr')).toEqual([]);
  });
});
