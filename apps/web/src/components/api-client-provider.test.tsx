// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { ApiClientProvider } from './api-client-provider';
import { SubscriptionProvider, useSubscriptionContext } from '@/providers/subscription-provider';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { getAuthTokens } from '@/lib/auth-tokens';

const auth = vi.hoisted(() => ({
  user: { id: 'a', accessToken: 'old', refreshToken: '' },
  signOut: vi.fn(), wipe: vi.fn(), update: vi.fn(),
}));
vi.mock('next-auth/react', () => ({
  useSession: () => ({ status: 'authenticated', data: { user: auth.user }, update: auth.update }),
  signOut: auth.signOut,
}));
vi.mock('@/lib/user-data-wipe', () => ({ clearUserData: auth.wipe }));
vi.mock('@/lib/logger', () => ({ log: vi.fn(), logwarn: vi.fn(), logerr: vi.fn() }));
const request = vi.fn();
beforeEach(() => {
  auth.user = { id: 'a', accessToken: 'old', refreshToken: '' };
  auth.update.mockResolvedValue(null);
  vi.stubGlobal('fetch', request);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.unstubAllGlobals(); });
function Plan() {
  const { isPro } = useSubscriptionContext();
  return <span>{isPro ? 'pro' : 'free'}</span>;
}
const app = () => <ApiClientProvider><SubscriptionProvider><Plan /></SubscriptionProvider></ApiClientProvider>;

it('ends an access-only session once when Flask rejects it', async () => {
  request.mockImplementation(async () => Response.json({ error: 'Invalid token' }, { status: 401 }));
  render(<ApiClientProvider>{null}</ApiClientProvider>);
  await Promise.all([authenticatedFetch('/one'), authenticatedFetch('/two')]);
  expect(auth.signOut).toHaveBeenCalledTimes(1);
  expect(auth.wipe).toHaveBeenCalledTimes(1);
  expect(getAuthTokens().accessToken).toBeNull();
});

it('recovers Pro after rotation and isolates a new account when its check fails', async () => {
  auth.user.refreshToken = 'refresh';
  request.mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ token: 'new', refreshToken: 'rotated' }))
    .mockResolvedValueOnce(Response.json({ id: 1, type: 'lifetime' }));
  const view = render(app());
  await screen.findByText('pro');
  expect(request.mock.calls[2]?.[1].headers.Authorization).toBe('Bearer new');
  auth.user = { id: 'b', accessToken: 'other', refreshToken: '' };
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  view.rerender(app());
  await screen.findByText('free');
  expect(auth.signOut).not.toHaveBeenCalled();
});

it.each([400, 401, 503, 429])('handles refresh status %i', async status => {
  auth.user.refreshToken = 'refresh';
  request.mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ errors: [{ message: 'Invalid grant' }] }, { status }));
  render(<ApiClientProvider>{null}</ApiClientProvider>);
  await authenticatedFetch('/user-subscription');
  expect(auth.signOut).toHaveBeenCalledTimes(status === 400 || status === 401 ? 1 : 0);
});

it('ignores a rejected grant after another account signs in', async () => {
  auth.user.refreshToken = 'refresh';
  let finish!: (res: Response) => void;
  request.mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }));
  const view = render(<ApiClientProvider>{null}</ApiClientProvider>);
  const pending = authenticatedFetch('/user-subscription');
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  auth.user = { id: 'b', accessToken: 'other', refreshToken: '' };
  view.rerender(<ApiClientProvider>{null}</ApiClientProvider>);
  await act(async () => { finish(Response.json({ errors: [{ message: 'Invalid grant' }] }, { status: 400 })); await pending; });
  expect(auth.wipe).not.toHaveBeenCalled();
  expect(getAuthTokens().accessToken).toBe('other');
});

it('keeps confirmed Pro on a temporary failure and clears it on logout', async () => {
  request.mockResolvedValueOnce(Response.json({ id: 1, type: 'lifetime' }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  const view = render(app());
  await screen.findByText('pro');
  auth.user = { ...auth.user, accessToken: 'renewed' };
  await act(async () => view.rerender(app()));
  expect(request).toHaveBeenCalledTimes(2);
  screen.getByText('pro');
  auth.user = { id: '', accessToken: '', refreshToken: '' };
  view.rerender(app());
  await screen.findByText('free');
});
