// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import type { TextBlock } from '@/lib/parse-markdown';

vi.mock('react-native', () => {
  function element({ children, testID, style }: { children?: React.ReactNode; testID?: string; style?: object }) {
    return React.createElement('div', { 'data-testid': testID, 'data-style': JSON.stringify(style ?? {}) }, children);
  }
  return { View: element, Text: element };
});

import { ReaderListItemLayout, readerListItemMarker } from '../components/reader/ReaderListItemLayout';

const item = (overrides: Partial<TextBlock> = {}): TextBlock => ({
  kind: 'text', type: 'list-item', text: 'Source dialogue', formats: [], ...overrides,
});

const baseProps = {
  marker: '•', depth: 0, source: React.createElement('span', null, 'Source dialogue'), translation: React.createElement('span', null, 'Translation'),
  sideBySide: true, split: 0.6, gap: 24, sourceDirection: 'ltr' as const, translationDirection: 'ltr' as const,
  markerFontSize: 20, markerLineHeight: 32,
};

afterEach(cleanup);

describe('native reader bilingual list rows', () => {
  it('keeps both nested dialogue markers and indentation in the source column', () => {
    render(React.createElement(ReaderListItemLayout, { ...baseProps, depth: 2, marker: '▪', splitHandle: React.createElement('span', null, 'Divider') }));
    const source = screen.getByTestId('reader-list-source');
    const translated = screen.getByTestId('reader-list-translation');
    expect(within(source).getByText('▪')).toBeTruthy();
    expect(within(source).getByText('Source dialogue')).toBeTruthy();
    expect(within(source).queryByText('Translation')).toBeNull();
    expect(within(translated).getByText('Translation')).toBeTruthy();
    expect(source.parentElement).toBe(translated.parentElement);
    expect(source.nextElementSibling?.textContent).toBe('Divider');
    expect(JSON.parse(source.getAttribute('data-style')!)).toEqual({ flex: 0.6 });
    expect(JSON.parse(translated.getAttribute('data-style')!)).toEqual({ flex: 0.4, direction: 'ltr' });
    expect(JSON.parse(source.firstElementChild!.getAttribute('data-style')!)).toMatchObject({ paddingStart: 40 });
  });

  it('stacks translation under the list text on narrow screens and omits it when off', () => {
    const props = { ...baseProps, sideBySide: false };
    const view = render(React.createElement(ReaderListItemLayout, props));
    const source = screen.getByText('Source dialogue');
    const translated = screen.getByText('Translation');
    expect(source.parentElement).toBe(translated.parentElement?.parentElement);
    expect(screen.queryByTestId('reader-list-translation')).toBeNull();
    view.rerender(React.createElement(ReaderListItemLayout, { ...props, translation: null }));
    expect(screen.queryByText('Translation')).toBeNull();
  });

  it('retains RTL direction independently for source and translation', () => {
    render(React.createElement(ReaderListItemLayout, { ...baseProps, sourceDirection: 'rtl', translationDirection: 'ltr' }));
    const source = screen.getByTestId('reader-list-source');
    expect(JSON.parse(source.parentElement!.getAttribute('data-style')!)).toMatchObject({ direction: 'rtl' });
    expect(JSON.parse(screen.getByTestId('reader-list-translation').getAttribute('data-style')!)).toMatchObject({ direction: 'ltr' });
  });

  it('keeps ordered markers and nested bullets unchanged', () => {
    const first = item({ ordered: true, start: 9 });
    const second = item({ ordered: true, start: 9 });
    const nested = item({ listDepth: 1 });
    const blocks = [first, second, nested];
    expect(readerListItemMarker(first, blocks)).toBe('9.');
    expect(readerListItemMarker(second, blocks)).toBe('10.');
    expect(readerListItemMarker(nested, blocks)).toBe('◦');
  });

  it('reuses the list layout and actual marker in both visible and hidden measure rows', () => {
    const source = readFileSync('apps/mobile/components/reader/PaginatedReader.tsx', 'utf8');
    expect(source.match(/<ReaderListItemLayout/g)).toHaveLength(2);
    expect(source.match(/marker=\{readerListItemMarker\(block, allBlocks\)\}/g)).toHaveLength(2);
    expect(source).toContain('sideBySide={translationSideBySide && showTranslation}');
    expect(source).toContain('sideBySide={sideBySide}');
  });
});
