/**
 * Pure formatting/data helpers for the mobile dashboard widgets (SPEC-146).
 *
 * These mirror the web widget helpers (`video-badges.tsx`, `level-badge.tsx`,
 * `books-widget.tsx`, `notes-ai-widgets/note-excerpt.ts`) without React Native
 * imports so they can be unit-tested under Node.
 */
import {
  formatDuration,
  getCachedEntries,
  getCachedEntryById,
  lowestEntryLevel,
  stripMarkdown,
} from '@langplayer/utils';
import {
  formatNumericLevel,
  getLevelLabelWithFallback,
  isSameEntryId,
  LANGS_WITH_WORD_FREQ,
  primaryScale,
  type SavedLexicalItemRecord,
} from '@langplayer/shared';

/** Parse numeric seconds or ISO-8601 duration (PT1H23M45S) into seconds. */
export function videoDurationSeconds(
  duration: number | string | null | undefined,
): number | null {
  if (duration == null || duration === '') return null;
  if (typeof duration === 'number') {
    return Number.isFinite(duration) && duration > 0 ? duration : null;
  }
  const iso = String(duration).match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?/);
  if (iso) {
    const total =
      parseInt(iso[1] ?? '0', 10) * 3600
      + parseInt(iso[2] ?? '0', 10) * 60
      + parseFloat(iso[3] ?? '0');
    return Number.isFinite(total) && total > 0 ? total : null;
  }
  const parsed = parseFloat(String(duration));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** Text shown in the duration chip over a video thumbnail. */
export function durationBadgeLabel(
  duration: number | string | null | undefined,
): string | null {
  const seconds = videoDurationSeconds(duration);
  return seconds == null ? null : formatDuration(seconds);
}

/** Level badge label beside the Explore Media / Study Tools title. */
export function dashboardLevelBadge(
  level: number | undefined,
  l2Code: string,
): string | null {
  if (level == null) return null;
  return formatNumericLevel(level, primaryScale(l2Code)).short;
}

/**
 * Compact saved-word badge label: CEFR uses its bare band ("B1"), Chinese
 * always uses the HSK 2025 scale ("HSK 3"), and other scales use their own
 * existing short label ("N4", "6.5").
 */
export function shortLevelLabel(level: number, l2Code: string): string {
  const base = l2Code.split('-')[0]!.toLowerCase();
  if (base === 'zh' || base === 'lzh') {
    const { prefix, label } = getLevelLabelWithFallback(level, 'hsk_2025');
    return `${prefix} ${label}`;
  }
  return getLevelLabelWithFallback(level, primaryScale(l2Code)).label;
}

export interface DashboardWatchHistoryItem {
  id: number;
  youtube_id: string;
  title?: string;
  duration?: number | string;
  date?: string;
  last_position?: number;
  lastPosition?: number;
}

export interface DashboardWatchRow extends DashboardWatchHistoryItem {
  lastPositionSeconds: number;
  progressPct: number | null;
}

/** Progress percentage (0–100) for a continue-watching tile, or null. */
export function watchRow(item: DashboardWatchHistoryItem): DashboardWatchRow {
  const lastPositionSeconds = Math.max(
    0,
    Number(item.last_position ?? item.lastPosition ?? 0) || 0,
  );
  const total = videoDurationSeconds(item.duration);
  const progressPct = total && total > 0
    ? Math.max(0, Math.min(100, Math.round((lastPositionSeconds / total) * 100)))
    : null;
  return { ...item, lastPositionSeconds, progressPct };
}

/** Dedupe, sort newest-first and cap the watch-history strip (web parity). */
export function watchStripRows(
  history: readonly DashboardWatchHistoryItem[] | null | undefined,
  limit = 24,
): DashboardWatchRow[] {
  const seen = new Set<string>();
  return (history ?? [])
    .filter((item) => {
      if (!item?.youtube_id || seen.has(item.youtube_id)) return false;
      seen.add(item.youtube_id);
      return true;
    })
    .map(watchRow)
    .sort((a, b) => {
      const at = Date.parse(a.date ?? '');
      const bt = Date.parse(b.date ?? '');
      if (Number.isFinite(at) && Number.isFinite(bt) && at !== bt) return bt - at;
      return 0;
    })
    .slice(0, limit);
}

export interface DashboardBookLike {
  readChars?: number;
  totalChars?: number;
  lastReadAt?: number;
  addedAt?: number;
}

/**
 * Portrait cover columns that fit the measured body (web parity): a cover is
 * 2:3; when two rows are allowed (2×2), both rows must fit too. Returns 4 or 5
 * columns in practice, capped at 5.
 */
export function dashboardBooksColumns(width: number, height: number, rows: number): number {
  if (width <= 0 || height <= 0) return 5;
  const availableWidth = width - 12;
  const availableHeight = height - 12;
  for (let columns = 1; columns <= 5; columns += 1) {
    const tileWidth = (availableWidth - 8 * (columns - 1)) / columns;
    if (tileWidth <= 0) continue;
    const tileHeight = tileWidth * 1.5;
    if (tileHeight * rows + 8 * (rows - 1) <= availableHeight) return columns;
  }
  return 5;
}

/** Reading-progress percentage (0–100) from a book's character counts. */
export function dashboardBookProgress(
  book: Pick<DashboardBookLike, 'readChars' | 'totalChars'>,
): number | null {
  const total = book.totalChars ?? 0;
  if (!Number.isFinite(total) || total <= 0) return null;
  const read = book.readChars ?? 0;
  return Math.max(0, Math.min(100, Math.round((read / total) * 100)));
}

/** Recent notes whose bodies are fetched for excerpts (three carousel pages). */
export const NOTE_PREVIEW_LIMIT = 6;
export const NOTE_EXCERPT_CHARS = 160;

export interface NotePreview {
  id: number;
  title: string;
  excerpt: string;
}

/** Newest first — the same order as the Notes reader's list (`created_on`). */
export function sortNotesNewestFirst<T extends { created_on?: string }>(
  notes: readonly T[],
): T[] {
  return [...notes].sort((a, b) => (b.created_on ?? '').localeCompare(a.created_on ?? ''));
}

/**
 * One-line plain-text excerpt for a note body: markdown syntax, list markers
 * and all whitespace/newlines collapse to single spaces, and very long text is
 * capped for the compact row.
 */
export function noteExcerpt(
  text: string | null | undefined,
  maxChars = NOTE_EXCERPT_CHARS,
): string {
  if (!text) return '';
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
  note: { id: number; title: string },
  text: string | null | undefined,
): NotePreview {
  return {
    id: note.id,
    title: note.title ?? '',
    excerpt: noteExcerpt(text),
  };
}

export interface SavedWordLevelLookup {
  known: Record<string, number | null>;
  pending: SavedLexicalItemRecord[];
}

/**
 * Resolve saved-word level badges from the shared dictionary cache. Whatever
 * is not cached yet is returned as `pending` for one batched lookup (same
 * mechanism the review page uses). Mirrors web's `useSavedWordLevels`.
 */
export function resolveSavedWordLevels(
  l2Code: string,
  words: readonly SavedLexicalItemRecord[],
): SavedWordLevelLookup {
  if (!(LANGS_WITH_WORD_FREQ as readonly string[]).includes(l2Code)) {
    return { known: {}, pending: [] };
  }
  const known: Record<string, number | null> = {};
  const pending: SavedLexicalItemRecord[] = [];
  for (const word of words.slice(0, 30)) {
    const byId = getCachedEntryById(l2Code, word.id);
    if (byId) {
      known[word.id] = lowestEntryLevel([byId]);
      continue;
    }
    const forms = [...(word.forms ?? []), word.context?.form].filter(
      (form): form is string => !!form,
    );
    let matched = false;
    for (const form of forms) {
      const entries = getCachedEntries(l2Code, form);
      if (!entries || entries.length === 0) continue;
      const exact = entries.find((entry) => isSameEntryId(word.id, entry.id, l2Code));
      const chosen = exact ?? (entries.length === 1 ? entries[0] : undefined);
      if (chosen) {
        known[word.id] = lowestEntryLevel([chosen]);
        matched = true;
        break;
      }
    }
    if (!matched) pending.push(word);
  }
  return { known, pending };
}

/** A page of `totalPages` is never out of range. */
/** Saved-word timestamp in ms: numeric `date`, else parsed legacy `savedAt`. */
export function savedWordTimestamp(word: { date?: number; savedAt?: string }): number {
  if (typeof word.date === 'number' && Number.isFinite(word.date)) return word.date;
  if (word.savedAt) {
    const parsed = Date.parse(word.savedAt);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}

/**
 * Newest-first saved words, matching web's `getSavedWords` (`b.date - a.date`)
 * and the Saved Words page's Today/Earlier ordering. The synced store keeps
 * insertion order, which is not chronological after a merge.
 */
export function sortSavedWordsNewestFirst<T extends { date?: number; savedAt?: string }>(
  words: readonly T[],
): T[] {
  return [...words].sort((a, b) => savedWordTimestamp(b) - savedWordTimestamp(a));
}

export function clampDashboardPage(page: number, totalPages: number): number {
  return Math.max(0, Math.min(page, Math.max(0, totalPages - 1)));
}
