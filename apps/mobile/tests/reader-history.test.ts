import { expect, it, vi } from 'vitest';
import {
  clearAllVisitedSites, clearRecentReaderSearches, clearVisitedSites, languagesWithVisitedSites,
  loadRecentReaderSearches, loadVisitedSites, recordVisit, rememberReaderSearch,
  removeVisitedSite, renameVisitedSite,
} from '../lib/reader-history';

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (key: string) => storage.get(key),
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    getAllKeys: () => Array.from(storage.keys()),
  },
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

it('counts and clears language-scoped histories without touching the legacy pool', async () => {
  storage.clear();
  storage.set('lp:web-reader:visited-sites:v1', JSON.stringify([{ url: 'https://legacy.test' }]));
  storage.set('unrelated', 'keep');
  await recordVisit('es', 'https://example.org/es', 'Español');
  await recordVisit('ja', 'https://example.org/ja', '日本語');
  expect(await languagesWithVisitedSites()).toEqual(['es', 'ja']);
  await clearVisitedSites('es');
  expect(await loadVisitedSites('es')).toEqual([]);
  expect(await languagesWithVisitedSites()).toEqual(['ja']);
  await clearAllVisitedSites();
  expect(await loadVisitedSites('ja')).toEqual([]);
  expect(await languagesWithVisitedSites()).toEqual([]);
  expect(storage.get('lp:web-reader:visited-sites:v1')).toBeTruthy();
  expect(storage.get('unrelated')).toBe('keep');
});

it('keeps the latest 10 distinct recent reader searches per language', async () => {
  storage.clear();
  for (const query of ['a', 'b', 'a']) await rememberReaderSearch('zh', query);
  expect(await loadRecentReaderSearches('zh')).toEqual(['a', 'b']);
  expect(await loadRecentReaderSearches('es')).toEqual([]);
  for (let i = 0; i < 12; i++) await rememberReaderSearch('zh', `q${i}`);
  const recent = await loadRecentReaderSearches('zh');
  expect(recent).toHaveLength(10);
  expect(recent[0]).toBe('q11');
  await clearRecentReaderSearches('zh');
  expect(await loadRecentReaderSearches('zh')).toEqual([]);
});
