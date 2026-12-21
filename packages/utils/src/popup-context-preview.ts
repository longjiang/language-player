export interface PopupContextRange { start: number; end: number }

/** Trust a provided source range, or locate a unique whole form without guessing. */
export function popupContextFocus(text: string, surface: string, range?: PopupContextRange | null): PopupContextRange | undefined {
  if (range !== undefined) return range && Number.isInteger(range.start) && Number.isInteger(range.end)
    && range.start >= 0 && range.end <= text.length && range.start < range.end ? range : undefined;
  const target = surface.trim();
  if (!target) return;
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  // Japanese/Chinese generally do not use word-delimiting whitespace.
  const unspaced = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\s]+$/u.test(target);
  const expression = new RegExp(unspaced ? escaped : '(?<![\\p{L}\\p{M}\\p{N}])' + escaped + '(?![\\p{L}\\p{M}\\p{N}])', 'giu');
  const matches = text.matchAll(expression);
  const match = matches.next().value;
  if (match?.index === undefined || !matches.next().done) return;
  return { start: match.index, end: match.index + match[0].length };
}

/** Select two adjacent rendered lines; prefer the preceding line at the end. */
export function popupContextExcerpt(text: string, lines: readonly PopupContextRange[], target?: PopupContextRange): PopupContextRange {
  if (lines.length <= 2) return { start: 0, end: text.length };
  const focused = target ? lines.findIndex(line => line.end > target.start && line.start < target.end) : -1;
  const first = Math.min(Math.max(0, focused), lines.length - 2);
  let { start } = lines[first]!;
  let { end } = lines[first + 1]!;
  while (start < end && /\s/u.test(text[start]!)) start += 1;
  while (end > start && /\s/u.test(text[end - 1]!)) end -= 1;
  return { start, end };
}

/** Convert reported React Native line text to ranges without altering source text. */
export function popupNativeContextLines(text: string, lines: readonly string[]): PopupContextRange[] | undefined {
  let cursor = 0;
  const result: PopupContextRange[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      result.push({ start: cursor, end: cursor });
      continue;
    }
    const start = text.indexOf(trimmed, cursor);
    if (start < 0 || /\S/u.test(text.slice(cursor, start))) return;
    cursor = start + trimmed.length;
    result.push({ start, end: cursor });
  }
  return /\S/u.test(text.slice(cursor)) ? undefined : result;
}
