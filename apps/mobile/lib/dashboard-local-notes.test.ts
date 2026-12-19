import AsyncStorage from '@react-native-async-storage/async-storage';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getCachedNote, getCachedNotesList } from '@/lib/notes-storage';
import { getEntityCacheRow } from '@/lib/sync-db';
import { readDashboardLocalNotes, verifyDashboardNoteIds } from './dashboard-local-notes';

const bytes = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => bytes.get(key) ?? null,
    setItem: async (key: string, value: string) => { bytes.set(key, value); },
  },
}));
vi.mock('@/lib/dashboard-preview-cache', () => ({ dashboardPreviewGeneration: () => 0 }));

vi.mock('@/lib/notes-storage', () => ({
  getCachedNote: vi.fn(),
  getCachedNotesList: vi.fn(),
}));
vi.mock('@/lib/sync-db', () => ({ getEntityCacheRow: vi.fn() }));

const row = (id: number, title: string, text?: string, deleted_at: number | null = null) => ({
  entity: 'note', entity_id: String(id), payload: JSON.stringify({ title, text }), updated_at: 1, deleted_at,
});

beforeEach(() => {
  bytes.clear();
  vi.mocked(getCachedNotesList).mockReset().mockResolvedValue([]);
  vi.mocked(getCachedNote).mockReset().mockResolvedValue(null);
  vi.mocked(getEntityCacheRow).mockReset().mockResolvedValue(null);
});

describe('Dashboard Notes local previews', () => {
  it('uses the requested language, pending note ids and local partial edits', async () => {
    vi.mocked(getCachedNotesList).mockResolvedValue([{ id: -12, title: 'Draft' }]);
    vi.mocked(getCachedNote).mockResolvedValue({ id: -12, title: 'Draft', text: 'Saved body', l2: 1, owner: 1 });
    vi.mocked(getEntityCacheRow).mockResolvedValue(row(-12, 'Renamed locally'));
    await verifyDashboardNoteIds('account-a', 'es', [-12], () => false, true);
    expect(await readDashboardLocalNotes('account-a', 'es')).toEqual([{ id: -12, title: 'Renamed locally', excerpt: 'Saved body' }]);
    expect(getCachedNotesList).toHaveBeenCalledWith('es');
  });

  it('does not revive a note with an offline deletion marker', async () => {
    vi.mocked(getCachedNotesList).mockResolvedValue([{ id: 4, title: 'Deleted' }]);
    vi.mocked(getEntityCacheRow).mockResolvedValue(row(4, 'Deleted', undefined, 500));
    await verifyDashboardNoteIds('account-a', 'es', [4], () => false);
    expect(await readDashboardLocalNotes('account-a', 'es')).toEqual([]);
  });

  it('never previews an unverified legacy row for a different owner', async () => {
    vi.mocked(getCachedNotesList).mockResolvedValue([{ id: 4, title: 'Private old row' }]);
    await verifyDashboardNoteIds('account-a', 'es', [4], () => false);
    expect(await readDashboardLocalNotes('account-b', 'es')).toEqual([]);
    expect(getCachedNote).not.toHaveBeenCalled();
  });

  it('drops a request that changes account or language before the list is ready', async () => {
    let stale = false;
    vi.mocked(getCachedNotesList).mockImplementation(async () => {
      stale = true;
      return [{ id: 7, title: 'Earlier scope' }];
    });
    expect(await readDashboardLocalNotes('account-a', 'fr', () => stale)).toEqual([]);
    expect(getCachedNote).not.toHaveBeenCalled();
  });
});
