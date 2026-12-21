// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { buildSentenceMap } from '@langplayer/utils';
import { SegmentedTranslation } from './sentence-highlight';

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
