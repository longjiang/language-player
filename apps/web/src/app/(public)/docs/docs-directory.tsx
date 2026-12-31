import { docCategoryTranslationKey, orderDocTree } from '@langplayer/shared';
import Link from 'next/link';
import { readdirSync, readFileSync, statSync } from 'fs';
import { resolve, join } from 'path';
import { FileText } from 'lucide-react';
import { loadTranslationMap, resolveTitlePlaceholders } from '@/lib/docs-titles';
import { getSearchIndex } from '@/lib/docs-search-index';
import { CategoryTitle } from './category-title';
import { DocSearch } from './doc-search';
import { DocEmptyState } from './doc-empty-state';

interface DocMeta {
  slug: string;
  title: string;
  children?: DocMeta[];
}

function categoryLabel(slug: string): string {
  const labels: Record<string, string> = {
    media: 'Media',
    reading: 'Reading',
    vocab: 'Study',
    account: 'Account',
    general: 'General',
  };
  return labels[slug] ?? slug.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function readDocsTree(
  dir: string,
  basePath: string = '',
  titleMap?: Map<string, string>,
  trans?: Map<string, string>,
): DocMeta[] {
  const entries = readdirSync(dir);
  const items: DocMeta[] = [];
  const dirs: DocMeta[] = [];

  const resolveTitle = (title: string) => (trans ? resolveTitlePlaceholders(title, trans) : title);

  for (const entry of entries) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      const children = readDocsTree(fullPath, entry, titleMap, trans);
      if (children.length > 0) {
        const localized = trans?.get(docCategoryTranslationKey(entry));
        dirs.push({ slug: entry, title: resolveTitle(localized ?? categoryLabel(entry)), children });
      }
    } else if (entry.endsWith('.md')) {
      const slug = basePath ? `${basePath}/${entry.replace(/\.md$/, '')}` : entry.replace(/\.md$/, '');
      const resolvedTitle = titleMap?.get(slug);
      if (resolvedTitle) {
        items.push({ slug, title: resolveTitle(resolvedTitle) });
      } else {
        const content = readFileSync(fullPath, 'utf-8');
        const match = content.match(/^# (.+)$/m);
        const title: string = match?.[1] ?? entry.replace(/\.md$/, '').replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
        items.push({ slug, title: resolveTitle(title) });
      }
    }
  }

  items.sort((a, b) => a.title.localeCompare(b.title));
  dirs.sort((a, b) => a.title.localeCompare(b.title));
  return [...items, ...dirs];
}

function getDocs(l1: string): DocMeta[] {
  const titleMap = loadTitleMap(l1);
  const trans = loadTranslationMap(l1);
  const possibleDirs = [
    resolve(process.cwd(), '../../packages/docs/content'),
    resolve(process.cwd(), '../../packages/docs/content'),
  ];
  for (const docsDir of possibleDirs) {
    try { return orderDocTree(readDocsTree(docsDir, '', titleMap, trans)); } catch { /* try next */ }
  }
  return [];
}

/** Load slug→resolved-title map from the locale JSON if available. */
function loadTitleMap(l1: string): Map<string, string> | undefined {
  const dataDirs = [
    resolve(process.cwd(), '../../packages/docs/i18n'),
  ];
  for (const dataDir of dataDirs) {
    try {
      const entries = JSON.parse(readFileSync(resolve(dataDir, `${l1}.json`), 'utf-8'));
      const map = new Map<string, string>();
      for (const e of entries) {
        map.set(e.slug, e.title);
      }
      return map;
    } catch { /* try next */ }
  }
  return undefined;
}

function DocList({ docs, l1, categoryTitles }: {
  docs: DocMeta[];
  l1: string;
  categoryTitles?: Record<string, string>;
}) {
  return (
    <ul className="space-y-1">
      {docs.map(doc => {
        if (doc.children && doc.children.length > 0) {
          return (
            <li key={doc.slug}>
              <div className="flex items-center gap-3 rounded-lg px-4 py-2 text-sm font-semibold text-foreground">
                <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                <CategoryTitle slug={doc.slug} override={categoryTitles?.[doc.slug]} />
              </div>
              <div className="ms-7 border-s border-border/50 ps-4">
                <DocList docs={doc.children} l1={l1} categoryTitles={categoryTitles} />
              </div>
            </li>
          );
        }
        return (
          <li key={doc.slug}>
            <Link
              href={`/docs/${doc.slug}?l1=${encodeURIComponent(l1)}`}
              className="flex items-center gap-3 rounded-lg px-4 py-2 text-sm transition-colors hover:bg-muted"
            >
              <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span>{doc.title}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}


/** Shared documentation index and full-text search for Docs and Support. */
export function DocsDirectory({ l1 }: { l1: string }) {
  const docs = getDocs(l1);
  const searchIndex = getSearchIndex(l1);
  const trans = loadTranslationMap(l1);
  const categoryTitles: Record<string, string> = {};
  for (const slug of ['media', 'reading', 'vocab', 'account', 'general']) {
    categoryTitles[slug] = trans.get(docCategoryTranslationKey(slug)) ?? categoryLabel(slug);
  }
  return docs.length === 0 ? <DocEmptyState /> : (
    <DocSearch docs={searchIndex} l1={l1}>
      <DocList docs={docs} l1={l1} categoryTitles={categoryTitles} />
    </DocSearch>
  );
}
