// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { OriginalView } from './original-view';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));

afterEach(cleanup);

const base = {
  src: null, alt: 'PDF page', page: 2, total: 3, chrome: false, showText: () => {},
};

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
