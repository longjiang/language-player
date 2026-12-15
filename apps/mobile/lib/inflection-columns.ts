/**
 * Split an inflection table group into balanced, column-major columns.
 *
 * The web table uses CSS columns at Tailwind's sm breakpoint, which fills
 * the first column before the second. Mobile does the same when the window
 * is wide enough, and keeps one column for phones and single-row groups.
 */
export function splitInflectionColumns<T>(rows: readonly T[], twoColumns: boolean): T[][] {
  if (!twoColumns || rows.length <= 1) return [rows.slice()];
  const splitAt = Math.ceil(rows.length / 2);
  return [rows.slice(0, splitAt), rows.slice(splitAt)];
}
