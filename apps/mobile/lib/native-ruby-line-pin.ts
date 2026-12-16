/**
 * iOS native ruby-paragraph line pin compensation (SPEC-142 Task 11).
 *
 * The JS layout, the measuring text, and the line grid all use
 * `computeRubyLayout().linePitch` (base leading + reading band). iOS's
 * TextKit 2 paragraph view lays its lines out SHORTER than the paragraph
 * style's `minimumLineHeight`/`maximumLineHeight` by `rubyBaseTextOffset`
 * (2px in RubyTextParagraphView.swift), so a requested pin of 39 rendered a
 * line grid of 37 and a requested pin of 41 rendered 39 (verified on the
 * iPad 10 native log: line-grid-tk2).
 *
 * The native view therefore receives `linePitch + 2` on iOS only. Android's
 * `LineHeightSpan` pin already lands on the requested height, so it keeps the
 * raw `linePitch`.
 */
export const IOS_RUBY_LINE_PIN_COMPENSATION = 2;

export function nativeRubyLinePin(platformOs: string, linePitch: number): number {
  return platformOs === 'ios'
    ? linePitch + IOS_RUBY_LINE_PIN_COMPENSATION
    : linePitch;
}
