// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TranslationSplitHandle } from '../components/reader/TranslationSplitHandle';

const gesture = vi.hoisted(() => ({
  runOnJS: vi.fn().mockReturnThis(), activeOffsetX: vi.fn().mockReturnThis(),
  failOffsetY: vi.fn().mockReturnThis(), blocksExternalGesture: vi.fn().mockReturnThis(),
  onStart: vi.fn().mockReturnThis(), onUpdate: vi.fn().mockReturnThis(),
  onEnd: vi.fn().mockReturnThis(), onFinalize: vi.fn().mockReturnThis(),
}));
const view = vi.hoisted(() => vi.fn());
vi.mock('react-native', () => ({
  View: ({ children, ...props }: React.PropsWithChildren<{ collapsable?: boolean }>) => {
    if (props.collapsable === false) view(props);
    return React.createElement('div', null, children);
  },
}));
vi.mock('react-native-gesture-handler', () => ({
  Gesture: { Pan: () => gesture }, GestureDetector: ({ children }: React.PropsWithChildren) => children,
}));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('offers the original share once and adjusts it even in RTL', () => {
  const props = { showGrip: true, ratio: 0.6, rowWidth: 700, gap: 28, direction: 'rtl' as const,
    onChange: vi.fn(), onCommit: vi.fn() };
  const { rerender } = render(React.createElement(TranslationSplitHandle, props));
  const target = view.mock.lastCall![0];
  expect(target).toMatchObject({
    accessible: true, accessibilityRole: 'adjustable', accessibilityLabel: 'reader.original_column_width',
    accessibilityValue: { min: 30, max: 70, now: 60, text: '60%' },
    style: { width: 28, marginHorizontal: -10 },
  });
  target.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
  expect(props.onCommit).toHaveBeenLastCalledWith(0.65);
  target.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } });
  expect(props.onCommit).toHaveBeenLastCalledWith(0.55);
  rerender(React.createElement(TranslationSplitHandle, { ...props, showGrip: false }));
  expect(view.mock.lastCall![0]).toMatchObject({ accessible: false, onAccessibilityAction: undefined });
});

it('reserves the gesture for resizing and commits only a changed split once', () => {
  const props = { showGrip: false, ratio: 0.6, rowWidth: 700, gap: 48,
    onChange: vi.fn(), onCommit: vi.fn(), pagePan: {} as ReturnType<typeof import('react-native-gesture-handler').Gesture.Pan> };
  render(React.createElement(TranslationSplitHandle, props));
  expect(gesture.blocksExternalGesture).toHaveBeenCalledWith(props.pagePan);
  expect(view.mock.lastCall![0].style.width).toBe(44);
  act(() => gesture.onStart.mock.lastCall![0]());
  act(() => gesture.onUpdate.mock.lastCall![0]({ translationX: -70 }));
  expect(props.onChange).toHaveBeenCalledWith(0.5);
  expect(props.onCommit).not.toHaveBeenCalled();
  act(() => gesture.onEnd.mock.lastCall![0]());
  act(() => gesture.onFinalize.mock.lastCall![0]());
  expect(props.onCommit).toHaveBeenCalledOnce();
  expect(props.onCommit).toHaveBeenCalledWith(0.5);
});
