// @vitest-environment jsdom
/**
 * SPEC-115 regression — the post-login settings read.
 *
 * `signIn({ redirect: false })` resolves before the session provider updates the
 * shared API client's token ref, so the first `/user-settings` call could go out
 * without a token and log a 401. The login form now reads `getSession()` and
 * passes that access token explicitly (and skips the request when there is no
 * token yet). These tests pin both halves and the destination fallbacks.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const auth = vi.hoisted(() => ({ signIn: vi.fn(), getSession: vi.fn() }));
const nav = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  params: new URLSearchParams(),
}));
const api = vi.hoisted(() => ({ getUserSettings: vi.fn() }));

vi.mock('next-auth/react', () => ({
  signIn: (...args: unknown[]) => auth.signIn(...args),
  getSession: (...args: unknown[]) => auth.getSession(...args),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, refresh: nav.refresh }),
  useSearchParams: () => nav.params,
}));
vi.mock('next/link', () => ({
  default: (props: { children?: React.ReactNode }) => <>{props.children}</>,
}));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/lib/last-language-pair', () => ({
  getDashboardUrl: () => '/dashboard-url',
}));
vi.mock('@langplayer/api-client', () => ({
  getUserSettings: (...args: unknown[]) => api.getUserSettings(...args),
}));

import { LoginForm } from './page';

function submit() {
  fireEvent.change(screen.getByLabelText('placeholder.email'), {
    target: { value: 'tester.mary@zerotohero.ca' },
  });
  fireEvent.change(screen.getByLabelText('placeholder.password'), {
    target: { value: 'secret' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: /action\.log_in|msg\.logging_in/ }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  nav.params = new URLSearchParams();
  auth.signIn.mockResolvedValue({ ok: true });
});

describe('login settings read', () => {
  it('passes the fresh session token to getUserSettings', async () => {
    auth.getSession.mockResolvedValue({ user: { accessToken: 'fresh-token' } });
    api.getUserSettings.mockResolvedValue({
      settings_v2: { languagePair: { l1: 'ja', l2: 'zh' } },
    });

    render(<LoginForm />);
    submit();

    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/ja/zh/dashboard'));
    expect(api.getUserSettings).toHaveBeenCalledWith('fresh-token');
  });

  it('skips the settings request when the session has no token yet', async () => {
    auth.getSession.mockResolvedValue({ user: {} });

    render(<LoginForm />);
    submit();

    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/dashboard-url'));
    expect(api.getUserSettings).not.toHaveBeenCalled();
  });

  it('falls back to the dashboard URL when the settings request fails', async () => {
    auth.getSession.mockResolvedValue({ user: { accessToken: 'fresh-token' } });
    api.getUserSettings.mockRejectedValue({ message: 'not_found' });

    render(<LoginForm />);
    submit();

    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/dashboard-url'));
  });

  it('honours an explicit callbackUrl without reading settings', async () => {
    nav.params = new URLSearchParams('callbackUrl=%2Fwatch%2Fabc');

    render(<LoginForm />);
    submit();

    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/watch/abc'));
    expect(auth.getSession).not.toHaveBeenCalled();
    expect(api.getUserSettings).not.toHaveBeenCalled();
  });

  it('shows invalid credentials and never reads settings', async () => {
    auth.signIn.mockResolvedValue({ error: 'Invalid credentials' });

    render(<LoginForm />);
    submit();

    const alert = await screen.findByText('error.invalid_credentials');
    expect(alert.textContent).toBe('error.invalid_credentials');
    expect(auth.getSession).not.toHaveBeenCalled();
    expect(api.getUserSettings).not.toHaveBeenCalled();
  });
});
