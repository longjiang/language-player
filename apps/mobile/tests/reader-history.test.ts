import { expect, it, vi } from 'vitest';
import { loadVisitedSites, recordVisit, removeVisitedSite, renameVisitedSite } from '../lib/reader-history';

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) },
}));

it('isolates visits, renames, deletes and the 50-site limit by learning language', async () => {
  const url = 'https://example.org';
  const legacy = 'lp:web-reader:visited-sites:v1';
  storage.set(legacy, JSON.stringify([{ url }]));
  expect(await loadVisitedSites('es')).toEqual([]);
  await recordVisit('ja', url, '日本語');
  await recordVisit('es', url, 'Español');
  await renameVisitedSite('es', url, 'Hola');
  expect((await loadVisitedSites('es'))[0]?.title).toBe('Hola');
  await removeVisitedSite('es', url);
  expect(await loadVisitedSites('es')).toEqual([]);
  for (let i = 0; i < 51; i++) await recordVisit('es', url + '/' + i, String(i));
  expect(await loadVisitedSites('es')).toHaveLength(50);
  expect((await loadVisitedSites('ja'))[0]?.title).toBe('日本語');
  expect(storage.get(legacy)).toBe(JSON.stringify([{ url }]));
});
