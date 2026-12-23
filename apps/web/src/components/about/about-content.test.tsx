// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AboutContent } from './about-content';
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/language-provider', () => ({ useLanguage: () => ({ l1: { code: 'fr' }, l2: { code: 'es' } }) }));
vi.mock('@/components/ui/logo', () => ({ Logo: () => null }));
vi.mock('@/lib/design-workbench-gate', () => ({ isDesignWorkbenchEnabled: () => false }));
afterEach(cleanup);
it('links Contact Us to the public support page without duplicate direct contact rows', () => {
  render(<AboutContent buildInfo={{ version: '3.30.3', buildDate: '2026-12-23T00:00:00Z', environment: 'test' }} />);
  const contact = screen.getByRole('heading', { name: 'action.contact_us' }).parentElement!;
  const links = within(contact).getAllByRole('link');
  expect(links).toHaveLength(1);
  expect(links[0]!.getAttribute('href')).toBe('/support?l1=fr');
  expect(links[0]!.textContent).toBe('title.support');
  expect(links[0]!.getAttribute('target')).toBeNull();
  expect(screen.getByRole('link', { name: 'title.docs' }).getAttribute('href')).toBe('/docs?l1=fr');
});
