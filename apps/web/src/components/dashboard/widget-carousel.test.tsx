// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const state = vi.hoisted(() => ({ direction: 'ltr' as 'ltr' | 'rtl' }));

vi.mock('@/providers/language-provider', () => ({
  useLanguage: () => ({
    l1: { code: 'en', direction: state.direction },
    l2: { code: 'es' },
  }),
}));

vi.mock('@/hooks/use-t', () => ({
  useT: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}));

import { WidgetCarousel, resetDashboardCarouselMemory } from './widget-carousel';

function Harness({ count, perPage = 2 }: { count: number; perPage?: number }) {
  return (
    <WidgetCarousel
      items={Array.from({ length: count }, (_, index) => `item-${index + 1}`)}
      stateKey="test-carousel:es"
      ariaLabel="Test Widget"
      itemsPerPage={perPage}
      renderPage={(items) => (
        <div data-testid="page">{items.join(',')}</div>
      )}
    />
  );
}

beforeEach(() => {
  state.direction = 'ltr';
  resetDashboardCarouselMemory();
});

afterEach(cleanup);

function drag(
  target: Element,
  from: [number, number],
  to: [number, number],
) {
  const fire = (type: string, [x, y]: [number, number]) => {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 0,
    });
    Object.defineProperty(event, 'pointerType', { value: 'touch' });
    fireEvent(target, event);
  };
  fire('pointerdown', from);
  fire('pointerup', to);
}

describe('WidgetCarousel (SPEC-146)', () => {
  it('renders no dead controls when every item fits on one page', () => {
    render(<Harness count={2} perPage={3} />);
    expect(screen.getByTestId('page').textContent).toBe('item-1,item-2');
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('pages without looping, disables at both ends and announces the page', () => {
    render(<Harness count={5} perPage={2} />);
    const prev = () => screen.getByRole('button', { name: /dashboard\.carousel_previous/ });
    const next = () => screen.getByRole('button', { name: /dashboard\.carousel_next/ });

    expect(screen.getByTestId('page').textContent).toBe('item-1,item-2');
    expect((prev() as HTMLButtonElement).disabled).toBe(true);
    expect((next() as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole('status').textContent).toContain('"current":1');
    expect(screen.getByRole('status').textContent).toContain('"total":3');
    // Previous/Next labels mean direction, not literal left/right.
    expect(prev().getAttribute('aria-label')).toContain('dashboard.carousel_previous');
    expect(prev().getAttribute('aria-label')).toContain('Test Widget');
    expect(next().getAttribute('aria-label')).toContain('dashboard.carousel_next');
    expect(next().getAttribute('aria-label')).toContain('Test Widget');

    fireEvent.click(next());
    expect(screen.getByTestId('page').textContent).toBe('item-3,item-4');
    expect((prev() as HTMLButtonElement).disabled).toBe(false);
    expect((next() as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole('status').textContent).toContain('"current":2');

    fireEvent.click(next());
    expect(screen.getByTestId('page').textContent).toBe('item-5');
    expect((next() as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(next());
    expect(screen.getByTestId('page').textContent).toBe('item-5');

    fireEvent.click(prev());
    expect(screen.getByTestId('page').textContent).toBe('item-3,item-4');
  });

  it('clamps the current page when returned content is shorter and preserves page across remount', () => {
    const { rerender, unmount } = render(<Harness count={5} perPage={2} />);
    fireEvent.click(screen.getByRole('button', { name: /dashboard\.carousel_next/ }));
    fireEvent.click(screen.getByRole('button', { name: /dashboard\.carousel_next/ }));
    expect(screen.getByTestId('page').textContent).toBe('item-5');

    rerender(<Harness count={3} perPage={2} />);
    // No page 3 remains: clamp to the last page (page 2).
    expect(screen.getByTestId('page').textContent).toBe('item-3');
    expect(screen.getByRole('status').textContent).toContain('"current":2');
    expect(screen.getByRole('status').textContent).toContain('"total":2');

    unmount();
    render(<Harness count={5} perPage={2} />);
    expect(screen.getByTestId('page').textContent).toBe('item-3,item-4');
  });

  it('starts on page one for a different language state key', () => {
    const { rerender } = render(<Harness count={5} perPage={2} />);
    fireEvent.click(screen.getByRole('button', { name: /dashboard\.carousel_next/ }));
    expect(screen.getByTestId('page').textContent).toBe('item-3,item-4');
    rerender(
      <WidgetCarousel
        items={['a', 'b', 'c', 'd', 'e']}
        stateKey="test-carousel:fr"
        ariaLabel="Test Widget"
        itemsPerPage={2}
        renderPage={(items) => <div data-testid="page">{items.join(',')}</div>}
      />,
    );
    expect(screen.getByTestId('page').textContent).toBe('a,b');
  });

  it('swipes in LTR and mirrors swipe/arrow direction in RTL', () => {
    const { unmount } = render(<Harness count={5} perPage={2} />);
    const viewport = screen.getByTestId('page').parentElement!;
    drag(viewport, [200, 20], [100, 22]);
    expect(screen.getByTestId('page').textContent).toBe('item-3,item-4');
    unmount();

    resetDashboardCarouselMemory();
    state.direction = 'rtl';
    render(<Harness count={5} perPage={2} />);
    const rtlViewport = screen.getByTestId('page').parentElement!;
    // A rightward swipe reveals the next page in RTL.
    drag(rtlViewport, [100, 20], [200, 20]);
    expect(screen.getByTestId('page').textContent).toBe('item-3,item-4');
    expect(screen.getByRole('button', { name: /dashboard\.carousel_previous/ }).className)
      .toContain('start-1');
    expect(screen.getByRole('button', { name: /dashboard\.carousel_next/ }).className)
      .toContain('end-1');
    expect(screen.getByRole('button', { name: /dashboard\.carousel_next/ }).querySelector('svg')?.getAttribute('class'))
      .toContain('rtl:rotate-180');
  });

  it('suppresses the click that ends a drag but still allows ordinary clicks', () => {
    const onClick = vi.fn();
    render(
      <WidgetCarousel
        items={['a', 'b', 'c', 'd']}
        stateKey="click-test:es"
        ariaLabel="Click Widget"
        itemsPerPage={2}
        renderPage={(items) => (
          <div data-testid="page">
            {items.map((item) => (
              <button key={item} type="button" onClick={() => onClick(item)}>{item}</button>
            ))}
          </div>
        )}
      />,
    );
    const viewport = screen.getByTestId('page').parentElement!;
    drag(viewport, [200, 20], [110, 20]);
    // The drag already advanced to page 2; the click the browser synthesizes
    // over the same spot must not activate the new page's item.
    fireEvent.click(screen.getByRole('button', { name: 'c' }));
    expect(onClick).not.toHaveBeenCalled();

    drag(viewport, [100, 20], [100, 20]);
    fireEvent.click(screen.getByRole('button', { name: 'c' }));
    expect(onClick).toHaveBeenCalledWith('c');
  });
});
