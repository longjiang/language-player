// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { semanticColorsForMobile } from '@langplayer/shared';

const theme = vi.hoisted(() => ({ mode: 'light' as 'light' | 'dark' }));
vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: theme.mode }) }));
vi.mock('lucide-react-native', () => ({
  Bookmark: ({ color, fill, size }: { color: string; fill: string; size: number }) =>
    <svg data-testid="bookmark" stroke={color} fill={fill} width={size} />,
}));

import { SavedWordBookmark } from '../components/dictionary/SavedWordBookmark';

afterEach(() => { cleanup(); theme.mode = 'light'; });

describe('native vocabulary SVG fill in both themes', () => {
  for (const mode of ['light', 'dark'] as const) {
    for (const tone of ['foreground', 'secondaryForeground', 'mutedForeground'] as const) {
      it(`uses explicit none or the actual ${tone} stroke in ${mode} theme`, () => {
        theme.mode = mode;
        const color = semanticColorsForMobile(mode)[tone];
        const view = render(<SavedWordBookmark saved={false} tone={tone} size={16} />);
        const glyph = view.getByTestId('bookmark');
        expect(glyph.getAttribute('stroke')).toBe(color);
        // Native Svg treats omitted fill differently from literal "none".
        expect(glyph.getAttribute('fill')).toBe('none');
        view.rerender(<SavedWordBookmark saved tone={tone} size={16} />);
        expect(glyph.getAttribute('stroke')).toBe(color);
        expect(glyph.getAttribute('fill')).toBe(color);
      });
    }
  }

  it('recomputes the solid icon when theme mode changes without remount', () => {
    const view = render(<SavedWordBookmark saved size={20} />);
    const glyph = view.getByTestId('bookmark');
    expect(glyph.getAttribute('fill')).toBe(semanticColorsForMobile('light').foreground);
    theme.mode = 'dark';
    view.rerender(<SavedWordBookmark saved size={20} />);
    expect(glyph.getAttribute('fill')).toBe(semanticColorsForMobile('dark').foreground);
    expect(glyph.getAttribute('fill')).not.toBe(semanticColorsForMobile('light').foreground);
    view.rerender(<SavedWordBookmark saved={false} size={20} />);
    expect(glyph.getAttribute('fill')).toBe('none');
  });
});
