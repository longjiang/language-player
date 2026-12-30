// @vitest-environment jsdom
import { createElement as h, type ReactNode, type Ref } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { resetDashboardCarouselMemory, WidgetCarousel } from '../components/dashboard/widget-carousel';

const ui = vi.hoisted(() => ({ direction: 'rtl', scrollTo: vi.fn() }));
vi.mock('@/contexts/LanguageContext', () => ({
  useLanguage: () => ({ l1Lang: { direction: ui.direction } }),
}));

type Box = {
  children?: ReactNode;
  style?: { direction?: string; transform?: { scaleX: number }[] };
};
type Pager = Box & {
  ref: Ref<{ scrollTo: typeof ui.scrollTo }>;
  onLayout: (event: { nativeEvent: { layout: { width: number } } }) => void;
  onMomentumScrollEnd: (event: { nativeEvent: { contentOffset: { x: number } } }) => void;
};

vi.mock('react-native', async () => {
  const { useImperativeHandle, useLayoutEffect } = await import('react');
  const box = ({ children, style }: Box) => h('div', {
    dir: style?.direction, 'data-scale': style?.transform?.[0]?.scaleX,
  }, children);
  return {
    View: box, Text: box,
    ScrollView({ ref, onLayout, onMomentumScrollEnd, style, children }: Pager) {
      useImperativeHandle(ref, () => ({ scrollTo: ui.scrollTo }));
      useLayoutEffect(() => onLayout({ nativeEvent: { layout: { width: 374 } } }), [onLayout]);
      return h('div', {
        role: 'group', dir: style?.direction, 'data-scale': style?.transform?.[0]?.scaleX,
        onScroll: e => onMomentumScrollEnd({ nativeEvent: { contentOffset: { x: e.currentTarget.scrollLeft } } }),
      }, children);
    },
  };
});

afterEach(() => { cleanup(); resetDashboardCarouselMemory(); vi.clearAllMocks(); });

it('keeps the logical page and readable tiles as previews hydrate and the interface changes direction', () => {
  const onPageChange = vi.fn();
  const carousel = (items: string[]) => h(WidgetCarousel<string>, {
    stateKey: 'explore-media:es', ariaLabel: 'Explore', itemsPerPage: 1, items,
    renderPage: page => page[0], onPageChange,
  });
  const { rerender } = render(carousel(['first']));
  const feed = ['first', 'second', 'third', 'fourth'];
  rerender(carousel(feed));
  const pager = screen.getByRole('group');
  expect(pager.dir).toBe('ltr');
  expect(pager.dataset.scale).toBe('-1');
  expect(screen.getByText('first').dataset.scale).toBe('-1');
  expect(screen.getByText('first').dir).toBe('rtl');
  expect(screen.queryByText('third')).toBeNull();

  fireEvent.scroll(pager, { target: { scrollLeft: 374 } });
  expect(onPageChange).toHaveBeenLastCalledWith(1);
  expect(screen.getByText('third')).toBeTruthy();
  ui.direction = 'ltr';
  rerender(carousel(feed));
  // An absent transform on this transition crashes the iOS renderer.
  expect(pager.dataset.scale).toBe('1');
  expect(screen.getByText('second').dataset.scale).toBe('1');
  expect(screen.getByText('second').dir).toBe('ltr');
  expect(ui.scrollTo).toHaveBeenLastCalledWith({ x: 374, animated: false });
  rerender(carousel(['first']));
  expect(ui.scrollTo).toHaveBeenLastCalledWith({ x: 0, animated: false });
});
