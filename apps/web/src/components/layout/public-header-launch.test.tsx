// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PublicHeader } from './public-header';
import { SUPPORTED_L1S } from '@langplayer/shared';

const mocks = vi.hoisted(() => ({ pathname: '/', locale: 'en', switchLocale: vi.fn(), setTheme: vi.fn() }));
vi.mock('@/lib/launch-homepage-enabled', async (original) => ({ ...await original<typeof import('@/lib/launch-homepage-enabled')>(), launchHomepageEnabled: true }));
vi.mock('next/navigation', () => ({ usePathname: () => mocks.pathname }));
vi.mock('next-intl', () => ({ useLocale: () => mocks.locale }));
vi.mock('next-themes', () => ({ useTheme: () => ({ setTheme: mocks.setTheme }) }));
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: null, status: 'unauthenticated' }) }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/providers/locale-provider', () => ({ useLocaleSwitcher: () => ({ switchLocale: mocks.switchLocale }) }));
vi.mock('@/components/ui/logo', () => ({ Logo: () => <span>Logo</span> }));
vi.mock('./user-menu', () => ({ UserMenu: () => <span>Menu</span> }));

afterEach(() => { cleanup(); mocks.pathname = '/'; mocks.locale = 'en'; mocks.switchLocale.mockClear(); });

it('one public header offers all 18 native locale choices only at landing', () => {
  const { rerender } = render(<PublicHeader />);
  const localeSelect = screen.getByLabelText('landing.interface_language') as HTMLSelectElement;
  expect([...localeSelect.options].map((option) => option.value)).toEqual([...SUPPORTED_L1S]);
  expect(screen.getByRole('link', { name: 'action.log_in' }).getAttribute('href')).toBe('/login');
  fireEvent.change(localeSelect, { target: { value: 'ja' } });
  expect(mocks.switchLocale).toHaveBeenCalledWith('ja');
  mocks.pathname = '/login';
  rerender(<PublicHeader />);
  expect(screen.queryByLabelText('landing.interface_language')).toBeNull();
  expect(screen.getByRole('link', { name: 'action.log_in' })).toBeTruthy();
});

it('sets direction on initial Arabic landing with cookie-resolved UI locale', () => {
  mocks.locale = 'ar';
  render(<PublicHeader />);
  expect(document.documentElement.getAttribute('dir')).toBe('rtl');
  expect(document.documentElement.getAttribute('lang')).toBe('ar');
});
