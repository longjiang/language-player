// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CookieConsent, CookiePreferencesButton } from './cookie-consent';
import { readConsent, writeConsent } from '@/lib/analytics-consent';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('next-intl', () => ({ useLocale: () => 'en' }));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/v3-analytics', () => ({ configuredAnalyticsId: () => 'G-TESTONLY1' }));
vi.mock('next/link', () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock('@/lib/logger', () => ({ log: vi.fn() }));
vi.mock('@/components/ui/button', () => ({
  Button: ({ children, onClick, type }: React.ButtonHTMLAttributes<HTMLButtonElement>) =>
    <button type={type} onClick={onClick}>{children}</button>,
}));

beforeEach(() => {
  document.cookie = 'lp_consent=; Max-Age=0; Path=/';
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('SPEC-161 choice UI', () => {
  it('lets a visitor allow analytics but reject affiliate cookies independently', () => {
    render(<CookieConsent />);
    fireEvent.click(screen.getByText('action.manage_preferences'));
    const inputs = screen.getAllByRole('checkbox');
    expect(inputs).toHaveLength(2);
    expect((inputs[0] as HTMLInputElement).checked).toBe(false);
    expect((inputs[1] as HTMLInputElement).checked).toBe(false);
    fireEvent.click(inputs[1]!);
    fireEvent.click(screen.getByText('action.save'));
    expect(readConsent()).toMatchObject({ v: 2, affiliate: false, analytics: true });
  });
  it('re-prompts v1 affiliate users and never pre-checks analytics', () => {
    writeConsent({ v: 1, affiliate: true, analytics: true, ts: 10 });
    render(<CookieConsent />);
    fireEvent.click(screen.getByText('action.manage_preferences'));
    const inputs = screen.getAllByRole('checkbox');
    expect((inputs[0] as HTMLInputElement).checked).toBe(true);
    expect((inputs[1] as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByText('action.save'));
    expect(readConsent()).toMatchObject({ v: 2, affiliate: true, analytics: false });
  });
  it('reopens preferences and permits analytics-only withdrawal', () => {
    writeConsent({ v: 2, affiliate: true, analytics: true, ts: 10 });
    render(<><CookiePreferencesButton label="preferences" /><CookieConsent /></>);
    expect(screen.queryByRole('checkbox')).toBeNull();
    fireEvent.click(screen.getByText('preferences'));
    const inputs = screen.getAllByRole('checkbox');
    expect((inputs[0] as HTMLInputElement).checked).toBe(true);
    expect((inputs[1] as HTMLInputElement).checked).toBe(true);
    fireEvent.click(inputs[1]!);
    fireEvent.click(screen.getByText('action.save'));
    expect(readConsent()).toMatchObject({ v: 2, affiliate: true, analytics: false });
  });
});
