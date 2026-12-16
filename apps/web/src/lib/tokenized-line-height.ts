import {
  RUBY_READING_BODY_FACTOR,
  RUBY_READING_GAP,
  RUBY_READING_SIZE_FACTOR,
  isPhoneticsEligible,
  rubyBaseLeading,
  rubyLinePitch,
} from '@langplayer/utils';
import type { TextBlock } from '@/lib/parse-markdown';

/** A per-language phonetics setting value (`false` = off). */
export type PhoneticsDisplay = boolean | 'ruby' | 'word';

/**
 * Whether tokenized lines reserve the ruby reading band (SPEC-142 Task 11).
 *
 * Mirrors the per-token gate in TokenizedText: the `phonetics` prop can
 * suppress phonetics entirely (`false`); otherwise an eligible language in
 * the `ruby` display mode reserves the band for every line (even lines with
 * no readings, so one block keeps one pitch — SPEC-087 § "Uniform lines with
 * readings"). `word` mode replaces text inline and reserves nothing.
 */
export function isRubyTokenizedMode(
  l2Code: string,
  phoneticsShow: PhoneticsDisplay,
  suppressPhonetics = false,
): boolean {
  return !suppressPhonetics && isPhoneticsEligible(l2Code) && phoneticsShow === 'ruby';
}

/** Rendered line height in px for a block at `fontPx`. */
export function tokenizedLineHeightPx(
  fontPx: number,
  leadingRatio: number,
  ruby: boolean,
): number {
  return ruby ? rubyLinePitch(fontPx, leadingRatio, true) : rubyBaseLeading(fontPx, leadingRatio);
}

/**
 * CSS `line-height` for TokenizedText's root style.
 *
 * Non-inherited blocks know their font size (the root sets it in rem), so they
 * get an exact px pitch that matches mobile's `Math.round(fontSize × leading)`
 * and the shared ruby formula. `inheritSize` headings keep the parent's font
 * size/classes; their ruby pitch uses an em-based expression (the reading band
 * ≈ 0.55em × 1.2 + 2px), which scales with the heading and stays within a
 * sub-pixel of the rounded formula.
 */
export function tokenizedLineHeightStyle(
  fontPx: number | null,
  leadingRatio: number,
  ruby: boolean,
): string {
  if (fontPx != null) return `${tokenizedLineHeightPx(fontPx, leadingRatio, ruby)}px`;
  if (!ruby) return String(leadingRatio);
  const bandEm = RUBY_READING_SIZE_FACTOR * RUBY_READING_BODY_FACTOR;
  return `calc(${leadingRatio}em + ${bandEm}em + ${RUBY_READING_GAP}px)`;
}

/**
 * Unitless line-height for a hidden pagination-measure block. Measure mirrors
 * apply the user zoom via CSS `zoom`, which scales both the base font and a
 * unitless line-height; computing the ratio at the zoomed font size therefore
 * lands on the same px pitch as the visible block.
 */
export function measureRubyLineHeightRatio(
  baseFontPx: number,
  textZoom: number,
  leadingRatio: number,
  ruby: boolean,
): number | undefined {
  if (!ruby) return undefined;
  const renderedFontPx = baseFontPx * textZoom;
  return tokenizedLineHeightPx(renderedFontPx, leadingRatio, true) / renderedFontPx;
}

/**
 * Base (unzoomed, uninherited) font px a measure mirror renders at, matching
 * the reader heading classes (`text-2xl`/`text-xl`/`text-lg`/`text-base`).
 */
export function measureBlockBaseFontPx(tb: Pick<TextBlock, 'type' | 'depth'>): number {
  if (tb.type !== 'heading') return 16;
  switch (tb.depth) {
    case 1: return 24;
    case 2: return 20;
    case 3: return 18;
    default: return 16;
  }
}
