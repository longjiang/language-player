/**
 * Explicit Han–Han break opportunities for the web token renderer (ADR-0039).
 *
 * Chromium treats a run of adjacent `<ruby>` elements as unbreakable, and the
 * bare punctuation text nodes between runs only give break opportunities
 * after punctuation. Inserting `<wbr/>` only between two Han characters —
 * never next to punctuation — restores normal character-boundary wrapping
 * while leaving kinsoku rules (no break before closing punctuation, no break
 * after opening punctuation) to the browser's native composer.
 */
const HAN_CHAR = /\p{Script=Han}/u;

/** True when a `<wbr/>` may be placed between `left` and `right` text. */
export function canBreakBetweenHan(left: string | undefined, right: string | undefined): boolean {
  if (!left || !right) return false;
  const leftChars = Array.from(left);
  const rightChars = Array.from(right);
  const before = leftChars[leftChars.length - 1];
  const after = rightChars[0];
  return Boolean(before && after && HAN_CHAR.test(before) && HAN_CHAR.test(after));
}
