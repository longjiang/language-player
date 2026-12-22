// @vitest-environment jsdom
import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PopupContextPreview } from './popup-context-preview';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/hooks/use-glyph-lang', () => ({ useGlyphLang: () => 'es' }));

const previousMeasurement = Range.prototype.getBoundingClientRect;
beforeEach(() => {
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true, value: function(this: Range) {
      return { top: Math.floor(this.startOffset / 10) * 20 };
    },
  });
});
afterEach(() => {
  if (previousMeasurement) Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: previousMeasurement });
  else Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect');
});

it('adds both truncation markers and hides the full translation until expanded', () => {
  const source = '01234567890123456789captando__abcdefghijklmnopqrstuvwxyz';
  const result = render(<PopupContextPreview source={source} surface="captando" target={{start:20,end:28}} l2Code="es"
    translation="Translation of the full sentence." wrapSource={node => node}>
    {(snippet, start) => <span data-testid="excerpt" data-start={start}>{snippet}</span>}
  </PopupContextPreview>);
  expect(result.getByTestId('excerpt').textContent).toBe('…captando__abcdefghij…');
  expect(result.getByTestId('excerpt').getAttribute('data-start')).toBe('19');
  expect(result.queryByText('Translation of the full sentence.')).toBeNull();
  fireEvent.click(result.getByRole('button', { name: 'action.show_more' }));
  expect(result.getByTestId('excerpt').textContent).toBe(source);
  expect(result.getAllByText('Translation of the full sentence.').some(node => node.getAttribute('aria-hidden') !== 'true')).toBe(true);
});

it('does not suppress a short, fully displayed context translation', () => {
  const result = render(<PopupContextPreview source="Ya veo." surface="veo" l2Code="es"
    translation="I see." wrapSource={node => node}>
    {snippet => <span data-testid="excerpt">{snippet}</span>}
  </PopupContextPreview>);
  expect(result.getByTestId('excerpt').textContent).toBe('Ya veo.');
  expect(result.getAllByText('I see.').some(node => node.getAttribute('aria-hidden') !== 'true')).toBe(true);
});
