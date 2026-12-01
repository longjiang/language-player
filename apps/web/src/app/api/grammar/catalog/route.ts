import { NextResponse } from 'next/server';
import { cachedJson } from '@/lib/api-cache';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log, logerr } from '@/lib/logger';
import type { GrammarCatalogItem } from '@langplayer/utils';

/**
 * GET /api/grammar/catalog — the trimmed HSK 2025 item list the reader's
 * corrective-feedback matcher searches (SPEC-122).
 *
 * The grammar browser fetches the whole `/grammar/items` payload (~1.1 MB) in
 * the browser because it renders every row. The reader only needs id, title,
 * point and examples, so the projection happens here once and is cached: the
 * client downloads ~100 KB instead of a megabyte it would immediately discard.
 *
 * Read-only and user-independent, so it is cacheable (SPEC-108); its payload
 * does not depend on any query parameter.
 */

interface RawGrammarItem {
  id?: unknown;
  title?: unknown;
  grammar_point?: unknown;
  examples?: unknown;
}

function asItem(raw: RawGrammarItem): GrammarCatalogItem | null {
  const id = typeof raw.id === 'string' ? raw.id : '';
  const grammarPoint = typeof raw.grammar_point === 'string' ? raw.grammar_point : '';
  const title = typeof raw.title === 'string' ? raw.title : grammarPoint;
  const examples = typeof raw.examples === 'string' ? raw.examples : '';
  if (!id || !grammarPoint) return null;
  return { id, title, grammarPoint, examples };
}

export async function GET(): Promise<NextResponse> {
  try {
    const response = await fetch(`${PYTHON_API_URL}/grammar/items`, {
      next: { revalidate: 3600 },
    });
    if (!response.ok) {
      logerr(`[LP Web] grammar catalog: upstream HTTP ${response.status}`);
      return NextResponse.json({ error: 'Grammar catalog unavailable' }, { status: 502 });
    }

    const payload: unknown = await response.json();
    const rows = Array.isArray(payload) ? (payload as RawGrammarItem[]) : [];
    const items = rows
      .map(asItem)
      .filter((item): item is GrammarCatalogItem => item !== null);

    log(`[LP Web] grammar catalog: ${items.length} of ${rows.length} rows`);
    // No query parameter changes the payload, so nothing is named in `vary`.
    return cachedJson({ items }, { vary: [] });
  } catch (error) {
    logerr(
      `[LP Web] grammar catalog failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`,
    );
    return NextResponse.json({ error: 'Grammar catalog unavailable' }, { status: 500 });
  }
}
