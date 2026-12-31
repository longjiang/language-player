// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DOCS } from '@langplayer/shared';
import { MarkdownText } from '../components/MarkdownText';
import { DocLabel } from '../components/docs/DocLabel';

const h = React.createElement;
const platform = vi.hoisted(() => ({ OS: 'ios' }));
vi.mock('react-native', () => ({
  Platform: platform,
  useWindowDimensions: () => ({ width: 390 }),
  View: ({ children }: any) => h('span', {}, children),
  Text: ({ children, onPress }: any) => h('span', { onClick: onPress }, children),
}));
vi.mock('@/lib/saved-source-navigation', () => ({}));
vi.mock('@/lib/reader-assets', () => ({}));
vi.mock('@/components/dictionary/ExplanationLookupContext', () => ({}));
vi.mock('@/hooks/use-palette', () => ({ usePalette: () => ({ foreground: 'currentColor' }) }));
vi.mock('expo-symbols', () => ({
  SymbolView: ({ name }: any) => h('i', { 'data-symbol': name }),
}));
vi.mock('lucide-react-native', async () => {
  const icons = await import('lucide-react');
  return { ...icons, ChartNoAxesColumn: icons.BarChart2 };
});

afterEach(cleanup);
it.each(['ios', 'android'])('renders embedded help with %s menu artwork and local article links', os => {
  platform.OS = os;
  const onOpenLink = vi.fn();
  const article = (path: string) => h(MarkdownText, {
    children: DOCS.find(doc => doc.path === path)!.content,
    renderLabel: text => h(DocLabel, { text }),
    onOpenLink,
  });
  const { container, getByText, getAllByText, rerender } = render(article('getting-started'));
  expect(getAllByText('1.')).toHaveLength(2);
  fireEvent.click(getByText('Explore'));
  expect(onOpenLink).toHaveBeenCalledWith('/docs/media/explore');
  rerender(article('vocab/learning-path'));
  expect(container.querySelector('[data-symbol="map"]') !== null).toBe(os === 'ios');
  expect(container.querySelector('.lucide-menu')).toBeTruthy();
  expect(container.textContent).toContain('HSK 2025');
  for (const doc of DOCS.filter(d => d.path !== 'privacy-policy')) {
    rerender(article(doc.path));
    expect(container.textContent, doc.path).not.toMatch(/\{[@$]/);
  }
});
