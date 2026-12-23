// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LanguagePickerNarrow } from '../components/LanguagePickerNarrow';
import { LanguagePickerWide } from '../components/LanguagePickerWide';

const h = React.createElement;
const { dismiss } = vi.hoisted(() => ({ dismiss: vi.fn() }));

// Browser-render the real picker components with small RN host shims. The
// external keyboard itself isn't simulated: the test checks that choosing a
// row invokes dismiss, while the confirmation remains a separate action.
vi.mock('react-native', () => ({
  View: ({children}: any) => h('div', {}, children),
  Text: ({children}: any) => h('span', {}, children),
  SectionList: ({sections, renderItem, keyboardShouldPersistTaps}: any) => h('div',
    {'data-persist-taps': keyboardShouldPersistTaps},
    sections.flatMap((s: any) => s.data.map((item: string) => h(React.Fragment, {key: item}, renderItem({item}))))),
  FlatList: ({data, renderItem, keyboardShouldPersistTaps}: any) => h('div',
    {'data-persist-taps': keyboardShouldPersistTaps},
    data.map((item: string) => h(React.Fragment, {key: item}, renderItem({item})))),
  Keyboard: {dismiss},
}));
vi.mock('nativewind', () => ({ useColorScheme: () => ({colorScheme: 'light'}) }));
vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string, params?: {name?: string}) => params?.name ? key + ': ' + params.name : key,
}));
vi.mock('@/lib/theme-colors', () => ({
  ICON_MUTED: 'gray', ICON_ON_PRIMARY: 'white', ICON_ON_ACCENT: 'white',
}));
vi.mock('@/components/ui/search-bar', () => ({
  SearchBar: ({placeholder, value, onChangeText, onSubmit}: any) => h('input', {
    'aria-label': placeholder, value, onChange: (e: any) => onChangeText(e.target.value),
    onKeyDown: (e: any) => { if (e.key === 'Enter') onSubmit?.(); },
  }),
}));
vi.mock('@/components/ui/button', () => ({
  Button: ({children, onPress}: any) => h('button', {onClick: onPress}, children),
  buttonTextClass: () => '',
}));
vi.mock('@/components/ui/pressable', () => ({
  Pressable: ({children, onPress, accessibilityLabel, accessibilityState}: any) => h('button', {
    onClick: onPress, 'aria-label': accessibilityLabel, 'aria-pressed': accessibilityState?.selected,
  }, children),
}));
vi.mock('@/lib/e2e', () => ({e2e: () => ({})}));
vi.mock('lucide-react-native', () => ({
  ArrowRight: () => null, X: () => null, FlaskConical: () => null,
}));

const names: Record<string,string> = {en:'English', he:'Hebrew', fr:'French'};
function picker() {
  return {
    selectedL1: 'en', selectedL2: 'fr', searchL1: '', searchL2: 'he',
    activeTab: 'l2' as const, useTraditional: false, isReady: true,
    filteredL1: [{title:'',data:['en']}], filteredL2: [{title:'',data:['he']}],
    setSelectedL1: vi.fn(), setSelectedL2: vi.fn(), setSearchL1: vi.fn(), setSearchL2: vi.fn(),
    setActiveTab: vi.fn(), setUseTraditional: vi.fn(), handleConfirm: vi.fn(), onConfirm: vi.fn(),
    getName: (code: string) => names[code] ?? code, getNameL1: (code: string) => names[code] ?? code,
  };
}
afterEach(() => { cleanup(); dismiss.mockClear(); });

it('dismisses search keyboard when selecting an experimental L2, leaving confirmation separate in narrow switcher', () => {
  const props = picker();
  const {rerender} = render(h(LanguagePickerNarrow, {...props, isSwitcher:true, storedLevels: {he:3}}));
  const input = screen.getByRole('textbox', {name:'placeholder.search_languages'});
  expect((input as HTMLInputElement).value).toBe('he');
  const row = screen.getByRole('button', {name:/Hebrew, label.experimental, label.level: .*HE/});
  expect(row.closest('[data-persist-taps]')?.getAttribute('data-persist-taps')).toBe('handled');
  fireEvent.click(row);
  expect(dismiss).toHaveBeenCalledOnce();
  expect(props.setSelectedL2).toHaveBeenCalledWith('he');
  expect(props.onConfirm).not.toHaveBeenCalled();
  rerender(h(LanguagePickerNarrow,{...props,isSwitcher:true,selectedL2:'he'}));
  fireEvent.click(screen.getByRole('button', {name:'action.start_learning_lang: Hebrew'}));
  expect(props.onConfirm).toHaveBeenCalledOnce();
});

it('dismisses keyboard via Search key and selecting a filtered row in wide picker', () => {
  const props = picker();
  render(h(LanguagePickerWide, props));
  const input = screen.getByRole('textbox', {name:'placeholder.search_languages'});
  fireEvent.keyDown(input,{key:'Enter'});
  expect(dismiss).toHaveBeenCalledOnce();
  const row = screen.getByRole('button',{name:'Hebrew, label.experimental, HE'});
  expect(row.closest('[data-persist-taps]')?.getAttribute('data-persist-taps')).toBe('handled');
  fireEvent.click(row);
  expect(dismiss).toHaveBeenCalledTimes(2);
  expect(props.setSelectedL2).toHaveBeenCalledWith('he');
  expect(props.onConfirm).not.toHaveBeenCalled();
});
