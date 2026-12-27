import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { HIGHLIGHT_CLASS } from '../lib/highlight';
it('keeps lexical highlights foreground-only across native paragraph, ruby, plain, and translation render paths', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
  expect(HIGHLIGHT_CLASS).toBe('text-highlight-foreground');
  const tokenized = read('../components/TokenizedText.tsx');
  const spans = read('../components/tokenized-text-spans.tsx');
  expect(tokenized).not.toMatch(/background:\s*rubyColors\.highlight\b|bg-highlight/);
  expect(spans).not.toMatch(/HIGHLIGHT_BG_CLASS|bg-highlight/);
  expect(tokenized).toContain('background: rubyColors.savedWord');
  expect(tokenized).toContain('background: rubyColors.primary, backgroundAlpha: 0.2');
  expect(spans).toContain('bg-saved-word');
  expect(spans).toContain('bg-primary/20');
  expect(read('../lib/inline-markdown.tsx')).toContain('font-semibold ${HIGHLIGHT_CLASS}');
});
