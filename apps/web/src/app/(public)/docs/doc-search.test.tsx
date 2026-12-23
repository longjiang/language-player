// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DocSearch } from './doc-search';
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
afterEach(cleanup);
it('switches the table of contents to localized matching articles, then restores it', () => {
  render(<DocSearch docs={[
    { slug: 'account/profile', title: 'Profil', content: 'Modifier votre profil et votre compte.' },
    { slug: 'reading/epub', title: 'Lire un livre', content: 'Importer un EPUB.' },
  ]} l1="fr"><div>Table of contents</div></DocSearch>);
  const search = screen.getByRole('textbox', { name: 'docs.search_placeholder' });
  expect(screen.getByText('Table of contents')).toBeTruthy();
  fireEvent.change(search, { target: { value: 'profil' } });
  expect(screen.queryByText('Table of contents')).toBeNull();
  expect(screen.getByRole('link', { name: /Profil/ }).getAttribute('href')).toBe('/docs/account/profile?l1=fr');
  const clear = screen.getByRole('button', { name: 'action.clear' });
  expect(search.parentElement?.contains(clear)).toBe(true);
  fireEvent.click(clear);
  expect(screen.getByText('Table of contents')).toBeTruthy();
});
