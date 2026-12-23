// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DocSidebar } from './doc-sidebar';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/components/docs/ask-ai-dialog', () => ({
  AskAiButton: ({className}: {className: string}) => <button className={className}>action.ask_ai</button>,
}));

afterEach(cleanup);
it('gives the compact drawer an independent in-flow close control next to Ask AI', () => {
  render(<DocSidebar
    toc={[{level: 2, text: 'Opening', id: 'opening'}]}
    docs={[{slug: 'getting-started',title: 'Getting Started'}]}
    l1="en" currentSlug="getting-started"
    searchIndex={[{slug: 'getting-started',title: 'Getting Started',content: 'Learn to read books'}]}
  />);
  const open = screen.getByRole('button',{name:'docs.table_of_contents'});
  expect(open.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(open);
  expect(screen.queryByRole('button',{name:'docs.table_of_contents'})).toBeNull();
  const ask = screen.getByRole('button',{name:'action.ask_ai'});
  const close = screen.getByRole('button',{name:'action.close'});
  expect(ask.parentElement).toBe(close.parentElement);
  expect(close.className).not.toMatch(/absolute|fixed/);
  const search = screen.getByRole('textbox', {name: 'docs.search_placeholder'});
  fireEvent.change(search,{target:{value:'read books'}});
  const clear = screen.getByRole('button',{name:'action.clear'});
  expect(search.parentElement?.contains(clear)).toBe(true);
  expect(screen.getByRole('link',{name:/Getting Started/})).toBeTruthy();
  fireEvent.click(clear);
  expect(screen.getByRole('link',{name:'Opening'})).toBeTruthy();
  fireEvent.click(close);
  expect(screen.getByRole('button',{name:'docs.table_of_contents'})).toBeTruthy();
});
