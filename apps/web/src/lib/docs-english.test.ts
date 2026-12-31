import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { stripDocIcons, DOCS, DOCS_BY_LOCALE } from '@langplayer/shared';
import { getSearchIndex } from './docs-search-index';
import { loadTranslationMap } from './docs-titles';

afterEach(() => { vi.restoreAllMocks(); });

it('keeps English help, web search and both mobile article lists in sync', () => {
  const web = resolve(__dirname, '../..');
  vi.spyOn(process, 'cwd').mockReturnValue(web);
  const root = resolve(web, '../../packages/docs/content');
  const messages = loadTranslationMap('en');
  const index = getSearchIndex('en');
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.md'));
  const slugs = files.map(file => file.replaceAll('\\', '/').slice(0, -3));
  expect(index.map(d => d.slug).sort()).toEqual([...slugs].sort());
  for (const docs of [DOCS, DOCS_BY_LOCALE.en!]) {
    expect(docs.map(d => d.path).sort()).toEqual([...slugs].sort());
  }

  for (const slug of slugs) {
    // Policy copy has its own publication and translation review.
    if (slug === 'privacy-policy') continue;
    const source = readFileSync(resolve(root, slug + '.md'), 'utf8');
    const content = source.replace(/\{\$([\w.]+)\}/g, (_, key: string) => {
      const label = messages.get(key);
      expect(label, `${slug} references ${key}`).toBeTruthy();
      return label!;
    });
    expect(stripDocIcons(content), slug).not.toMatch(/\{[^}]*\}|\[\?/);
    expect(content, slug).toMatch(/\n## Tips\n/);
    expect(source, slug).not.toContain('{$label.scale}');
    expect(source.replace(/“\{\$lang\.[\w-]+\}”/g, ''), slug).not.toContain('{$lang.');
    const title = content.match(/^# (.+)\n/)?.[1];
    expect(title, slug).toBeTruthy();
    expect(index.find(d => d.slug === slug), slug).toMatchObject({ title, content });
    for (const docs of [DOCS, DOCS_BY_LOCALE.en!]) {
      expect(docs.find(d => d.path === slug), slug).toMatchObject({ title, content });
    }
    for (const [, target] of content.matchAll(/\]\(\/docs\/([^?#)]+)/g)) {
      expect(slugs, slug).toContain(target);
    }
  }
});
