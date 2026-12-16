/**
 * Shared ruby (phonetic reading) line-pitch math — the single source of truth
 * for web and mobile tokenized text (SPEC-142 Task 11, ARCH-030).
 *
 * A line with ruby reserves the reading glyph body plus the target gap ABOVE
 * the base line box, so ruby lines are taller than plain lines. The same pitch
 * is applied to every line of a ruby-mode block — including lines with no
 * reading — so line spacing is uniform across lines, scripts, browsers, and
 * platforms.
 */

/** Target gap (px) between furigana/reading glyphs and the base text. */
export const RUBY_READING_GAP = 2;

/** Reading glyph body in em — ascender + descender of a typical reading font
 *  (~0.97em ascent + ~0.24em descent for SF/Roboto Latin; kana/CJK fonts are
 *  smaller). Used to reserve the reading's FULL glyph height in the line box,
 *  not just its nominal point size. */
export const RUBY_READING_BODY_FACTOR = 1.2;

/** Reading font size as a fraction of the base font size. */
export const RUBY_READING_SIZE_FACTOR = 0.55;

/** Minimum reading font size in px. */
export const RUBY_MIN_READING_SIZE = 8;

export interface RubyLineMetrics {
  /** Base line leading in px (`round(fontSizePx × leading)`). */
  baseLeading: number;
  /** Reading font size in px. */
  readingSize: number;
  /** Full reading band reserved above the base line box, in px. */
  readingBand: number;
  /** Line pitch in ruby mode (`baseLeading + readingBand`), in px. */
  rubyPitch: number;
}

/** Reading font size (px) for a base font size (px). */
export function rubyReadingSize(fontSizePx: number): number {
  return Math.max(RUBY_MIN_READING_SIZE, Math.round(fontSizePx * RUBY_READING_SIZE_FACTOR));
}

/** Full reading band (px) reserved above a base line for a base font size (px). */
export function rubyReadingBand(fontSizePx: number): number {
  return Math.round(rubyReadingSize(fontSizePx) * RUBY_READING_BODY_FACTOR) + RUBY_READING_GAP;
}

/** Base line leading (px) from a base font size and the user's leading ratio. */
export function rubyBaseLeading(fontSizePx: number, leadingRatio: number): number {
  return Math.round(fontSizePx * leadingRatio);
}

/** Line metrics for a base font size (px) and already-rounded base leading. */
export function computeRubyLineMetrics(fontSizePx: number, baseLeading: number): RubyLineMetrics {
  const readingSize = rubyReadingSize(fontSizePx);
  const readingBand = Math.round(readingSize * RUBY_READING_BODY_FACTOR) + RUBY_READING_GAP;
  return { baseLeading, readingSize, readingBand, rubyPitch: baseLeading + readingBand };
}

/**
 * Rendered line pitch (px) for tokenized text at `fontSizePx` with the user's
 * `leadingRatio`. Non-ruby blocks use the rounded base leading only; ruby
 * blocks add the full reading band to every line.
 */
export function rubyLinePitch(fontSizePx: number, leadingRatio: number, ruby: boolean): number {
  const base = rubyBaseLeading(fontSizePx, leadingRatio);
  if (!ruby) return base;
  return computeRubyLineMetrics(fontSizePx, base).rubyPitch;
}
