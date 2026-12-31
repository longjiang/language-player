// @vitest-environment jsdom
import React, { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DESIGN_WORKBENCH_SECTIONS } from '@langplayer/shared';
import { DesignWorkbench } from '../components/design/design-workbench';

const device = vi.hoisted(() => ({ isMd: true, colorScheme: 'light' }));
vi.mock('nativewind', () => ({ useColorScheme: () => device, vars: (values: object) => values }));
vi.mock('@/hooks/use-responsive', () => ({ useResponsive: () => device }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/contexts/LanguageContext', () => ({
  useLanguage: () => ({ l1Lang: { direction: 'ltr' }, l2Lang: { code: 'es' } }),
}));
vi.mock('react-native', () => ({
  Keyboard: { dismiss: vi.fn() },
  View: ({ children, testID }: any) => h('div', { 'data-testid': testID }, children),
  Text: ({ children }: any) => h('span', null, children),
  ScrollView: ({ children, testID, style, accessibilityElementsHidden }: any) =>
    h('div', { 'data-testid': testID, style, 'aria-hidden': accessibilityElementsHidden }, children),
  TextInput: ({ value, onChangeText }: any) => h('input', {
    value, onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChangeText(e.target.value),
  }),
}));
vi.mock('lucide-react-native', () => Object.fromEntries(
  'Blocks CaseSensitive LayoutDashboard Moon Palette SlidersHorizontal Sun Type Plus RotateCcw Search X Check ChevronDown'
    .split(' ').map(name => [name, () => null]),
));
vi.mock('@/components/ui/pressable', () => ({
  Pressable: ({ children, onPress, accessibilityLabel, accessibilityState, disabled }: any) =>
    h('button', { disabled, onClick: onPress, 'aria-label': accessibilityLabel,
      'aria-pressed': accessibilityState?.selected }, children),
}));
vi.mock('@/components/ui/menu-view', () => ({
  MenuView: ({ actions, onPressAction }: any) => h('select', {
    value: actions.find((a: any) => a.state === 'on').id,
    onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onPressAction({ nativeEvent: { event: e.target.value } }),
  }, actions.map((a: any) => h('option', { key: a.id, value: a.id }, a.title))),
}));
vi.mock('@/components/ui/switch', () => ({
  Root: ({ checked, onCheckedChange, disabled }: any) => h('button', {
    role: 'switch', disabled, 'aria-checked': checked, onClick: () => onCheckedChange(!checked),
  }),
}));
vi.mock('@/lib/e2e', () => ({ e2e: () => ({}) }));
vi.mock('@/components/TabbedPanel', () => ({ TabbedPanel: () => null }));
vi.mock('@/components/note-popup', () => ({ NoteBadge: () => null }));
vi.mock('@/components/design/dashboard-gallery', () => ({ DashboardGallery: () => null }));
vi.mock('@/components/design/typography-section', () => ({ TypographySection: () => null }));
vi.mock('@/components/design/text-states-section', () => ({ TextStatesSection: () => null }));

afterEach(() => { cleanup(); device.isMd = true; device.colorScheme = 'light'; });

it('shows only one page, preserving selection across compact and tablet layouts', () => {
  device.isMd = false;
  const view = render(h(DesignWorkbench));
  const menu = screen.getByRole('combobox') as HTMLSelectElement;
  expect([...menu.options].map(option => option.value)).toEqual(DESIGN_WORKBENCH_SECTIONS);
  expect(menu.value).toBe('dashboard');
  for (const id of DESIGN_WORKBENCH_SECTIONS) {
    fireEvent.change(menu, { target: { value: id } });
    expect(menu.value).toBe(id);
    const shown = screen.getAllByTestId(/^design-section-/).filter(el => el.style.display === 'flex');
    expect(shown).toEqual([screen.getByTestId('design-section-' + id)]);
  }
  device.isMd = true;
  device.colorScheme = 'dark';
  view.rerender(h(DesignWorkbench));
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.getByRole('button', { pressed: true, name: 'label.controls' })).toBeTruthy();
  expect(screen.getByTestId('design-section-dashboard').getAttribute('aria-hidden')).toBe('true');
});

it('keeps independent, resettable theme examples across category changes', () => {
  render(h(DesignWorkbench));
  const open = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  open('label.controls');
  const light = within(screen.getByTestId('design-preview-light'));
  const dark = within(screen.getByTestId('design-preview-dark'));
  const input = light.getByRole('textbox') as HTMLInputElement;
  fireEvent.change(input, { target: { value: '字幕' } });
  fireEvent.click(light.getByRole('button', { name: 'filter.kids' }));
  fireEvent.click(light.getByRole('switch'));
  open('label.typography');
  open('label.controls');
  expect(input.value).toBe('字幕');
  expect(light.getByRole('button', { pressed: true }).textContent).toBe('filter.kids');
  expect(light.getByRole('switch').getAttribute('aria-checked')).toBe('true');
  expect(dark.getByRole('switch').getAttribute('aria-checked')).toBe('false');
  expect(dark.getByRole('button', { pressed: true }).textContent).toBe('filter.all');
  expect((dark.getByRole('textbox') as HTMLInputElement).value).toBe('');
  fireEvent.click(light.getByRole('button', { name: 'action.clear' }));
  expect(input.value).toBe('');
  fireEvent.click(light.getByRole('button', { name: 'action.reset' }));
  expect(light.getByRole('button', { pressed: true }).textContent).toBe('filter.all');
  expect(light.getByRole('switch').getAttribute('aria-checked')).toBe('false');
});
