// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { UserMenu } from './user-menu';

const mocks = vi.hoisted(() => ({ session: null as { user: { name: string; email: string } } | null }));
vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: mocks.session, status: mocks.session ? 'authenticated' : 'unauthenticated' }),
  signOut: vi.fn(),
}));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/components/about/about-dialog', () => ({ AboutDialog: () => null }));
vi.mock('@/components/settings/settings-dialog', () => ({ SettingsDialog: () => null }));
vi.mock('@/lib/user-data-wipe', () => ({ clearUserData: vi.fn() }));
vi.mock('@/components/ui/popover', () => ({
  Popover: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PopoverTrigger: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
  PopoverContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
afterEach(() => { cleanup(); mocks.session = null; });

it.each([false, true])('has a public localized Support item in place of Docs (signed in: %s)', signedIn => {
  if (signedIn) mocks.session = { user: { name: 'Example', email: 'example@example.com' } };
  render(<UserMenu l1Code="fr" l2Code="es" />);
  expect(screen.queryByRole('link', { name: 'title.docs' })).toBeNull();
  const support = screen.getByRole('link', { name: 'title.support' });
  expect(support.getAttribute('href')).toBe('/support?l1=fr');
  expect(screen.getByRole('button', { name: 'title.about' })).toBeTruthy();
});
