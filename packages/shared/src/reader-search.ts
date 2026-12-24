/** SPEC-145. Keep direct addresses out of the paid search endpoint. */
export function readerInput(value: string) {
  const input = value.trim();
  if (!input) return { kind: 'empty' } as const;
  const bare = /^(?:[\p{L}\p{N}-]+\.)+[\p{L}\p{N}-]{2,}(?::\d+)?(?:[/?#]\S*)?$/u.test(input);
  if (!bare && !/^https?:\/\//i.test(input)) {
    if (/^[a-z][\w+.-]*:/i.test(input) && !/^(?:site|before|after|intitle|filetype):/i.test(input)) {
      return { kind: 'invalid' } as const;
    }
    return { kind: 'query', query: input } as const;
  }
  try {
    const url = new URL(bare ? 'https://' + input : input);
    if (!url.username && !url.password && url.hostname) return { kind: 'url', url: url.href } as const;
  } catch { /* malformed address */ }
  return { kind: 'invalid' } as const;
}

export const READER_SEARCH_MAX_RESULTS = 50;
export const READER_SEARCH_BATCH_SIZE = 10;

export interface ReaderResult {
  url: string;
  title: string;
  site: string;
  snippet: string;
  icon?: string | null;
  thumbnail?: string | null;
}

type SearchFetch = (url: string, init: {
  method: string;
  headers: Record<string, string>;
  body: string;
}) => Promise<{ status: number; ok: boolean; json(): Promise<unknown> }>;

export async function searchReader(
  send: SearchFetch, api: string, query: string, l2: string, limit?: number,
): Promise<{ results: ReaderResult[] } | { error: string }> {
  try {
    const response = await send(api.replace(/\/$/, '') + '/reader/search', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, l2, ...(limit === undefined ? {} : { limit }) }),
    });
    if (response.status === 401) return { error: 'msg.log_in_to_continue' };
    if (response.ok) {
      const data = await response.json() as { results?: ReaderResult[] };
      if (Array.isArray(data.results)) {
        return { results: data.results.filter(row => row && typeof row.url === 'string'
          && /^https?:\/\//i.test(row.url) && readerInput(row.url).kind === 'url') };
      }
    }
  } catch { /* Network unavailable. Preserve the query for retry. */ }
  return { error: 'error.something_went_wrong' };
}

/** SPEC-145. The unscoped v1 list has no reliable learning language. */
export const VISITED_SITES_KEY_PREFIX = 'lp:web-reader:visited-sites:v2:';

export function visitedSitesKey(l2: string): string {
  return `${VISITED_SITES_KEY_PREFIX}${l2.toLowerCase()}`;
}

/** Learning-language code from a language-scoped visited-sites storage key. */
export function visitedSitesLanguageFromKey(key: string): string | null {
  if (!key.startsWith(VISITED_SITES_KEY_PREFIX)) return null;
  const language = key.slice(VISITED_SITES_KEY_PREFIX.length);
  return language && !language.includes(':') ? language : null;
}

/** Parse only the two trusted link slots in localized unavailable-card copy. */
export function readerResultHelpParts(message: string): Array<{
  kind: 'text' | 'browser' | 'ext';
  text: string;
}> {
  return message.split(/(<(?:browser|ext)>[^<]*<\/(?:browser|ext)>)/u).filter(Boolean).map(part => {
    const link = /^<(browser|ext)>([^<]*)<\/\1>$/u.exec(part);
    if (link && (link[1] === 'browser' || link[1] === 'ext') && link[2]) {
      return { kind: link[1], text: link[2] };
    }
    return { kind: 'text', text: part };
  });
}
