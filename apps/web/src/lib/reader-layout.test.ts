import { describe, expect, it } from 'vitest';
import {
  READER_DEFAULT_LEADING,
  readerHorizontalPadding,
  readerLeadingPx,
} from './reader-layout';
import {
  l2RenderedFontSizeRem,
  translationFontSizeRem,
} from './reader-text-size';
import { ZOOM_TO_REM } from './text-scale';

describe('reader line-height scaling', () => {
  it('scales the reader line pitch with the user font-size setting', () => {
    const smallestZoom = 0;
    const largestZoom = ZOOM_TO_REM.length - 1;
    const small = readerLeadingPx(smallestZoom, READER_DEFAULT_LEADING);
    const large = readerLeadingPx(largestZoom, READER_DEFAULT_LEADING);
    expect(large).toBeGreaterThan(small);
    expect(large).toBe(
      Math.round(
        16 * ZOOM_TO_REM[largestZoom]! * READER_DEFAULT_LEADING,
      ),
    );
  });

  it('derives horizontal padding from the same scaled leading', () => {
    const zoom = 4;
    const leading = readerLeadingPx(zoom, READER_DEFAULT_LEADING);
    const padding = readerHorizontalPadding(zoom, READER_DEFAULT_LEADING);
    expect(padding.paddingLeft).toBe(leading);
    expect(padding.paddingRight).toBe(leading);
  });

  it('honors a changed user leading ratio', () => {
    expect(readerLeadingPx(4, 2)).toBeGreaterThan(
      readerLeadingPx(4, READER_DEFAULT_LEADING),
    );
  });

  it('scales L2 and translation font sizes with zoom, so unitless leading scales', () => {
    expect(l2RenderedFontSizeRem({ type: 'paragraph' }, 3)).toBeGreaterThan(
      l2RenderedFontSizeRem({ type: 'paragraph' }, 1),
    );
    expect(
      translationFontSizeRem({ type: 'paragraph' }, 3),
    ).toBeGreaterThan(translationFontSizeRem({ type: 'paragraph' }, 1));
  });
});
