/** Native paragraphs put the reading slot above the baseline. Keep the
 * internal pitch, but omit the empty first slot beside the action menu. */
export function transcriptSpacing(
  { isRubyMode, readingBand, rubyPull }: { isRubyMode: boolean; readingBand: number; rubyPull: number },
  runs: readonly { reading?: string }[],
) {
  if (!isRubyMode || runs.some(run => run.reading)) return undefined;
  // Redistribute excess leading below the paragraph, keeping the normal
  // ruby gap above the glyphs. Only the unused reading band leaves the row.
  return { marginTop: -readingBand - rubyPull, marginBottom: rubyPull };
}
