/**
 * Bold emphasis inside authored L2 text (SPEC-095, lesson C ➎/➏).
 *
 * The workbook sets its key phrases a size up — `那/就/那就……吧` in the ➎ usage notes. The
 * content marks those spans with `**…**` because that is the one notation an author already
 * knows, and this module turns it into the two things `TokenizedText` needs: the clean text
 * to tokenize, and the character ranges to style.
 *
 * **The ranges are offsets into the returned text**, which is what `TokenizedText`'s
 * `formats` prop expects — they must line up with the tokens after the markers are stripped,
 * exactly as `{{bN}}` blank markers do. Emitting ranges against the marked-up source would
 * bold the wrong characters and drift further with every marker.
 *
 * The style is applied per token by `TokenizedText`, so an emphasized word stays tappable
 * for the dictionary; splitting the text into styled fragments instead would re-tokenize
 * every fragment and break sentence context (SPEC-095 § Why not a wrapper component).
 */
import type { FormatRange } from '@langplayer/shared';

/** Text with its emphasis markers removed, plus the bold ranges in that text. */
export interface EmphasizedText {
  text: string;
  formats: FormatRange[];
}

const MARKER = '**';

/**
 * Parse `**…**` spans out of a string.
 *
 * Only **paired** markers are emphasis: an unpaired `**` is left in the text as literal
 * characters, because dropping it would silently delete what the author typed and no
 * caller could tell. An empty pair (`****`) is dropped without making a range.
 */
export function emphasisRanges(marked: string): EmphasizedText {
  if (!marked) return { text: '', formats: [] };

  const text: string[] = [];
  const formats: FormatRange[] = [];
  let index = 0;
  let openAt: number | null = null;

  while (index < marked.length) {
    if (marked.startsWith(MARKER, index)) {
      if (openAt === null) {
        openAt = text.length;
      } else {
        if (text.length > openAt) {
          formats.push({ type: 'bold', start: openAt, end: text.length });
        }
        openAt = null;
      }
      index += MARKER.length;
      continue;
    }
    text.push(marked[index]!);
    index += 1;
  }

  // An unpaired marker is not emphasis, so it is put back where the author typed it. Every
  // range recorded above ends at or before that position, because a range is only created
  // by a closing marker and this one never closed — so the splice cannot move a range.
  if (openAt !== null) text.splice(openAt, 0, MARKER);

  return { text: text.join(''), formats };
}

/** The text without its emphasis markers, when the ranges are not needed. */
export function stripEmphasis(marked: string): string {
  return emphasisRanges(marked).text;
}
