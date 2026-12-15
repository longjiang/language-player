// @vitest-environment jsdom
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  theme: {
    theme: 'dark' as string | undefined,
    setTheme: vi.fn(),
  },
  settings: {
    loaded: true,
    display: { theme: 'dark' },
  },
}));

vi.mock('next-themes', () => ({
  useTheme: () => mocks.theme,
}));

vi.mock('@/providers/settings-provider', () => ({
  useSettingsContext: () => mocks.settings,
}));

vi.mock('@/lib/logger', () => ({
  log: vi.fn(),
  logwarn: vi.fn(),
  logerr: vi.fn(),
}));

import { ThemeSync } from './theme-sync';

describe('ThemeSync (SPEC-143)', () => {
  beforeEach(() => {
    mocks.theme = { theme: 'dark', setTheme: vi.fn() };
    mocks.settings = { loaded: true, display: { theme: 'dark' } };
  });

  it('applies display.theme when settings load or change', () => {
    mocks.settings = { loaded: true, display: { theme: 'light' } };
    render(<ThemeSync />);
    expect(mocks.theme.setTheme).toHaveBeenCalledWith('light');
  });

  it('does not react to next-themes changing itself in another tab', () => {
    const initialSetter = vi.fn();
    mocks.theme = { theme: 'dark', setTheme: initialSetter };
    const { rerender } = render(<ThemeSync />);
    expect(initialSetter).not.toHaveBeenCalled();

    // Another tab changes the next-themes localStorage key. next-themes
    // updates this tab's theme and its setter identity, while our settings
    // state is still stale for a moment.
    const externalSetter = vi.fn();
    mocks.theme = { theme: 'light', setTheme: externalSetter };
    rerender(<ThemeSync />);
    expect(initialSetter).not.toHaveBeenCalled();
    expect(externalSetter).not.toHaveBeenCalled();

    // The settings storage event then arrives; no further theme write is
    // needed because next-themes already has the new value.
    const afterSettingsSetter = vi.fn();
    mocks.theme = { theme: 'light', setTheme: afterSettingsSetter };
    mocks.settings = { loaded: true, display: { theme: 'light' } };
    rerender(<ThemeSync />);
    expect(afterSettingsSetter).not.toHaveBeenCalled();
  });

  it('writes the new theme when settings change', () => {
    const { rerender } = render(<ThemeSync />);
    const nextSetter = vi.fn();
    mocks.theme = { theme: 'dark', setTheme: nextSetter };
    mocks.settings = { loaded: true, display: { theme: 'light' } };
    rerender(<ThemeSync />);
    expect(nextSetter).toHaveBeenCalledWith('light');
  });
});
