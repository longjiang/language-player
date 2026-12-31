import { renderToStaticMarkup } from 'react-dom/server';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { DOCS, docSearchEntry } from '@langplayer/shared';
import { DocLabel } from '@/components/docs/doc-label';
import DocPage from './page';

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/components/docs/ask-ai-dialog', () => ({ AskAiButton: () => null }));
vi.mock('@/components/consent/cookie-consent', () => ({ CookiePreferencesButton: () => null }));
afterEach(() => vi.restoreAllMocks());

it('renders every guide with local artwork, clean search text and language-preserving links', async () => {
  vi.spyOn(process, 'cwd').mockReturnValue(resolve(__dirname, '../../../../..'));
  for (const entry of DOCS) {
    if (entry.path === 'privacy-policy') continue;
    const page = await DocPage({
      params: Promise.resolve({ slug: entry.path.split('/') }),
      searchParams: Promise.resolve({ l1: 'en' }),
    });
    const html = renderToStaticMarkup(page).split('</article>')[0]!;
    expect(html, entry.path).not.toMatch(/\{@|\{\$|\[\?/);
    expect(docSearchEntry(entry).content).not.toContain('{@');
    const icons = [...entry.content.matchAll(/\{@([\w-]+)\}/g)].filter(m => m[1] !== 'profile');
    expect(html.match(/<svg /g)?.length ?? 0, entry.path).toBe(icons.length);
    for (const [, slug] of entry.content.matchAll(/\]\(\/docs\/([^?#)]+)/g)) {
      expect(html, entry.path).toContain(`href="/docs/${slug}?l1=en"`);
    }
    if (entry.path === 'vocab/learning-path') {
      expect(html).toContain('lucide-route');
      expect(html).toContain('HSK 2025');
      expect(html).toContain('HSK 2010');
      expect(html).not.toMatch(/Syllabus|an hour total/);
    }
  }
}, 30000);

it('keeps the label and ignores unrecognized icon names', () => {
  expect(renderToStaticMarkup(<DocLabel>{'{@constructor}Example'}</DocLabel>)).toBe('Example');
});

it('opens resolved English for an untranslated article without losing the requested language', async () => {
  vi.spyOn(process, 'cwd').mockReturnValue(resolve(__dirname, '../../../../..'));
  const page = await DocPage({
    params: Promise.resolve({ slug: ['vocab', 'learning-path'] }),
    searchParams: Promise.resolve({ l1: 'zh-Hans' }),
  });
  const html = renderToStaticMarkup(page).split('</article>')[0]!;
  expect(html).not.toMatch(/\{@|\{\$/);
  expect(html).toContain('href="/docs/vocab/level-test?l1=zh-Hans"');
});
