import { describe, expect, it, vi } from 'vitest';
import { Children, createRef, type ReactElement } from 'react';
import type { SearchBarProps } from '../components/ui/search-bar';

// Inspect the actual component's element tree without requiring an iOS
// simulator in the Node test suite. Physical geometry is checked on device.
vi.mock('react-native', () => ({ View: 'View', TextInput: 'TextInput', ActivityIndicator: 'ActivityIndicator' }));
vi.mock('lucide-react-native', () => ({ Search: 'Search', X: 'X' }));
vi.mock('@/components/ui/pressable', () => ({ Pressable: 'Pressable' }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ l2Lang: { code: 'es' } }) }));
vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('@langplayer/shared', () => ({ semanticColorsForMobile: () => ({ mutedForeground: 'gray' }) }));

import { SearchBar } from '../components/ui/search-bar';

type Element = ReactElement<Record<string, any>>;
function make(props: Partial<SearchBarProps> = {}, ref: unknown = null) {
  // forwardRef's render function is pure under the mocked translation/language hooks.
  const component = SearchBar as unknown as { render: (props: SearchBarProps, ref: unknown) => Element };
  return component.render({ value: '', onChangeText: vi.fn(), ...props }, ref);
}
function children(element: Element): Element[] {
  return Children.toArray(element.props.children) as Element[];
}

describe('shared native SearchBar', () => {
  it('nests search, text, and clear within the same bordered control, in physical left-to-right order', () => {
    const wrapper = make({ value: 'comer' });
    expect(wrapper.props.className).toContain('border-muted-foreground/80');
    expect(wrapper.props.className).toContain('rounded-lg');
    expect(wrapper.props.className).toContain('flex-row');
    expect(wrapper.props.className).toContain('items-center');
    expect(wrapper.props.style).toEqual({ direction: 'ltr' });
    const [leading, input, trailing] = children(wrapper);
    expect(leading?.props.pointerEvents).toBe('none');
    expect(children(leading!)[0]?.type).toBe('Search');
    expect(input?.type).toBe('TextInput');
    expect(input?.props.style[0]).toEqual({ writingDirection: 'auto' });
    expect(input?.props.clearButtonMode).toBe('never');
    expect(input?.props.underlineColorAndroid).toBe('transparent');
    expect(trailing?.props.accessibilityRole).toBe('button');
    expect(trailing?.props.accessibilityLabel).toBe('action.clear');
    expect(children(trailing!)[0]?.type).toBe('X');
  });

  it('does not render the clear action for empty queries', () => {
    expect(children(make())).toHaveLength(2);
  });

  it('keeps the clear action available while a network search is loading', () => {
    const items = children(make({ value: 'hola', loading: true }));
    expect(items.map(x => x.type)).toEqual(['View', 'TextInput', 'ActivityIndicator', 'Pressable']);
  });

  it('calls the default clear update or caller-specific clear, without submitting', () => {
    const onChangeText = vi.fn();
    const onSubmit = vi.fn();
    children(make({ value: 'foo', onChangeText, onSubmit }))[2]!.props.onPress();
    expect(onChangeText).toHaveBeenCalledWith('');
    expect(onSubmit).not.toHaveBeenCalled();
    const onClear = vi.fn();
    onChangeText.mockClear();
    children(make({ value: 'foo', onChangeText, onClear }))[2]!.props.onPress();
    expect(onClear).toHaveBeenCalledOnce();
    expect(onChangeText).not.toHaveBeenCalled();
  });

  it('preserves ref, IME/search submission, input labels, focus, test IDs and autofill opt-out', () => {
    const ref = createRef();
    const onSubmit = vi.fn();
    const onChangeText = vi.fn();
    const input = children(make({
      value: 'foo',
      placeholder: 'Find books',
      onChangeText,
      onSubmit,
      inputProps: { autoFocus: true, testID: 'reader-filter', accessibilityLabel: 'Search books', returnKeyType: 'go', importantForAutofill: 'no' },
    }, ref))[1]!;
    expect(input.props.ref).toBe(ref);
    expect(input.props.testID).toBe('reader-filter');
    expect(input.props.accessibilityLabel).toBe('Search books');
    expect(input.props.autoFocus).toBe(true);
    expect(input.props.returnKeyType).toBe('go');
    expect(input.props.importantForAutofill).toBe('no');
    input.props.onChangeText('bar');
    input.props.onSubmitEditing();
    expect(onChangeText).toHaveBeenCalledWith('bar');
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('uses only size adaptations and disables clearing when not editable', () => {
    const compact = make({ size: 'compact', className: 'mb-3', value: 'foo', inputProps: { editable: false } });
    expect(compact.props.className).toContain('h-8');
    expect(compact.props.className).toContain('mb-3');
    expect(compact.props.className).toContain('opacity-50');
    expect(children(compact)[2]?.props.disabled).toBe(true);
    expect(make({ size: 'large' }).props.className).toContain('h-11');
  });
});
