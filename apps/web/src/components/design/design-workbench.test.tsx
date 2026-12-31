// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DESIGN_WORKBENCH_SECTIONS, VISUAL_STATE_PAIRS } from '@langplayer/shared';
import { DesignWorkbench } from './design-workbench';

const theme = vi.hoisted(() => ({ resolvedTheme: 'dark', setTheme: vi.fn(), updateDisplay: vi.fn() }));
vi.mock('next-themes', () => ({ useTheme: () => theme }));
vi.mock('@/providers/settings-provider', () => ({ useSettingsContext: () => theme }));
vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/components/note-popup', () => ({ NoteBadge: () => null }));
vi.mock('./dashboard-gallery', () => ({ DashboardGallery: () => <h2 id="design-dashboard" /> }));
vi.mock('./text-states-section', () => ({ TextStatesSection: () => <h2 id="design-text-states" /> }));

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  theme.resolvedTheme = 'dark';
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('Design Workbench', () => {
  it('links to the dashboard and all shared sections in order', () => {
    render(<DesignWorkbench />);
    const links = within(screen.getByRole('navigation')).getAllByRole('link');
    expect(links.map(link => link.getAttribute('href'))).toEqual(
      DESIGN_WORKBENCH_SECTIONS.map(id => '#design-' + id),
    );
    expect(links[0]?.getAttribute('aria-current')).toBe('location');
    expect(links.map(link => link.textContent)).toEqual([
      'title.dashboard', 'label.color', 'label.text_states', 'label.typography', 'label.controls',
    ]);
    for (const link of links) expect(document.querySelector(link.getAttribute('href')!)?.tagName).toBe('H2');
  });

  it('tracks a scrolled section even when its first control takes focus', () => {
    render(<DesignWorkbench />);
    const heading = screen.getByRole('heading', { level: 2, name: 'label.controls' });
    const rect = heading.getBoundingClientRect();
    vi.spyOn(heading, 'getBoundingClientRect').mockReturnValue({ ...rect, top: 168, height: 28 });
    fireEvent.scroll(window);
    const current = within(screen.getByRole('navigation')).getByRole('link', { current: 'location' });
    expect(current.textContent).toBe('label.controls');
  });

  it('updates both theme sources and recalculates every web contrast pair', () => {
    const view = render(<DesignWorkbench />);
    const toggle = screen.getByRole('switch', { name: 'label.theme' });
    const color = screen.getByRole('region', { name: 'label.color' });
    const initialRatios = color.textContent;
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    expect(theme.updateDisplay).toHaveBeenCalledWith({ theme: 'light' });
    expect(theme.setTheme).toHaveBeenCalledWith('light');
    theme.resolvedTheme = 'light';
    view.rerender(<DesignWorkbench />);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(color.textContent).not.toBe(initialRatios);
    expect(within(color).getAllByRole('img', { name: 'label.passed' })).toHaveLength(
      VISUAL_STATE_PAIRS.filter(pair => pair.platform === 'web').length,
    );
  });

  it('isolates both working palettes from each other and from the app theme', () => {
    render(<DesignWorkbench />);
    const light = screen.getByRole('region', { name: 'setting.light' });
    const dark = screen.getByRole('region', { name: 'setting.dark' });
    expect([light.dataset.webTheme, dark.dataset.webTheme]).toEqual(['light', 'dark']);
    const preview = within(light);
    const input = preview.getByRole('textbox') as HTMLInputElement;
    const toggle = preview.getByRole('switch');
    fireEvent.change(input, { target: { value: '字幕' } });
    fireEvent.click(preview.getByRole('button', { name: 'filter.kids' }));
    fireEvent.click(toggle);
    expect(input.value).toBe('字幕');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(preview.getByRole('button', { pressed: true }).textContent).toBe('filter.kids');
    expect(within(dark).getByRole('button', { pressed: true }).textContent).toBe('filter.all');
    expect((within(dark).getByRole('textbox') as HTMLInputElement).value).toBe('');
    expect(within(dark).getByRole('switch').getAttribute('aria-checked')).toBe('false');
    fireEvent.click(preview.getByRole('button', { name: 'action.clear' }));
    expect(input.value).toBe('');
    fireEvent.click(preview.getByRole('button', { name: 'action.reset' }));
    expect(preview.getByRole('button', { pressed: true }).textContent).toBe('filter.all');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(theme.updateDisplay).not.toHaveBeenCalled();
    expect(theme.setTheme).not.toHaveBeenCalled();
  });

  it('keeps live control demonstrations independent of learner preferences', () => {
    render(<DesignWorkbench />);
    const controls = within(screen.getByRole('region', { name: 'label.controls' }));
    const learning = controls.getByRole('button', { name: 'title.i_learning' });
    expect(learning.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(learning);
    expect(learning.getAttribute('aria-pressed')).toBe('true');
    expect(controls.getByRole('button', { name: 'title.i_speak' }).getAttribute('aria-pressed')).toBe('false');
    const inputs = controls.getAllByRole('textbox') as HTMLInputElement[];
    const input = inputs.at(-2)!;
    const disabled = inputs.at(-1)!;
    expect(disabled.disabled).toBe(true);
    fireEvent.change(input, { target: { value: '字幕' } });
    expect(input.value).toBe('字幕');
    fireEvent.click(controls.getByRole('button', { name: 'action.clear' }));
    expect(input.value).toBe('');
    const toggle = controls.getAllByRole('switch', { name: 'label.sample' })[0]!;
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(theme.updateDisplay).not.toHaveBeenCalled();
  });
});
