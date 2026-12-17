// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { visitedSitesKey } from '@langplayer/shared';
import {
  faviconUrlFor,
  readRecentSearches,
  readVisitedSites,
  readWebReaderWidgetData,
  recentSearchesKey,
} from './web-reader-widget-data';

beforeEach(() => {
  localStorage.clear();
});

describe('Web Reader dashboard data (SPEC-145/146)', () => {
  it('reads only the active L2, newest first, dropping duplicates and malformed rows', () => {
    localStorage.setItem(visitedSitesKey('es'), JSON.stringify([
      { url: 'https://old.example/a', title: 'Old', visitedAt: 100 },
      { url: 'https://new.example/b', title: '', visitedAt: 300 },
      null,
      { url: 42 },
      { url: 'https://new.example/b', title: 'Dup', visitedAt: 200 },
      { url: 'https://mid.example/c', visitedAt: 250 },
    ]));
    localStorage.setItem(visitedSitesKey('ja'), JSON.stringify([
      { url: 'https://ja.example', title: 'Japanese', visitedAt: 900 },
    ]));

    expect(readVisitedSites('es')).toEqual([
      { url: 'https://new.example/b', title: 'https://new.example/b', visitedAt: 300 },
      { url: 'https://mid.example/c', title: 'https://mid.example/c', visitedAt: 250 },
      { url: 'https://old.example/a', title: 'Old', visitedAt: 100 },
    ]);
    expect(readVisitedSites('ja')).toHaveLength(1);
    expect(readVisitedSites('fr')).toEqual([]);
  });

  it('reads and caps recent searches per language, ignoring non-strings', () => {
    const searches = Array.from({ length: 14 }, (_, index) => `query-${index}`);
    localStorage.setItem(recentSearchesKey('es'), JSON.stringify([
      'hola', 3, '', '  ', ...searches,
    ]));
    localStorage.setItem(recentSearchesKey('ja'), JSON.stringify(['こんにちは']));

    const es = readRecentSearches('es');
    expect(es).toHaveLength(10);
    expect(es[0]).toBe('hola');
    expect(es).toContain('query-0');
    expect(es).not.toContain('query-10');
    expect(readRecentSearches('ja')).toEqual(['こんにちは']);
  });

  it('returns empty data rather than throwing on corrupt storage or unavailable storage', () => {
    localStorage.setItem(visitedSitesKey('es'), '{not json');
    localStorage.setItem(recentSearchesKey('es'), '{"not":"an array"}');
    expect(readWebReaderWidgetData('es')).toEqual({ sites: [], recentSearches: [] });
  });

  it('derives the site favicon from its hostname and tolerates bad URLs', () => {
    expect(faviconUrlFor('https://example.org/a/b?c=1')).toBe('https://example.org/favicon.ico');
    expect(faviconUrlFor('not-a-url')).toBe('');
  });
});
