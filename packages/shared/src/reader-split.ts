/** SPEC-078. The gutter plus its two margins must still occupy eight units. */
export function readerSplitTarget(gap: number) {
  const width = Math.max(8, Math.min(44, gap));
  return { width, margin: (8 - width) / 2 };
}

/** Keyboard and assistive adjustments change the source share in 5% steps. */
export function stepReaderSplit(ratio: number, increase: boolean, min: number, max: number) {
  const next = Math.round(ratio * 100) + (increase ? 5 : -5);
  return Math.max(min, Math.min(max, next / 100));
}
