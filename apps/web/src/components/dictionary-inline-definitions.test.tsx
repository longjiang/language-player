// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DictionaryInlineDefinitions } from './dictionary-inline-definitions';

let width: number;
let refresh: (() => void) | undefined;

beforeEach(() => {
  width = 14;
  refresh = undefined;
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { refresh = callback; }
    observe() {}
    disconnect() {}
  });
  const originalStyle = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const style = originalStyle(element, pseudo);
    style.lineHeight = '20px';
    return style;
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
  // JSDOM has no layout engine. Treat each character as one unit and each
  // unbroken row as 20 px; only the dedicated hidden ruler is queried.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const [text, action] = Array.from(this.children).slice(-2);
    const units = (this.querySelector('em')?.textContent?.length ?? 0) + (text?.textContent?.length ?? 0) +
      (action instanceof HTMLElement && action.style.display !== 'none' ? (action.textContent?.length ?? 0) + 1 : 0);
    return { height: Math.ceil(units / width) * 20 } as DOMRect;
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('popup inline definitions', () => {
  it('keeps more than three short entries when they fit in three lines', () => {
    const view = render(<DictionaryInlineDefinitions definitions={['a', 'b', 'c', 'd', 'e']} moreLabel="Show more" lessLabel="Show less" />);
    const row = view.container.firstElementChild?.firstElementChild;
    expect(row?.textContent).toBe('1\u00a0a\u20022\u00a0b\u20023\u00a0c\u20024\u00a0d\u20025\u00a0e');
    expect(Array.from(row?.querySelectorAll('strong') ?? [], node => node.textContent?.trim())).toEqual(['1', '2', '3', '4', '5']);
    expect(view.queryByRole('button')).toBeNull();
  });

  it('counts and displays a localized italic part of speech in the same flow as the meanings', () => {
    const definition = 'a'.repeat(39);
    const view = render(<DictionaryInlineDefinitions definitions={[definition]} partOfSpeech="verbe" moreLabel="Show more" lessLabel="Show less" />);
    const more = view.getByRole('button', { name: 'Show more' });
    const preview = more.parentElement;
    expect(preview?.querySelector('em')?.textContent?.trim()).toBe('verbe');
    expect(preview?.textContent).toMatch(/^verbe\s+a/);
    expect(preview?.textContent).toContain('…');
    fireEvent.click(more);
    expect(view.getByRole('button', { name: 'Show less' }).parentElement?.textContent).toContain(definition);
  });

  it('collapses a single long meaning, reserves the full action label and expands in place', () => {
    const definition = 'abcdefghij '.repeat(10).trimEnd();
    const view = render(<DictionaryInlineDefinitions definitions={[definition]} moreLabel="Afficher plus" lessLabel="Afficher moins" />);
    const more = view.getByRole('button', { name: 'Afficher plus' });
    expect(more.parentElement?.textContent?.length).toBeLessThanOrEqual(3 * width);
    expect(more.parentElement?.textContent).toContain('…');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(more);
    const less = view.getByRole('button', { name: 'Afficher moins' });
    expect(less.getAttribute('aria-expanded')).toBe('true');
    expect(less.parentElement?.textContent).toContain(definition);
    fireEvent.click(less);
    expect(view.getByRole('button', { name: 'Afficher plus' })).toBeTruthy();

    width = 60;
    act(() => { refresh?.(); });
    expect(view.queryByRole('button')).toBeNull();
    expect(view.getByText(definition, { selector: 'div' })).toBeTruthy();
  });
});

it('keeps all seven campo meanings when they fit, but remeasures genuine overflow on resize', () => {
  const definitions = ['countryside, country', 'field (large open area)',
    'pitch, (US) field (field on which soccer, rugby or field hockey is played)',
    'course', 'field (domain of knowledge or practice)', 'camp', 'field'];
  width = 80;
  const view = render(<DictionaryInlineDefinitions definitions={definitions} partOfSpeech="noun" moreLabel="Show more" lessLabel="Show less" />);
  const visible = view.container.firstElementChild?.firstElementChild;
  expect(visible?.textContent).toContain('7\u00a0field');
  expect(view.queryByRole('button')).toBeNull();
  width = 40;
  act(() => { refresh?.(); });
  const more = view.getByRole('button', { name: 'Show more' });
  expect(more.parentElement?.textContent?.length).toBeLessThanOrEqual(3 * width);
  expect(more.parentElement?.className).toContain('line-clamp-3');
  fireEvent.click(more);
  expect(view.getByRole('button', { name: 'Show less' }).parentElement?.textContent).toContain('7\u00a0field');
});

it('clips a genuinely overlong multi-meaning verb such as pasar, keeping the inline action and every meaning accessible', () => {
  const definitions = ['to pass, to hand, to slip', 'to happen',
    'to pass, to get past, to go past, to go by, to go over, to get through',
    'to spend time', 'to enter a room', 'to go too far, exaggerate',
    ...Array.from({ length: 15 }, (_, i) => `Additional meaning ${i + 7}`)];
  width = 80;
  const view = render(<DictionaryInlineDefinitions definitions={definitions} partOfSpeech="verb"
    moreLabel="Show more" lessLabel="Show less" />);
  const more = view.getByRole('button', { name: 'Show more' });
  expect(more.parentElement?.textContent?.length).toBeLessThanOrEqual(3 * width);
  expect(more.parentElement?.textContent).not.toContain('Additional meaning 21');
  fireEvent.click(more);
  expect(view.getByRole('button', { name: 'Show less' }).parentElement?.textContent).toContain('Additional meaning 21');
  fireEvent.click(view.getByRole('button', { name: 'Show less' }));
  expect(view.getByRole('button', { name: 'Show more' })).toBeTruthy();
});
