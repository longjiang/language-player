// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SettingsDialog } from './settings-dialog';

vi.mock('next-intl', () => ({ useLocale: () => 'zh-Hans' }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/lib/logger', () => ({ settingsLogger: { log: vi.fn() } }));
vi.mock('@/components/settings/settings-list', () => ({
  SettingsList: ({ onSelect }: { onSelect: (category: 'display') => void }) =>
    <button onClick={() => onSelect('display')}>Select Display</button>,
}));
vi.mock('@/components/settings/settings-detail', () => ({
  SettingsDetail: () => <p>Scrollable settings</p>,
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function width(wide: boolean) {
  vi.stubGlobal('matchMedia', () => ({
    matches: wide, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
}

it('keeps Display and Close outside the scrolling detail pane on wide screens', () => {
  width(true);
  render(<SettingsDialog open onOpenChange={vi.fn()} />);
  const header = screen.getByRole('heading', { name: 'title.display' }).closest('header');
  expect(header?.contains(screen.getByRole('button', { name: 'action.close' }))).toBe(true);
  expect(screen.getByText('Scrollable settings').closest('[data-settings-scroll]')?.contains(header!)).toBe(false);
});

it('keeps Back and Close beside the active title on narrow screens', () => {
  width(false);
  const close = vi.fn();
  render(<SettingsDialog open onOpenChange={close} />);
  fireEvent.click(screen.getByRole('button', { name: 'Select Display' }));
  const header = screen.getByRole('heading', { name: 'title.display' }).closest('header');
  expect(header?.contains(screen.getByRole('button', { name: 'action.back' }))).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'action.back' }));
  expect(screen.queryByText('Scrollable settings')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'action.close' }));
  expect(close).toHaveBeenCalledWith(false);
});
