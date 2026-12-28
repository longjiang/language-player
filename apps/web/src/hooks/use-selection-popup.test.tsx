// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useSelectionPopup } from './use-selection-popup';

function Scope({ id }: { id: number }) {
  const {containerRef, selection, clear} = useSelectionPopup<HTMLSpanElement>();
  return <div><span ref={containerRef} data-testid={`row-${id}`}>Der Zug fährt.</span>
    {selection && <button onClick={clear} data-testid={`sel-${id}`}>{selection.text}</button>}</div>;
}
beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(window.navigator, 'maxTouchPoints', {value: 5, configurable: true});
  vi.stubGlobal('Range', window.Range);
  Object.defineProperty(window.Range.prototype, 'getBoundingClientRect', {
    configurable: true, value: () => ({left: 1, top: 1, width: 60, height: 18})
  });
});
afterEach(() => { cleanup(); window.getSelection()?.removeAllRanges(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('2,000 scopes share four document listeners and one touch-settle timer', () => {
  const add = vi.spyOn(document, 'addEventListener');
  const remove = vi.spyOn(document, 'removeEventListener');
  const kinds = ['touchstart','touchend','touchcancel','selectionchange'];
  render(<>{Array.from({length: 2000}, (_, id) => <Scope id={id} key={id}/>)}</>);
  // React itself may register its own selectionchange; count only hook touch listeners.
  expect(add.mock.calls.filter(c => kinds.slice(0,3).includes(c[0]))).toHaveLength(3);
  expect(add.mock.calls.filter(c => c[0] === 'selectionchange').length).toBeLessThanOrEqual(2);
  fireEvent(document, new Event('touchstart'));
  fireEvent(document, new Event('touchend'));
  expect(vi.getTimerCount()).toBe(1);
  act(() => vi.advanceTimersByTime(400));
  cleanup();
  expect(remove.mock.calls.filter(c => kinds.includes(c[0]))).toHaveLength(4);
});

it('settles a selection only in its containing scope and clears the previous scope on the next touch', () => {
  render(<><Scope id={1}/><Scope id={2}/></>);
  const sel = window.getSelection()!;
  const first = screen.getByTestId('row-1').firstChild!;
  fireEvent(document, new Event('touchstart'));
  sel.setBaseAndExtent(first, 0, first, 3);
  fireEvent(document, new Event('selectionchange'));
  act(() => vi.advanceTimersByTime(500));
  expect(screen.queryByTestId('sel-1')).toBeNull();
  fireEvent(document, new Event('touchend'));
  act(() => vi.advanceTimersByTime(400));
  expect(screen.getByTestId('sel-1').textContent).toBe('Der');
  expect(screen.queryByTestId('sel-2')).toBeNull();
  const second = screen.getByTestId('row-2').firstChild!;
  sel.setBaseAndExtent(second, 4, second, 7);
  fireEvent(document, new Event('selectionchange'));
  act(() => vi.advanceTimersByTime(400));
  expect(screen.queryByTestId('sel-1')).toBeNull();
  expect(screen.getByTestId('sel-2').textContent).toBe('Zug');
  fireEvent.click(screen.getByTestId('sel-2'));
  expect(sel.isCollapsed).toBe(true);
  expect(screen.queryByTestId('sel-2')).toBeNull();
});
