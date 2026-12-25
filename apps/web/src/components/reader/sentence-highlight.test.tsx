// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { buildSentenceMap } from '@langplayer/utils';
import { SegmentedTranslation, SentenceHighlightBlock } from './sentence-highlight';

vi.mock('@/components/text-action-panels', () => ({
  renderInlineMarkdown: (text: string) => text,
}));

it('colors only the paired translation sentence without painting its background', () => {
  const source = 'Primero dijo esto. Luego dijo aquello.';
  const text = 'First he said this. Then he said that.';
  const map = buildSentenceMap(source, text);
  expect(map?.pairs).toHaveLength(2);
  const view = render(<SegmentedTranslation text={text} map={map} active={1} />);
  const first = screen.getByText('First he said this.');
  const second = screen.getByText('Then he said that.');
  expect(first.className).toBe('');
  expect(second.className).toBe('text-highlight-foreground');
  view.rerender(<SegmentedTranslation text={text} map={map} active={null} />);
  expect(second.className).toBe('');
});

it('advances the matching translation on speech and retains speech precedence while paused and restores hover on close', () => {
  const source = 'Primero dijo esto. Luego dijo aquello.';
  const text = 'First he said this. Then he said that.';
  const view = (speechRange?: { start: number; end: number }) => (
    <SentenceHighlightBlock text={source} translation={text} speechRange={speechRange}>
      {({ map, activeSentence, onTokenHover }) => <>
        <button onMouseEnter={() => onTokenHover({ start: 0, end: 7 })}>Hover first</button>
        <SegmentedTranslation text={text} map={map} active={activeSentence} />
      </>}
    </SentenceHighlightBlock>
  );
  const mounted = render(view({ start: source.indexOf('Luego'), end: source.length }));
  const first = screen.getByText('First he said this.');
  const second = screen.getByText('Then he said that.');
  expect(second.className).toBe('text-highlight-foreground');
  expect(first.className).toBe('');
  fireEvent.mouseEnter(screen.getByText('Hover first'));
  expect(second.className).toBe('text-highlight-foreground');
  expect(first.className).toBe('');
  // Pausing preserves the same source speech range and its paired translation.
  mounted.rerender(view({ start: source.indexOf('Luego'), end: source.length }));
  expect(second.className).toBe('text-highlight-foreground');
  expect(first.className).toBe('');
  // Closing, not pausing, clears the range.
  mounted.rerender(view());
  expect(second.className).toBe('');
  expect(first.className).toBe('text-highlight-foreground');
});
