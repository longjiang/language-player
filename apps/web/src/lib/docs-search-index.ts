import { guidesWithFallback } from '@langplayer/shared';
import { readdirSync, readFileSync, statSync } from 'fs';
import { resolve, join } from 'path';
import { loadTranslationMap, resolveTitlePlaceholders } from '@/lib/docs-titles';

interface DocEntry {
  slug: string;
  title: string;
  content: string;
}

/** Build a flat search index with full doc content for fuzzy search. */
export function getSearchIndex(l1: string): DocEntry[] {
  const trans = loadTranslationMap(l1);
  const resolveTitle = (title: string) => resolveTitlePlaceholders(title, trans);
  // Prefer translated locale JSON if available
  const english = loadLocaleEntries('en');
  const translated = l1 === 'en' ? null : loadLocaleEntries(l1);
  const localeEntries = translated
    ? guidesWithFallback(translated, english ?? [], entry => entry.slug)
    : english;
  if (localeEntries) {
    return localeEntries.map((e) => ({ ...e, title: resolveTitle(e.title) }));
  }
  // Fall back to raw .md files (English)
  const possibleDirs = [
    resolve(process.cwd(), '../../packages/docs/content'),
    resolve(process.cwd(), '../../packages/docs/content'),
  ];
  for (const docsDir of possibleDirs) {
    const entries: DocEntry[] = [];
    try { walkDocs(docsDir, '', entries, resolveTitle); } catch { continue; }
    return entries;
  }
  return [];
}

/** Load translated entries from docs-i18n/{l1}.json if available. */
function loadLocaleEntries(l1: string): DocEntry[] | null {
  const dataDirs = [
    resolve(process.cwd(), '../../packages/docs/i18n'),
    resolve(process.cwd(), '../../packages/docs/i18n'),
  ];
  for (const dataDir of dataDirs) {
    try {
      const entries = JSON.parse(readFileSync(resolve(dataDir, `${l1}.json`), 'utf-8'));
      return entries.map((e: { slug: string; title: string; content: string }) => ({
        slug: e.slug,
        title: e.title,
        content: e.content,
      }));
    } catch { /* try next */ }
  }
  return null;
}

function walkDocs(
  dir: string,
  basePath: string,
  out: DocEntry[],
  resolveTitle: (title: string) => string = (t) => t,
) {
  const items = readdirSync(dir);
  for (const item of items) {
    const fullPath = join(dir, item);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      walkDocs(fullPath, basePath ? `${basePath}/${item}` : item, out, resolveTitle);
    } else if (item.endsWith('.md')) {
      const content = readFileSync(fullPath, 'utf-8');
      const match = content.match(/^# (.+)$/m);
      const slug = basePath ? `${basePath}/${item.replace(/\.md$/, '')}` : item.replace(/\.md$/, '');
      const title: string = match?.[1] ?? item.replace(/\.md$/, '').replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      out.push({ slug, title: resolveTitle(title), content });
    }
  }
}

