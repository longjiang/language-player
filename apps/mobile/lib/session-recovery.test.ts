import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { refreshAccessToken } from '../contexts/AuthContext';

const store = new Map<string, string>();
const api = vi.hoisted(() => ({
  offlineMode: false, offline: false, wipe: vi.fn(), replace: vi.fn(),
}));
vi.mock('expo-router', () => ({ router: { replace: api.replace } }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => store.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => { store.set(key, value); },
  deleteItemAsync: async (key: string) => { store.delete(key); },
}));
vi.mock('@/lib/logger', () => ({ log: vi.fn() }));
vi.mock('@/lib/api-url', () => ({ PYTHON_API_URL: 'http://api.test' }));
vi.mock('@/lib/user-data-wipe', () => ({ wipeUserData: api.wipe }));
vi.mock('@/lib/offline-mode', () => ({ isOfflineModeEnabled: () => api.offlineMode }));
vi.mock('@/lib/connectivity', () => ({ getConnectivity: () => api.offline ? 'offline' : 'online' }));

const request = vi.fn();
const invalid = { error: 'Invalid token' };
const rejected = { errors: [{ message: 'Invalid refresh token' }] };
beforeEach(() => {
  store.clear();
  store.set('authToken', 'old');
  store.set('userInfo', 'user');
  api.offline = api.offlineMode = false;
  api.wipe.mockResolvedValue(undefined);
  vi.stubGlobal('fetch', request);
});
afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals(); });

it('does not wipe an access-only login on boot or a generic 401, then handles concurrent Flask rejections once', async () => {
  await refreshAccessToken('old');
  await refreshAccessToken('old', null);
  expect(api.wipe).not.toHaveBeenCalled();
  await Promise.all([refreshAccessToken('old', invalid), refreshAccessToken('old', invalid)]);
  expect(store.size).toBe(0);
  expect(api.wipe).toHaveBeenCalledTimes(1);
  expect(api.replace).toHaveBeenCalledWith('/login');
});

it.each(['offline', 'offlineMode'] as const)('preserves an access-only login during %s', async mode => {
  api[mode] = true;
  await refreshAccessToken('old', invalid);
  expect(store.get('authToken')).toBe('old');
  expect(api.wipe).not.toHaveBeenCalled();
});

it.each([200, 400, 401, 408, 429, 503])('preserves the session for an inconclusive %i', async status => {
  store.set('authRefreshToken', 'grant');
  request.mockResolvedValue(new Response('<html>', { status }));
  await refreshAccessToken('old', invalid);
  expect(store.get('authToken')).toBe('old');
  expect(api.wipe).not.toHaveBeenCalled();
});

it('keeps a login on network loss and retries with a single rotating grant', async () => {
  store.set('authRefreshToken', 'grant');
  request.mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ token: 'fresh', refreshToken: 'rotated' }));
  await refreshAccessToken('old', invalid);
  expect(store.get('authToken')).toBe('old');
  expect(await Promise.all([refreshAccessToken('old'), refreshAccessToken('old', invalid)])).toEqual(['fresh', 'fresh']);
  expect(request).toHaveBeenCalledTimes(2);
  expect(store.get('authRefreshToken')).toBe('rotated');
  expect(api.wipe).not.toHaveBeenCalled();
});

it('cleans up on a confirmed grant rejection', async () => {
  store.set('authRefreshToken', 'grant');
  request.mockResolvedValue(Response.json(rejected, { status: 400 }));
  await refreshAccessToken('old');
  expect(api.wipe).toHaveBeenCalledOnce();
  expect(store.size).toBe(0);
});

it.each([200, 401])('ignores late %i grants from a previous login', async status => {
  store.set('authRefreshToken', 'grant');
  request.mockImplementation(async () => {
    store.set('authToken', 'other');
    return Response.json(status === 200 ? { token: 'stale' } : rejected, { status });
  });
  await refreshAccessToken('old', invalid);
  expect(store.get('authToken')).toBe('other');
  expect(api.wipe).not.toHaveBeenCalled();
});

it.each([
  { message: 'Gateway unavailable' },
  { code: 'rate_limited', message: 'Too many requests' },
])('preserves local work for an unrelated 400 error', async error => {
  store.set('authRefreshToken', 'grant');
  request.mockResolvedValue(Response.json({ errors: [error] }, { status: 400 }));
  await refreshAccessToken('old', invalid);
  expect(api.wipe).not.toHaveBeenCalled();
  expect(store.get('authToken')).toBe('old');
});
