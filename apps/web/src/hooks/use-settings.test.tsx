// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSettingsV2, type SettingsV2, type SettingsChange } from '@langplayer/shared';

const mockApi = vi.hoisted(() => ({
  signedIn: false,
  getUserSettings: vi.fn(async () => ({ settings_v2: null as SettingsV2 | null })),
  patchUserSettings: vi.fn(async (body: { changes: SettingsChange[] }) => ({ received: body.changes.length } as object)),
}));

vi.mock('next-auth/react', () => ({
  useSession: () => mockApi.signedIn
    ? { data: { user: { id: 'tester' } }, status: 'authenticated' }
    : { data: null, status: 'unauthenticated' },
}));

vi.mock('@langplayer/api-client', () => ({
  useUserDataColumns: () => mockApi,
}));

vi.mock('@langplayer/utils', () => ({
  pushSettingsDiag: vi.fn(async () => {}),
  readSettingsDiag: vi.fn(async () => []),
  getOrCreateDeviceId: vi.fn(async () => 'test-device'),
}));

vi.mock('@/lib/logger', () => ({
  log: vi.fn(),
  logwarn: vi.fn(),
  logerr: vi.fn(),
}));

import { useSettings } from './use-settings';

function Harness() {
  const { settings } = useSettings();
  return (
    <div>
      <span data-testid="ts">{settings.ts}</span>
      <span data-testid="theme">{settings.display.theme}</span>
    </div>
  );
}

function makeSettings(ts: string, theme: 'light' | 'dark' = 'dark'): SettingsV2 {
  const value = createSettingsV2();
  value.ts = ts;
  value.display = { ...value.display, theme };
  return value;
}

function dispatchStorage(newValue: string) {
  act(() => {
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'lp_settings',
        newValue,
      }),
    );
  });
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  mockApi.signedIn = false;
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('useSettings cross-tab sync (SPEC-143)', () => {
  it('applies a newer settings blob from another tab', async () => {
    const base = makeSettings('2026-12-15T10:00:00.000Z', 'dark');
    localStorage.setItem('lp_settings', JSON.stringify(base));
    render(<Harness />);
    await waitFor(() =>
      expect(screen.getByTestId('ts').textContent).toBe(base.ts),
    );

    const incoming = {
      ...base,
      ts: '2026-12-15T10:00:01.000Z',
      display: { ...base.display, theme: 'light' as const },
    };
    dispatchStorage(JSON.stringify(incoming));

    await waitFor(() =>
      expect(screen.getByTestId('ts').textContent).toBe(incoming.ts),
    );
    expect(screen.getByTestId('theme').textContent).toBe('light');
    expect(mockApi.patchUserSettings).not.toHaveBeenCalled();
  });

  it('ignores an older or malformed settings blob', async () => {
    const base = makeSettings('2026-12-15T10:00:02.000Z', 'dark');
    localStorage.setItem('lp_settings', JSON.stringify(base));
    render(<Harness />);
    await waitFor(() =>
      expect(screen.getByTestId('ts').textContent).toBe(base.ts),
    );

    dispatchStorage(
      JSON.stringify({
        ...base,
        ts: '2026-12-15T10:00:01.000Z',
        display: { ...base.display, theme: 'light' },
      }),
    );
    dispatchStorage('not json');

    expect(screen.getByTestId('ts').textContent).toBe(base.ts);
    expect(screen.getByTestId('theme').textContent).toBe('dark');
    expect(mockApi.patchUserSettings).not.toHaveBeenCalled();
  });
});

describe('authenticated settings restore and save', () => {
  it('keeps the cloud timestamp and review limit when restoring a new device', async () => {
    mockApi.signedIn = true;
    const cloud = makeSettings('2026-01-01T10:00:00.000Z');
    cloud.review = { ...cloud.review, dailyNewLimit: 8 };
    mockApi.getUserSettings.mockResolvedValueOnce({ settings_v2: cloud });
    const { result } = renderHook(useSettings);
    await waitFor(() => expect(result.current.cloudHydrated).toBe(true));
    expect(result.current.settings.ts).toBe(cloud.ts);
    expect(result.current.review.dailyNewLimit).toBe(8);
    expect(mockApi.patchUserSettings).not.toHaveBeenCalled();
  });

  it('retries the same field IDs until a matching acknowledgement restores server siblings', async () => {
    mockApi.signedIn = true;
    const { result } = renderHook(useSettings);
    await waitFor(() => expect(result.current.cloudHydrated).toBe(true));
    vi.useFakeTimers();
    mockApi.patchUserSettings.mockResolvedValueOnce({}).mockImplementationOnce(async ({ changes }) => ({
      settings_v2: { ...createSettingsV2('fr'), ts: new Date().toISOString(), review: { dailyNewLimit: 200, dayStartHour: 4 } },
      outcomes: changes.map(c => ({ ...c, status: 'applied' })),
    }));
    act(() => result.current.updateReview({ dailyNewLimit: 200 }));
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    const keys = () => Object.keys(localStorage).filter(k => k.startsWith('lp_settings_edit:tester:'));
    expect(keys()).toHaveLength(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    expect(mockApi.patchUserSettings.mock.calls[1]).toEqual(mockApi.patchUserSettings.mock.calls[0]);
    expect(keys()).toHaveLength(0);
    expect(result.current.settings.l2.fr).toBeDefined();
  });

  it('sends the new review limit even during a slow previous save', async () => {
    mockApi.signedIn = true;
    const { result } = renderHook(useSettings);
    await waitFor(() => expect(result.current.cloudHydrated).toBe(true));
    vi.useFakeTimers();
    let finish!: () => void;
    mockApi.patchUserSettings.mockImplementationOnce(() =>
      new Promise(resolve => { finish = () => resolve({}); }),
    );
    act(() => result.current.updateDisplay({ theme: 'dark' }));
    await vi.advanceTimersByTimeAsync(3000);
    act(() => result.current.updateReview({ dailyNewLimit: 7 }));
    await vi.advanceTimersByTimeAsync(3000);
    finish();
    expect(mockApi.patchUserSettings).toHaveBeenCalledTimes(2);
    expect(mockApi.patchUserSettings).toHaveBeenLastCalledWith(expect.objectContaining({
      owner: 'tester', changes: expect.arrayContaining([expect.objectContaining({ path: ['review', 'dailyNewLimit'], value: 7 })]),
    }));
  });
});

describe('dashboard widget visibility (SPEC-146)', () => {
  it('loads every widget on from an older blob with no dashboard section', async () => {
    const legacy = makeSettings('2026-12-17T00:00:00.000Z');
    delete (legacy as Partial<SettingsV2>).dashboard;
    localStorage.setItem('lp_settings', JSON.stringify(legacy));
    const { result } = renderHook(useSettings);
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.dashboard).toEqual({ widgets: {}, updatedAt: {} });
    expect(result.current.settings.dashboard.widgets.review).toBeUndefined();
  });

  it('persists a switched-off widget locally and sends it through SettingsV2 sync', async () => {
    mockApi.signedIn = true;
    const { result } = renderHook(useSettings);
    await waitFor(() => expect(result.current.cloudHydrated).toBe(true));
    vi.useFakeTimers();

    act(() => result.current.updateDashboardWidget('review', false));

    expect(result.current.dashboard.widgets.review).toBe(false);
    expect(result.current.dashboard.updatedAt.review).toBeTruthy();
    const stored = JSON.parse(localStorage.getItem('lp_settings') ?? '{}');
    expect(stored.dashboard.widgets.review).toBe(false);

    await vi.advanceTimersByTimeAsync(3000);
    expect(mockApi.patchUserSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({
        changes: expect.arrayContaining([expect.objectContaining({ path: ['dashboard', 'widgets', 'review'], value: false })]),
      }),
    );
  });

  it('keeps a newer local dashboard switch when a newer cloud blob omits it', async () => {
    mockApi.signedIn = true;
    const local = makeSettings('2026-12-17T00:00:00.000Z');
    local.dashboard = {
      widgets: { review: false },
      updatedAt: { review: '2026-12-17T02:00:00.000Z' },
    };
    localStorage.setItem('lp_settings', JSON.stringify(local));

    // A newer write from another device changed a theme but has an old/empty
    // dashboard map. Applying it must not erase the switch made here.
    const cloud = makeSettings('2026-12-17T03:00:00.000Z', 'light');
    cloud.dashboard = { widgets: {}, updatedAt: {} };
    mockApi.getUserSettings.mockResolvedValueOnce({ settings_v2: cloud });

    const { result } = renderHook(useSettings);
    await waitFor(() => expect(result.current.cloudHydrated).toBe(true));
    expect(result.current.display.theme).toBe('light');
    expect(result.current.dashboard.widgets.review).toBe(false);
    expect(JSON.parse(localStorage.getItem('lp_settings') ?? '{}').dashboard.widgets.review).toBe(false);
  });

  it('adopts a newer remote dashboard switch and keeps unrelated unknown ids', async () => {
    mockApi.signedIn = true;
    const local = makeSettings('2026-12-17T00:00:00.000Z');
    local.dashboard = {
      widgets: { review: false, 'future-widget': true },
      updatedAt: { review: '2026-12-17T01:00:00.000Z' },
    };
    localStorage.setItem('lp_settings', JSON.stringify(local));
    const cloud = makeSettings('2026-12-17T03:00:00.000Z');
    cloud.dashboard = {
      widgets: { review: true },
      updatedAt: { review: '2026-12-17T02:00:00.000Z' },
    };
    mockApi.getUserSettings.mockResolvedValueOnce({ settings_v2: cloud });

    const { result } = renderHook(useSettings);
    await waitFor(() => expect(result.current.cloudHydrated).toBe(true));
    expect(result.current.dashboard.widgets).toEqual({
      review: true,
      'future-widget': true,
    });
  });
});
