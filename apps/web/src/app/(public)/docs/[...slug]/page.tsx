import { getSearchIndex } from '@/lib/docs-search-index';
import { docCategoryTranslationKey, orderDocTree } from '@langplayer/shared';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import { readFileSync, readdirSync, statSync } from 'fs';
import { resolve, join } from 'path';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSlug from 'rehype-slug';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { resolveDocsL1 } from '@/lib/docs-locale';
import { loadTranslationMap, resolveTitlePlaceholders } from '@/lib/docs-titles';
import { DocLabel } from '@/components/docs/doc-label';
import { DocSidebar } from '../doc-sidebar';
import { CookiePreferencesButton } from '@/components/consent/cookie-consent';

interface Props {
  params: Promise<{ slug: string[] }>;
  searchParams: Promise<{ l1?: string }>;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const [params, searchParams] = await Promise.all([props.params, props.searchParams]);
  const headerList = await headers();
  const l1 = resolveDocsL1(searchParams.l1, headerList.get('accept-language'));
  const doc = getSearchIndex(l1).find(entry => entry.slug === params.slug.join('/'));
  if (!doc) return { title: 'Not Found' };
  const match = doc.content.match(/^# (.+)$/m);
  const title = match?.[1] ?? 'Documentation';
  return { title };
}

interface DocMeta {
  slug: string;
  title: string;
  children?: DocMeta[];
}

/** Recursively read docs from a directory. Returns a sorted tree. */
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
        // Category label respects the ?l1= query: the l1's `title.{slug}`
        // translation when it exists, else the English fallback.
        const localized = trans?.get(docCategoryTranslationKey(entry));
        dirs.push({ slug: entry, title: resolveTitle(localized ?? categoryLabel(entry)), children });
      }
    } else if (entry.endsWith('.md')) {
      const slug = basePath ? `${basePath}/${entry.replace(/\.md$/, '')}` : entry.replace(/\.md$/, '');
      // Use resolved title from locale JSON if available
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

function getAllDocs(l1: string, index: ReturnType<typeof getSearchIndex>): DocMeta[] {
  const titleMap = new Map(index.map(entry => [entry.slug, entry.title]));
  const trans = loadTranslationMap(l1);
  const possibleDirs = [
    resolve(process.cwd(), '../../packages/docs/content'),
    resolve(process.cwd(), '../../packages/docs/content'),
  ];
  for (const docsDir of possibleDirs) {
    try {
      return orderDocTree(readDocsTree(docsDir, '', titleMap, trans));
    } catch { /* try next */ }
  }
  return [];
}

/** Category labels resolved for the ?l1= query (slug → translated title),
 *  so the sidebar TOC respects l1 instead of the app's own locale. */
function getCategoryTitles(l1: string): Record<string, string> {
  const trans = loadTranslationMap(l1);
  const labels: Record<string, string> = {};
  for (const slug of ['media', 'reading', 'vocab', 'account', 'general']) {
    labels[slug] = trans.get(docCategoryTranslationKey(slug)) ?? categoryLabel(slug);
  }
  return labels;
}

/** Slugify a heading for use as an anchor ID (matches rehype-slug behaviour). */
function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

interface TocItem {
  level: number;
  text: string;
  id: string;
}

/** Extract H2/H3 headings from markdown for the sidebar TOC. */
function extractToc(markdown: string): TocItem[] {
  const headings: TocItem[] = [];
  const lines = markdown.split('\n');
  for (const line of lines) {
    const match = line.match(/^(##|###)\s+(.+)$/);
    if (match) {
      const level = match[1]!.length;
      const text = match[2]!.trim();
      headings.push({ level, text, id: slugify(text) });
    }
  }
  return headings;
}

export default async function DocPage(props0: Props) {
  const [params, searchParams] = await Promise.all([props0.params, props0.searchParams]);
  const headerList = await headers();
  const { slug } = params;
  const l1 = resolveDocsL1(searchParams.l1, headerList.get('accept-language'));
  // Resolved after `l1`: passing it explicitly is the only way next-intl's
  // request config sees the docs locale (SPEC-108 Phase 2 follow-up).
  const t = await getTranslations({ locale: l1 });
  const searchIndex = getSearchIndex(l1);
  const doc = searchIndex.find(entry => entry.slug === slug.join('/'));
  const docs = getAllDocs(l1, searchIndex);
  const categoryTitles = getCategoryTitles(l1);
  const currentSlug = slug.join('/');

  if (!doc) {
    notFound();
  }

  const toc = extractToc(doc.content);

  return (
    <div className="flex justify-center gap-8 px-4 py-12">
      {/* Main content */}
      <article className="prose prose-slate dark:prose-invert max-w-3xl min-w-0 flex-1
        prose-headings:scroll-mt-20
        prose-a:text-primary prose-a:no-underline hover:prose-a:underline
        prose-code:rounded prose-code:bg-muted prose-code:px-1.5 prose-code:py-0.5 prose-code:text-sm
        prose-pre:bg-muted
        prose-table:block prose-table:overflow-x-auto
        ">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={[rehypeSlug]}
          components={{
            strong: ({ children }) => <strong><DocLabel>{children}</DocLabel></strong>,
            a: ({ href, children, ...props }) => {
              // Rewrite /docs/... links to carry the ?l1= query
              let resolved = href;
              if (
                resolved === '/docs' ||
                resolved?.startsWith('/docs/') ||
                resolved?.startsWith('/docs#')
              ) {
                const hashIndex = resolved.indexOf('#');
                const path = hashIndex === -1 ? resolved : resolved.slice(0, hashIndex);
                const hash = hashIndex === -1 ? '' : resolved.slice(hashIndex);
                const separator = path.includes('?') ? '&' : '?';
                resolved = `${path}${separator}l1=${encodeURIComponent(l1)}${hash}`;
              }
              // External & mailto use native <a>, internal use <Link>
              const external = resolved?.startsWith('http') || resolved?.startsWith('mailto:');
              if (external) {
                return <a href={resolved} target="_blank" rel="noopener noreferrer" {...props}>{children}</a>;
              }
              return <Link href={resolved ?? '#'} {...props}><DocLabel>{children}</DocLabel></Link>;
            },
          }}
        >
          {doc.content}
        </ReactMarkdown>

        {currentSlug === 'privacy-policy' && <CookiePreferencesButton label={t('action.manage_preferences')} />}
        <hr className="my-8" />
        <Link
          href={`/docs?l1=${encodeURIComponent(l1)}`}
          className="text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          ← {t('action.back_to_documentation')}
        </Link>
      </article>

      {/* Sidebar TOC */}
      <DocSidebar
        toc={toc}
        docs={docs}
        l1={l1}
        currentSlug={currentSlug}
        searchIndex={searchIndex}
        categoryTitles={categoryTitles}
      />
    </div>
  );
}
