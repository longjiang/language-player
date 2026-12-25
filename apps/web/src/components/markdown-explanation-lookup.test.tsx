// @vitest-environment jsdom
import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { MarkdownExplanation } from './markdown-explanation';
import { ExplanationLookupContext } from './explanation-lookup-context';

vi.mock('@/hooks/use-t', () => ({ useT: () => (key: string) => key }));
vi.mock('@/components/tokenized-text', () => ({
  TokenizedText: ({ text, onWordLookup }: { text: string; onWordLookup?: (token: { text: string; lemmas: [] }) => void }) =>
    <button onClick={() => onWordLookup?.({ text, lemmas: [] })}>{text}</button>,
}));

it('routes backticked explanation words to the surrounding popup', () => {
  const lookup = vi.fn();
  const result = render(<ExplanationLookupContext.Provider value={lookup}>
    <MarkdownExplanation text={'The noun is `vela`.'} l2Code="es" />
  </ExplanationLookupContext.Provider>);
  fireEvent.click(result.getByRole('button', { name: 'vela' }));
  expect(lookup).toHaveBeenCalledWith({ text: 'vela', lemmas: [] }, 'vela');
});
