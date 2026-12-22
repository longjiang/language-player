// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredLevelTestResult } from '@langplayer/shared';
import { mergeLevelTestHistory, withLevelTestAttemptId } from '@langplayer/utils';
import { canImportLevelTestHistory, claimDeviceLevelTestRun, importLevelTestHistory, loadLevelTestHistory, loadLevelTestRun, refreshLevelTestHistory, saveLevelTestResult, saveLevelTestRun } from './level-test';
const mocks = vi.hoisted(() => ({ sync: vi.fn() }));
vi.mock('@langplayer/api-client', () => ({ syncLevelTestHistory: mocks.sync }));
function result(l2: string, date: string, head = 'word'): StoredLevelTestResult {
  return {
    l2, engine: 'level-test-2pl-v1', scale: 'cefr', theta: 1, se: .2,
    level: 4, levelLow: 3, levelHigh: 5, bands: [], ladder: [], answered: 24,
    responses: [{ head, band: 4, correct: true, answer: 'word' }],
    startedAt: date, completedAt: date, durationMs: 0,
  };
}
describe('account-scoped level test history', () => {
  beforeEach(() => { localStorage.clear(); mocks.sync.mockReset(); });
  it('uses stable legacy IDs across equivalent records and limits to newest 20', () => {
    const r = result('fr', '2026-12-20T00:00:00Z');
    expect(withLevelTestAttemptId(r).attemptId).toBe(withLevelTestAttemptId({ ...r }).attemptId);
    const many = Array.from({ length: 25 }, (_, i) => result('fr', new Date(2026, 11, i + 1).toISOString()));
    const merged = mergeLevelTestHistory('fr', many, many, [result('es', r.completedAt)]);
    expect(merged).toHaveLength(20);
    expect(merged[0]?.completedAt).toBe(many[24]?.completedAt);
  });
  it('keeps offline attempts and merges on the next online history refresh', async () => {
    mocks.sync.mockRejectedValue(new Error('offline'));
    const local = result('fr', '2026-12-20T00:00:00Z', 'local');
    saveLevelTestResult('fr', local, 'alice');
    expect(loadLevelTestHistory('fr', 'alice')).toHaveLength(1);
    expect(loadLevelTestHistory('fr', 'bob')).toEqual([]);
    expect(loadLevelTestHistory('fr')).toEqual([]);
    const remote = result('fr', '2026-12-21T00:00:00Z', 'remote');
    mocks.sync.mockImplementation(async (accountId, _l2, attempts) => ({ accountId, results: [remote, ...attempts] }));
    const merged = await refreshLevelTestHistory('fr', 'alice');
    expect(merged.map(r => r.responses?.[0]?.head)).toEqual(['remote','local']);
    expect(mocks.sync).toHaveBeenLastCalledWith('alice','fr', [expect.objectContaining({ attemptId: expect.any(String) })]);
  });
  it('imports an unowned legacy history only after an explicit claim and blocks other accounts', async () => {
    saveLevelTestResult('fr', result('fr','2026-12-20T00:00:00Z'));
    expect(canImportLevelTestHistory('fr')).toBe(true);
    expect(loadLevelTestHistory('fr','alice')).toEqual([]);
    mocks.sync.mockImplementation(async (accountId, _l2, attempts) => ({ accountId, results: attempts }));
    expect(await importLevelTestHistory('fr','alice')).toHaveLength(1);
    expect(canImportLevelTestHistory('fr')).toBe(false);
    expect(await importLevelTestHistory('fr','bob')).toEqual([]);
    expect(loadLevelTestHistory('fr')).toEqual([]);
    expect(loadLevelTestHistory('fr','alice')).toHaveLength(1);
  });
  it('preserves legacy unfinished tests until the learner explicitly adopts the device run', () => {
    saveLevelTestRun({ id: 'device-run', l2: 'fr', scale: 'cefr', ladder: [], state: { startBand: 4, responses: [] }, queue: [], startedAt: '2026-12-20T00:00:00Z' });
    expect(loadLevelTestRun('fr','alice')).toBeNull();
    expect(loadLevelTestRun('fr','bob')).toBeNull();
    expect(claimDeviceLevelTestRun('fr','alice')?.id).toBe('device-run');
    expect(loadLevelTestRun('fr','alice')?.id).toBe('device-run');
    expect(loadLevelTestRun('fr')).toBeNull();
    expect(claimDeviceLevelTestRun('fr','bob')).toBeNull();
  });
  it('rejects an account-mismatched response rather than caching the other user’s results', async () => {
    mocks.sync.mockResolvedValue({ accountId: 'bob', results: [result('fr','2026-12-20T00:00:00Z')] });
    expect(await refreshLevelTestHistory('fr','alice')).toEqual([]);
    expect(loadLevelTestHistory('fr','alice')).toEqual([]);
  });
});
