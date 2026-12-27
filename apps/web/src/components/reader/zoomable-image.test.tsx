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

it.each([true, false])('consumes trackpad pan only while zoomed (fitFrame=%s)', (fitFrame) => {
  const outerWheel = vi.fn();
  const swipe = vi.fn();
  const clearSelection = vi.fn();
  render(<div onWheel={outerWheel}><ZoomableImage src="/current.png" alt="Original"
    fitFrame={fitFrame} onSwipe={swipe} clearImageSelection={clearSelection} /></div>);
  const image = screen.getByRole('img', { name: 'Original' });
  const frame = image.parentElement!.parentElement!;
  Object.defineProperties(frame, {
    clientWidth: { value: 320 }, clientHeight: { value: 240 },
  });
  Object.defineProperties(image, {
    clientWidth: { value: 320 }, clientHeight: { value: 240 },
    naturalWidth: { value: 640 }, naturalHeight: { value: 480 },
  });
  const wheel = (init: WheelEventInit) => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
    fireEvent(image, event);
    return event;
  };

  // Fit scale preserves ordinary scrolling and doesn't alter the page.
  expect(wheel({ deltaX: 30, deltaY: 50 }).defaultPrevented).toBe(false);
  expect(outerWheel).toHaveBeenCalledTimes(1);
  expect(image.style.transform).toBe('translate(0px, 0px) scale(1)');
  outerWheel.mockClear();

  // Ctrl+wheel still zooms; a plain wheel pans the raster in both axes.
  expect(wheel({ ctrlKey: true, deltaY: -100 }).defaultPrevented).toBe(true);
  expect(image.style.transform).toBe('translate(0px, 0px) scale(2)');
  expect(wheel({ deltaX: 20, deltaY: 35 }).defaultPrevented).toBe(true);
  expect(image.style.transform).toBe('translate(-20px, -35px) scale(2)');
  expect(wheel({ deltaX: -5, deltaY: -10 }).defaultPrevented).toBe(true);
  expect(image.style.transform).toBe('translate(-15px, -25px) scale(2)');

  // Even at a bound the wheel gesture must not leak to the surrounding page.
  expect(wheel({ deltaX: 999, deltaY: 999 }).defaultPrevented).toBe(true);
  expect(image.style.transform).toBe('translate(-160px, -120px) scale(2)');
  expect(wheel({ deltaX: 999, deltaY: 999 }).defaultPrevented).toBe(true);
  expect(image.style.transform).toBe('translate(-160px, -120px) scale(2)');
  expect(outerWheel).not.toHaveBeenCalled();
  expect(swipe).not.toHaveBeenCalled();
  expect(clearSelection).toHaveBeenCalled();

  // Pinching back to fit releases the wheel again.
  wheel({ ctrlKey: true, deltaY: 100 });
  expect(image.style.transform).toBe('translate(0px, 0px) scale(1)');
  expect(wheel({ deltaY: 50 }).defaultPrevented).toBe(false);
  expect(outerWheel).toHaveBeenCalledTimes(1);
});

it('pans only inside the actual fitted portrait page and normalizes line-wheel input', () => {
  render(<ZoomableImage src="/portrait.png" alt="Portrait page" fitFrame />);
  const image = screen.getByRole('img', { name: 'Portrait page' });
  const frame = image.parentElement!.parentElement!;
  Object.defineProperties(frame, {
    clientWidth: { value: 320 }, clientHeight: { value: 240 },
  });
  Object.defineProperties(image, {
    clientWidth: { value: 320 }, clientHeight: { value: 240 },
    naturalWidth: { value: 200 }, naturalHeight: { value: 300 },
  });
  fireEvent.wheel(image, { ctrlKey: true, deltaY: -100 });
  fireEvent.wheel(image, { deltaX: 10, deltaY: 2, deltaMode: WheelEvent.DOM_DELTA_LINE });
  // 160×240 fitted, 320×480 zoomed: only vertical movement is possible.
  expect(image.style.transform).toBe('translate(0px, -32px) scale(2)');
});
