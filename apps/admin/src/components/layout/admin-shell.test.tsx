import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminShell } from './admin-shell';
vi.mock('next/navigation', () => ({ usePathname: () => '/analytics', useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ onClick, ...props }: React.ComponentProps<'a'>) => <a {...props} onClick={e => { e.preventDefault(); onClick?.(e); }} /> }));
vi.mock('next-auth/react', () => ({ signOut: vi.fn() }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
afterEach(cleanup);

it('opens the left hamburger drawer with all groups and closes after following a link', async () => {
  render(<AdminShell><p>Chart</p></AdminShell>);
  const trigger = screen.getByRole('button', { name: 'a11y.menu' });
  expect(trigger.className).toContain('lg:landscape:hidden');
  expect(trigger.className).toContain('min-[1100px]:hidden');
  expect(screen.getByRole('complementary').className).toContain('min-[1100px]:block');
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(trigger);
  const dialog = await screen.findByRole('dialog');
  expect(dialog.className).toContain('left-0');
  expect(within(dialog).getByRole('link', { name: 'title.analytics' }).getAttribute('aria-current')).toBe('page');
  expect(within(dialog).getByRole('link', { name: 'title.support_feedback' }).getAttribute('href')).toBe('/support-feedback');
  expect(within(dialog).getAllByRole('link')).toHaveLength(14);
  fireEvent.click(within(dialog).getByRole('link', { name: 'title.transactions' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
it('closes via Escape and restores the menu trigger', async () => {
  render(<AdminShell><p>Chart</p></AdminShell>);
  const trigger = screen.getByRole('button', { name: 'a11y.menu' });
  fireEvent.click(trigger);
  const dialog = await screen.findByRole('dialog');
  fireEvent.keyDown(dialog, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
