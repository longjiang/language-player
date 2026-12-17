/**
 * Web-reader visited-sites history (SPEC-049 §10.3) — AsyncStorage-backed list
 * of the URLs the user has opened in the web reader, with the page title and
 * last-visit timestamp (mirrors the web app's localStorage history).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

import { visitedSitesKey, visitedSitesLanguageFromKey } from '@langplayer/shared';

export interface VisitedSite {
  url: string;
  title: string;
  visitedAt: number;
}

export async function loadVisitedSites(l2: string): Promise<VisitedSite[]> {
  try {
    const raw = await AsyncStorage.getItem(visitedSitesKey(l2));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s): s is VisitedSite => !!s && typeof (s as VisitedSite).url === 'string')
      .map((s) => ({
        url: s.url,
        title: typeof s.title === 'string' ? s.title : s.url,
        visitedAt: typeof s.visitedAt === 'number' ? s.visitedAt : 0,
      }))
      .sort((a, b) => b.visitedAt - a.visitedAt);
  } catch {
    return [];
  }
}

async function saveVisitedSites(l2: string, sites: VisitedSite[]): Promise<void> {
  try {
    await AsyncStorage.setItem(visitedSitesKey(l2), JSON.stringify(sites));
  } catch {
    // non-critical
  }
}

/** Record a visit (deduped by URL, most recent first). */
export async function recordVisit(l2: string, url: string, title: string): Promise<VisitedSite[]> {
  const sites = await loadVisitedSites(l2);
  const next = [
    { url, title: title || url, visitedAt: Date.now() },
    ...sites.filter((s) => s.url !== url),
  ].slice(0, 50);
  await saveVisitedSites(l2, next);
  return next;
}

export async function removeVisitedSite(l2: string, url: string): Promise<VisitedSite[]> {
  const sites = await loadVisitedSites(l2);
  const next = sites.filter((s) => s.url !== url);
  await saveVisitedSites(l2, next);
  return next;
}

/** Rename a visited site (mirrors the web app's commitRename). */
export async function renameVisitedSite(l2: string, url: string, title: string): Promise<VisitedSite[]> {
  const sites = await loadVisitedSites(l2);
  const next = sites.map((s) =>
    s.url === url ? { ...s, title: title.trim() || s.url } : s,
  );
  await saveVisitedSites(l2, next);
  return next;
}

/** Language codes that currently have at least one visited site stored. */
export async function languagesWithVisitedSites(): Promise<string[]> {
  const keys = await AsyncStorage.getAllKeys();
  const languages = new Set<string>();
  for (const key of keys) {
    const language = visitedSitesLanguageFromKey(key);
    if (language && (await loadVisitedSites(language)).length > 0) languages.add(language);
  }
  return Array.from(languages).sort();
}

/** Remove the language-scoped visited-sites list for one learning language. */
export async function clearVisitedSites(l2: string): Promise<void> {
  await AsyncStorage.removeItem(visitedSitesKey(l2));
}

/** Remove every language-scoped visited-sites list; legacy v1 keys stay untouched. */
export async function clearAllVisitedSites(): Promise<void> {
  const keys = await AsyncStorage.getAllKeys();
  for (const key of keys) {
    if (visitedSitesLanguageFromKey(key)) await AsyncStorage.removeItem(key);
  }
}

const RECENT_SEARCHES_PREFIX = 'lp:web-reader:recent-searches:v1:';
const MAX_RECENT_SEARCHES = 10;

function recentSearchesKey(l2: string): string {
  return `${RECENT_SEARCHES_PREFIX}${l2.toLowerCase()}`;
}

export async function loadRecentReaderSearches(l2: string): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(recentSearchesKey(l2));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

export async function rememberReaderSearch(l2: string, query: string): Promise<string[]> {
  const clean = query.trim();
  if (!clean) return loadRecentReaderSearches(l2);
  const next = [clean, ...(await loadRecentReaderSearches(l2)).filter(value => value !== clean)]
    .slice(0, MAX_RECENT_SEARCHES);
  try {
    await AsyncStorage.setItem(recentSearchesKey(l2), JSON.stringify(next));
  } catch { /* storage unavailable */ }
  return next;
}

export async function clearRecentReaderSearches(l2: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(recentSearchesKey(l2));
  } catch { /* storage unavailable */ }
}
