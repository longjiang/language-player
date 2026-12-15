// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSettingsV2, type SettingsV2 } from '@langplayer/shared';

const mockApi = vi.hoisted(() => ({
  getUserSettings: vi.fn(async () => ({ settings_v2: null })),
  putUserSettings: vi.fn(async () => ({})),
}));

vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: null, status: 'unauthenticated' }),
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
    expect(mockApi.putUserSettings).not.toHaveBeenCalled();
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
    expect(mockApi.putUserSettings).not.toHaveBeenCalled();
  });
});
