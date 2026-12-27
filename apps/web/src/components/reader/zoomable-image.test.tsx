// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ZoomableImage } from './zoomable-image';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('reveals the neighbor during a drag, then commits only after settling', () => {
  const swipe = vi.fn();
  render(<ZoomableImage src="/current.png" alt="Current PDF page" onSwipe={swipe}
    pagePreview={{ canPrev: true, canNext: true, before: '/before.png', after: '/after.png' }} />);
  const lane = screen.getByRole('img', { name: 'Current PDF page' }).parentElement!;
  const frame = lane.parentElement!;
  const animation = { onfinish: null as null | (() => void), cancel: vi.fn() };
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  Object.defineProperty(lane, 'clientWidth', { value: 320 });
  lane.animate = vi.fn().mockReturnValue(animation);
  frame.setPointerCapture = vi.fn();

  const pointer = (type: string, clientX: number) => {
    const event = new Event(type, { bubbles: true });
    Object.assign(event, { pointerId: 1, clientX, clientY: 20, button: 0 });
    fireEvent(frame, event);
  };

  pointer('pointerdown', 180);
  pointer('pointermove', 100);
  expect(lane.style.transform).toBe('translate3d(-80px, 0, 0)');
  expect(lane.querySelector('[aria-hidden="true"] img[src="/after.png"]')).not.toBeNull();
  expect(swipe).not.toHaveBeenCalled();
  pointer('pointerup', 100);
  expect(swipe).not.toHaveBeenCalled();
  // A second rapid flick while the first is settling cannot cancel it.
  pointer('pointerdown', 180);
  pointer('pointermove', 95);
  pointer('pointerup', 95);
  expect(lane.animate).toHaveBeenCalledTimes(1);
  expect(animation.cancel).not.toHaveBeenCalled();
  animation.onfinish?.();
  expect(swipe).toHaveBeenCalledTimes(1);
  expect(swipe).toHaveBeenCalledWith(1);

  swipe.mockClear();
  pointer('pointerdown', 180);
  pointer('pointermove', 95);
  pointer('pointercancel', 95);
  animation.onfinish?.();
  expect(lane.style.transform).toBe('');
  expect(swipe).not.toHaveBeenCalled();
});
