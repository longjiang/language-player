// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { OriginalView } from './original-view';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));

afterEach(cleanup);

const base = {
  src: null, alt: 'PDF page', page: 2, total: 3, chrome: false, overlayShown: true,
};

it('centers the loading status in the preview until the page arrives', () => {
  const select = vi.fn();
  const view = render(<OriginalView {...base} select={select} />);
  const loading = screen.getByRole('status');
  expect(loading.textContent).toBe('msg.loading');
  expect(loading.classList.contains('h-full')).toBe(true);
  expect(loading.classList.contains('place-items-center')).toBe(true);
  view.rerender(<OriginalView {...base} src="/current.png" select={select} />);
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByRole('img', { name: 'PDF page' })).toBeTruthy();
});

it('keeps the corner counter with the controls across a toolbar toggle', () => {
  const select = vi.fn();
  const props = { ...base, src: '/current.png', select };
  const view = render(<OriginalView {...props} />);
  const badge = screen.getByText('2 / 3');
  const page = screen.getByRole('img', { name: 'PDF page' });
  expect(badge.getAttribute('aria-hidden')).toBe('false');
  view.rerender(<OriginalView {...props} chrome overlayShown={false} />);
  expect(screen.getByText('2 / 3')).toBe(badge);
  expect(badge.getAttribute('aria-hidden')).toBe('false');
  expect(screen.getByRole('img', { name: 'PDF page' })).toBe(page);
  view.rerender(<OriginalView {...props} overlayShown={false} />);
  expect(badge.getAttribute('aria-hidden')).toBe('true');
  expect(badge.classList.contains('pointer-events-none')).toBe(true);
});

describe('PDF Page View arrow shortcuts', () => {
  it('turns pages both ways with the toolbar hidden and uses the current page', () => {
    const select = vi.fn();
    const view = render(<OriginalView {...base} select={select} keyboardPaging />);
    expect(fireEvent.keyDown(window, { key: 'ArrowRight' })).toBe(false);
    expect(select).toHaveBeenLastCalledWith(3);
    view.rerender(<OriginalView {...base} page={3} select={select} keyboardPaging />);
    expect(fireEvent.keyDown(window, { key: 'ArrowLeft' })).toBe(false);
    expect(select).toHaveBeenLastCalledWith(2);
    expect(select).toHaveBeenCalledTimes(2);
  });

  it('uses viewport fit for PDF previews and full pages and standalone images', () => {
    const select = vi.fn();
    const pagePreview = { before: '/previous-thumb.png', canPrev: true, canNext: true };
    const view = render(<OriginalView {...base} src="/current-thumb.png" pagePreview={pagePreview} select={select} />);
    const pageImage = screen.getByRole('img', { name: 'PDF page' });
    expect(pageImage.classList.contains('size-full')).toBe(true);
    expect(pageImage.classList.contains('object-contain')).toBe(true);
    const neighbor = view.container.querySelector('img[src="/previous-thumb.png"]');
    expect(neighbor?.classList.contains('size-full')).toBe(true);
    expect(neighbor?.classList.contains('object-contain')).toBe(true);
    view.rerender(<OriginalView {...base} src="/current-full.png" pagePreview={pagePreview} select={select} />);
    expect(screen.getByRole('img', { name: 'PDF page' })).toBe(pageImage);
    expect(pageImage.classList.contains('object-contain')).toBe(true);
    view.rerender(<OriginalView {...base} src="/standalone.png" select={select} />);
    expect(screen.getByRole('img', { name: 'PDF page' }).classList.contains('size-full')).toBe(true);
  });

  it('slides an adjacent preview into view before committing the page turn', () => {
    const select = vi.fn();
    const animation = { onfinish: null as (() => void) | null, cancel: vi.fn() };
    const animate = vi.fn(() => animation);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    try {
      render(<OriginalView {...base} src="/current.png" select={select} keyboardPaging
        pagePreview={{ before: '/before.png', after: '/after.png', canPrev: true, canNext: true }} />);
      const lane = screen.getByRole('img', { name: 'PDF page' }).parentElement!;
      Object.defineProperty(lane, 'clientWidth', { value: 600 });
      lane.animate = animate as unknown as typeof lane.animate;
      fireEvent.keyDown(window, { key: 'ArrowRight' });
      expect(animate.mock.calls[0]).toEqual([
        [{ transform: 'translate3d(0px, 0, 0)' }, { transform: 'translate3d(-600px, 0, 0)' }],
        expect.objectContaining({ duration: 175 }),
      ]);
      expect(select).not.toHaveBeenCalled();
      animation.onfinish?.();
      expect(select).toHaveBeenCalledOnce();
      expect(select).toHaveBeenCalledWith(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not wrap or take over unrelated or modified keys', () => {
    const select = vi.fn();
    const view = render(<OriginalView {...base} page={1} select={select} keyboardPaging />);
    expect(fireEvent.keyDown(window, { key: 'ArrowLeft' })).toBe(true);
    view.rerender(<OriginalView {...base} page={3} select={select} keyboardPaging />);
    expect(fireEvent.keyDown(window, { key: 'ArrowRight' })).toBe(true);
    expect(fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true })).toBe(true);
    expect(fireEvent.keyDown(window, { key: 'PageUp' })).toBe(true);
    expect(select).not.toHaveBeenCalled();
  });

  it('leaves the page field, dialogs, and menus in control of their arrow keys', () => {
    const select = vi.fn();
    render(<>
      <OriginalView {...base} chrome select={select} keyboardPaging />
      <div role="dialog"><button>Chapter</button></div>
      <div role="menu"><button>Menu item</button></div>
    </>);
    for (const element of [
      screen.getByRole('textbox', { name: 'action.go_to_page' }),
      screen.getByRole('button', { name: 'Chapter' }),
      screen.getByRole('button', { name: 'Menu item' }),
    ]) {
      expect(fireEvent.keyDown(element, { key: 'ArrowRight' })).toBe(true);
    }
    expect(select).not.toHaveBeenCalled();
  });

  it('does not listen outside the opted-in view or after leaving it', () => {
    const select = vi.fn();
    const view = render(<OriginalView {...base} select={select} />);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    view.rerender(<OriginalView {...base} select={select} keyboardPaging />);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    view.rerender(<OriginalView {...base} select={select} keyboardPaging={false} />);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    view.rerender(<OriginalView {...base} select={select} keyboardPaging />);
    view.unmount();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(select).toHaveBeenCalledTimes(1);
  });
});
