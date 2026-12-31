import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import DocsPage from './page';

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next-intl/server', () => ({ getMessages: async () => ({}) }));
vi.mock('next-intl', () => ({ NextIntlClientProvider: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/components/docs/ask-ai-dialog', () => ({ AskAiButton: () => <button>action.ask_ai</button> }));

afterEach(() => vi.restoreAllMocks());

it('renders the localized heading and every English article in the actual directory', async () => {
  const web = resolve(__dirname, '../../../..');
  vi.spyOn(process, 'cwd').mockReturnValue(web);
  const entries = JSON.parse(readFileSync(resolve(web, '../../packages/docs/i18n/en.json'), 'utf8')) as { slug: string; title: string }[];
  const html = renderToStaticMarkup(await DocsPage({ searchParams: Promise.resolve({ l1: 'en' }) }));
  expect(html).toContain('lang="en" dir="ltr"');
  expect(html).toContain('title.documentation');
  expect(html).toContain('docs.guides_reference');
  expect(html).toContain('action.ask_ai');
  expect(html).toContain('docs.search_placeholder');
  expect(html).toContain('>Study<');
  expect(html).not.toContain('>Vocab<');
  expect(html.match(/href="\/docs\//g)).toHaveLength(entries.length);
  const position = (slug: string) => html.indexOf(`href="/docs/${slug}?l1=en"`);
  expect(position('general/dashboard')).toBeLessThan(position('media/explore'));
  expect(position('media/explore')).toBeLessThan(position('media/live-tv'));
  expect(position('vocab/dictionary')).toBeLessThan(position('vocab/grammar'));
  expect(position('vocab/grammar')).toBeLessThan(position('vocab/word-list'));
  expect(position('vocab/tasks')).toBeLessThan(position('vocab/ai-chat'));
  for (const entry of entries) {
    expect(html, entry.slug).toContain(`href="/docs/${entry.slug}?l1=en"`);
  }
});
