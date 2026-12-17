import type { NoteListItem } from '@langplayer/shared';
import { stripMarkdown } from '@langplayer/utils';

/** Recent notes whose bodies are fetched for excerpts (three carousel pages). */
export const NOTE_PREVIEW_LIMIT = 6;

/** Plain-text cap; CSS `truncate` still keeps the rendered row single-line. */
export const NOTE_EXCERPT_CHARS = 160;

export interface NotePreview {
  id: number;
  title: string;
  excerpt: string;
}

/**
 * Newest first — the same order as the Notes reader's list
 * (`created_on` descending, ISO timestamps).
 */
export function sortNotesNewestFirst<T extends Pick<NoteListItem, 'created_on'>>(
  notes: readonly T[],
): T[] {
  return [...notes].sort((a, b) =>
    (b.created_on ?? '').localeCompare(a.created_on ?? ''),
  );
}

/**
 * One-line plain-text excerpt for a note body: markdown syntax, list markers
 * and all whitespace/newlines collapse to single spaces, and very long text is
 * capped for the compact row (CSS `truncate` enforces the single line).
 */
export function noteExcerpt(
  text: string | null | undefined,
  maxChars = NOTE_EXCERPT_CHARS,
): string {
  if (!text) return '';
  // Drop list markers on their original lines, before stripMarkdown collapses
  // line breaks to spaces (at that point `^` would only match the whole body).
  const withoutListMarkers = text.replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '');
  const plain = stripMarkdown(withoutListMarkers)
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return '';
  if (plain.length <= maxChars) return plain;
  return `${plain.slice(0, maxChars).trimEnd()}…`;
}

/** Build the widget-row shape from a list item plus its (optional) detail body. */
export function toNotePreview(
  note: Pick<NoteListItem, 'id' | 'title'>,
  text: string | null | undefined,
): NotePreview {
  return {
    id: note.id,
    title: note.title ?? '',
    excerpt: noteExcerpt(text),
  };
}
