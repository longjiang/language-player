// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderInlineMarkdown } from './text-action-panels';
vi.mock('@/components/markdown-explanation', () => ({ MarkdownExplanation: () => null }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
afterEach(cleanup);
it('paints translation matches with only the semantic foreground; ordinary bold stays ordinary', () => {
  const { container } = render(<div>{renderInlineMarkdown('plain **match**', { markBold: true })} {renderInlineMarkdown('**bold**')}</div>);
  const mark = screen.getByText('match');
  expect(mark.tagName).toBe('MARK');
  expect(mark.className).toBe('font-semibold text-highlight-foreground');
  expect(container.querySelector('strong')?.textContent).toBe('bold');
});
