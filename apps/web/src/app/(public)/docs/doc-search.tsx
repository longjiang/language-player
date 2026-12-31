'use client';

import { useState, useMemo, type ReactNode } from 'react';
import Fuse from 'fuse.js';
import Link from 'next/link';
import { SearchField } from '@/components/ui/search-field';
import { docSearchEntry } from '@langplayer/shared';
import { stripMarkdown } from '@langplayer/utils';
import { useT } from '@/hooks/use-t';

interface DocEntry {
  slug: string;
  title: string;
  content: string;
}

interface Props {
  docs: DocEntry[];
  l1: string;
  /** The regular doc tree to show when not searching. */
  children: ReactNode;
}

/** Return a snippet of text around the first match, ~80 chars. */
function snippet(content: string, query: string): string {
  const lower = content.toLowerCase();
  const idx = lower.indexOf(query.toLowerCase());
  if (idx === -1) return content.slice(0, 80) + '…';
  const start = Math.max(0, idx - 30);
  const end = Math.min(content.length, idx + query.length + 50);
  const snip = content.slice(start, end);
  return (start > 0 ? '…' : '') + snip + (end < content.length ? '…' : '');
}

export function DocSearch({ docs, l1, children }: Props) {
  const t = useT();
  const [query, setQuery] = useState('');

  const fuse = useMemo(
    () =>
      new Fuse(docs.map(docSearchEntry), {
        keys: ['title', 'content'],
        threshold: 0.4,
        ignoreLocation: true,
        includeScore: true,
      }),
    [docs],
  );

  const results = query.trim()
    ? fuse.search(query).slice(0, 8)
    : [];

  return (
    <div>
      {/* Search input */}
      <SearchField
        value={query}
        onChange={e => setQuery(e.target.value)}
        onClear={() => setQuery('')}
        clearLabel={t('action.clear')}
        placeholder={t('docs.search_placeholder')}
        aria-label={t('docs.search_placeholder')}
        wrapperClassName="mb-6"
      />

      {/* Search results */}
      {results.length > 0 && (
        <ul className="space-y-3">
          {results.map(({ item }) => (
            <li key={item.slug}>
              <Link
                href={`/docs/${item.slug}?l1=${encodeURIComponent(l1)}`}
                className="block rounded-lg border border-border p-3 transition-colors hover:bg-muted"
              >
                <p className="text-sm font-medium">{item.title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">
                  {stripMarkdown(snippet(item.content, query))}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {/* No results */}
      {query.trim() && results.length === 0 && (
        <p className="text-center text-sm text-muted-foreground py-8">
          {t('docs.no_results')} &quot;{query}&quot;
        </p>
      )}

      {/* Regular doc tree — only when not searching */}
      {!query.trim() && children}
    </div>
  );
}
