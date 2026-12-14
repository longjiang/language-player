import { expect, it } from 'vitest';
import { transcriptSpacing } from './transcript-spacing';

const layout = { isRubyMode: true, readingBand: 14, rubyPull: 4 };

it('removes only the unused first reading slot at any leading', () => {
  for (const rubyPull of [0, 4, 7]) {
    const spacing = transcriptSpacing({ ...layout, rubyPull }, [{}])!;
    expect(spacing.marginTop + spacing.marginBottom).toBe(-14);
    expect(spacing.marginBottom).toBe(rubyPull);
    expect(transcriptSpacing({ ...layout, rubyPull }, [])).toEqual(spacing);
  }
});

it('preserves readings anywhere in the paragraph and ordinary text', () => {
  expect(transcriptSpacing(layout, [{}, { reading: 'かな' }])).toBeUndefined();
  expect(transcriptSpacing({ ...layout, isRubyMode: false }, [{}])).toBeUndefined();
});
