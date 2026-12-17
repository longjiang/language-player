import { visitedSitesKey } from '@langplayer/shared';

/**
 * Device-local Web Reader history/recent-search readers for the dashboard
 * widget (SPEC-145 + SPEC-146). Storage stays per L2 and per device; these
 * helpers never sync and never mutate the existing keys.
 */

export const RECENT_SEARCHES_KEY_PREFIX = 'lp:web-reader:recent-searches:v1:';
export const MAX_RECENT_SEARCHES = 10;

export interface WebReaderVisitedSite {
  url: string;
  title: string;
  visitedAt: number;
}

export interface WebReaderWidgetData {
  sites: WebReaderVisitedSite[];
  recentSearches: string[];
}

export function recentSearchesKey(l2: string): string {
  return `${RECENT_SEARCHES_KEY_PREFIX}${l2.toLowerCase()}`;
}

function storage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readVisitedSites(l2: string): WebReaderVisitedSite[] {
  const store = storage();
  if (!store) return [];
  try {
    const raw = store.getItem(visitedSitesKey(l2));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const sites: WebReaderVisitedSite[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const value = item as Record<string, unknown>;
      if (typeof value.url !== 'string' || !value.url) continue;
      if (seen.has(value.url)) continue;
      seen.add(value.url);
      sites.push({
        url: value.url,
        title: typeof value.title === 'string' && value.title ? value.title : value.url,
        visitedAt: typeof value.visitedAt === 'number' ? value.visitedAt : 0,
      });
    }
    return sites.sort((a, b) => b.visitedAt - a.visitedAt).slice(0, 50);
  } catch {
    return [];
  }
}

export function readRecentSearches(l2: string): string[] {
  const store = storage();
  if (!store) return [];
  try {
    const raw = store.getItem(recentSearchesKey(l2));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

export function readWebReaderWidgetData(l2: string): WebReaderWidgetData {
  return { sites: readVisitedSites(l2), recentSearches: readRecentSearches(l2) };
}

export function faviconUrlFor(url: string): string {
  try {
    const host = new URL(url).hostname;
    return host ? `https://${host}/favicon.ico` : '';
  } catch {
    return '';
  }
}
