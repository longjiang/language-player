import { sentenceContaining, type SubtitleContext } from "./sentence";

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

/** Remove one edge token when the decorated excerpt actually wraps to a third
 * line. Never cut the measured focused word/phrase; preserve source offsets. */
export function popupContextShrinkOverflow(text: string, range: PopupContextRange, focus?: PopupContextRange): PopupContextRange {
  if (focus && (focus.end <= range.start || focus.start >= range.end)) focus = undefined;
  const protectedStart = focus ? Math.max(range.start, focus.start) : range.start;
  const protectedEnd = focus ? Math.min(range.end, focus.end) : range.start + (Array.from(text.slice(range.start, range.end))[0]?.length ?? 1);
  const before = Math.max(0, protectedStart - range.start);
  const after = Math.max(0, range.end - protectedEnd);
  if (!before && !after) return range;

  const trimEnd = () => {
    const tail = text.slice(protectedEnd, range.end);
    if (!tail) return range;
    const trailingWord = /\s+\S+\s*$/u.exec(tail);
    const last = Array.from(tail.trimEnd()).at(-1);
    // Drop a complete edge word in spaced writing systems, one codepoint in
    // unspaced scripts (or an edge fragment already clipped by line wrapping).
    const newEnd = trailingWord && !/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]+$/u.test(trailingWord[0].trim())
      ? protectedEnd + trailingWord.index
      : last ? protectedEnd + tail.trimEnd().length - last.length : protectedEnd;
    return { start: range.start, end: Math.max(protectedEnd, newEnd) };
  };
  const trimStart = () => {
    const head = text.slice(range.start, protectedStart);
    if (!head) return range;
    const leadingWord = /^\s*\S+\s+/u.exec(head);
    const first = Array.from(head.trimStart())[0];
    const newStart = leadingWord && !/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]+$/u.test(leadingWord[0].trim())
      ? range.start + leadingWord[0].length
      : first ? protectedStart - head.trimStart().length + first.length : protectedStart;
    return { start: Math.min(protectedStart, newStart), end: range.end };
  };
  return after && after >= before ? trimEnd() : trimStart();
}

/** Resolve an explicit selection against the source block and its immediate
 * sentence. Verify the actual occurrence even when a phrase is repeated. */
export function popupSelectionContext(text: string, surface: string, sourceOffset: number | null | undefined, locale: string, subtitleContext?: SubtitleContext): { text:string; range?: PopupContextRange } {
  const validOffset = sourceOffset != null && sourceOffset >= 0 && text.slice(sourceOffset, sourceOffset+surface.length) === surface;
  const source = validOffset ? {start:sourceOffset!,end:sourceOffset!+surface.length} : popupContextFocus(text,surface);
  if (!source) return {text};
  const sentence = sentenceContaining(text,source.start,locale,subtitleContext);
  const sentenceStart = text.lastIndexOf(sentence,source.start);
  if (!subtitleContext && sentenceStart >= 0 && sentenceStart+sentence.length >= source.end) {
    const range = {start:source.start-sentenceStart,end:source.end-sentenceStart};
    if (sentence.slice(range.start,range.end) === text.slice(source.start,source.end)) return {text:sentence,range};
  }
  const range = popupContextFocus(sentence,surface);
  return range ? {text:sentence,range} : {text,range:source};
}
