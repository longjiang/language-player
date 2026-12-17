import type { DashboardSettings } from './dashboard-settings';

/**
 * The SPEC-146 widget catalogue and its deterministic dense packer.
 *
 * These are pure data/functions because both the web grid and its tests (and
 * later the mobile grid) must agree on which footprint each widget has and how
 * the auto-layout fills cells. No React or platform code lives here.
 */

export type DashboardWidgetId =
  | 'continue-watching'
  | 'explore-media'
  | 'playlists'
  | 'liked-videos'
  | 'review'
  | 'image-reader'
  | 'books'
  | 'web-reader'
  | 'tv-shows'
  | 'channels'
  | 'notes'
  | 'ai-chat'
  | 'saved-words'
  | 'study-tools';

export interface DashboardWidgetMeta {
  id: DashboardWidgetId;
  /** Translation key for the localized widget name. */
  titleKey: string;
  cols: 1 | 2;
  rows: 1 | 2;
}

/**
 * Catalogue order. Ties in the packer use this order, and this is also the
 * order Settings > Dashboard lists the switches in.
 */
export const DASHBOARD_WIDGETS: readonly DashboardWidgetMeta[] = [
  { id: 'continue-watching', titleKey: 'title.continue_watching', cols: 2, rows: 1 },
  { id: 'explore-media', titleKey: 'title.explore_media', cols: 2, rows: 2 },
  { id: 'playlists', titleKey: 'title.playlists', cols: 1, rows: 1 },
  { id: 'liked-videos', titleKey: 'title.liked_videos', cols: 1, rows: 1 },
  { id: 'review', titleKey: 'title.review', cols: 1, rows: 1 },
  { id: 'image-reader', titleKey: 'title.image_reader', cols: 1, rows: 1 },
  { id: 'books', titleKey: 'title.books', cols: 2, rows: 1 },
  { id: 'web-reader', titleKey: 'title.web_reader', cols: 2, rows: 1 },
  { id: 'tv-shows', titleKey: 'title.tv_shows', cols: 2, rows: 1 },
  { id: 'channels', titleKey: 'title.channels', cols: 2, rows: 1 },
  { id: 'notes', titleKey: 'title.notes', cols: 2, rows: 1 },
  { id: 'ai-chat', titleKey: 'title.ai_chat', cols: 2, rows: 1 },
  { id: 'saved-words', titleKey: 'title.saved_words', cols: 2, rows: 1 },
  { id: 'study-tools', titleKey: 'title.study_tools', cols: 2, rows: 1 },
];

export const DASHBOARD_WIDGET_IDS: readonly DashboardWidgetId[] = DASHBOARD_WIDGETS.map(
  (widget) => widget.id,
);

/** The two widgets that always come first, in this order (SPEC-146 packing rule 1). */
export const DASHBOARD_PRIORITY_WIDGETS: readonly DashboardWidgetId[] = [
  'continue-watching',
  'explore-media',
];

export function dashboardColumnsForWidth(width: number): 2 | 4 | 6 | 8 {
  if (width < 640) return 2;
  if (width < 1024) return 4;
  if (width < 1280) return 6;
  return 8;
}

export interface DashboardPlacement {
  id: DashboardWidgetId;
  /** Zero-based grid column of the widget's left edge (logical start). */
  col: number;
  /** Zero-based grid row of the widget's top edge. */
  row: number;
  cols: 1 | 2;
  rows: 1 | 2;
}

export interface PackDashboardOptions {
  columns: number;
  /** Widgets to consider; defaults to the whole catalogue. */
  enabled?: Iterable<DashboardWidgetId>;
  /** Widgets whose feature is gated off for the active L2. */
  unavailable?: Iterable<DashboardWidgetId>;
}

/** Whether one enabled widget's rectangle fits at (row, col). */
function fits(
  occupied: Set<string>,
  row: number,
  col: number,
  cols: number,
  rows: number,
  gridColumns: number,
): boolean {
  if (col < 0 || col + cols > gridColumns) return false;
  for (let r = row; r < row + rows; r++) {
    for (let c = col; c < col + cols; c++) {
      if (occupied.has(`${r}:${c}`)) return false;
    }
  }
  return true;
}

function occupy(
  occupied: Set<string>,
  row: number,
  col: number,
  cols: number,
  rows: number,
): void {
  for (let r = row; r < row + rows; r++) {
    for (let c = col; c < col + cols; c++) {
      occupied.add(`${r}:${c}`);
    }
  }
}

/**
 * Pack enabled, available widgets into `columns` square-column units.
 *
 * 1. Continue Watching, then Explore Media, go first.
 * 2. Every other widget goes largest-footprint first (2×2, then 2×1, then
 *    1×1), with catalogue order breaking ties.
 * 3. Each widget takes the topmost, then leftmost free rectangle that fits —
 *    so gaps are filled before a lower row is opened.
 *
 * The returned placements are sorted in reading order (row, then column),
 * which is also the DOM/accessibility order the grid must render in.
 */
export function packDashboard({
  columns,
  enabled,
  unavailable,
}: PackDashboardOptions): DashboardPlacement[] {
  const gridColumns = Math.max(1, Math.floor(columns));
  const enabledSet = enabled ? new Set(enabled) : new Set(DASHBOARD_WIDGET_IDS);
  const unavailableSet = new Set(unavailable ?? []);
  const byId = new Map(DASHBOARD_WIDGETS.map((widget) => [widget.id, widget]));
  const included = DASHBOARD_WIDGETS.filter(
    (widget) => enabledSet.has(widget.id) && !unavailableSet.has(widget.id),
  );

  const priority = DASHBOARD_PRIORITY_WIDGETS
    .map((id) => included.find((widget) => widget.id === id))
    .filter((widget): widget is DashboardWidgetMeta => Boolean(widget));

  const catalogueIndex = new Map(DASHBOARD_WIDGETS.map((widget, index) => [widget.id, index]));
  const rest = included
    .filter((widget) => !DASHBOARD_PRIORITY_WIDGETS.includes(widget.id))
    .sort((a, b) => {
      const areaDiff = b.cols * b.rows - a.cols * a.rows;
      if (areaDiff !== 0) return areaDiff;
      return (catalogueIndex.get(a.id) ?? 0) - (catalogueIndex.get(b.id) ?? 0);
    });

  const occupied = new Set<string>();
  const placed: DashboardPlacement[] = [];

  for (const widget of [...priority, ...rest]) {
    // The catalogue is finite, so an empty spot is guaranteed within the number
    // of rows needed when every remaining rectangle opens a fresh row.
    const maxRow = DASHBOARD_WIDGETS.length * 2 + 1;
    let position: { row: number; col: number } | null = null;
    for (let row = 0; row <= maxRow && !position; row++) {
      for (let col = 0; col + widget.cols <= gridColumns; col++) {
        if (fits(occupied, row, col, widget.cols, widget.rows, gridColumns)) {
          position = { row, col };
          break;
        }
      }
    }
    if (!position) continue;
    occupy(occupied, position.row, position.col, widget.cols, widget.rows);
    placed.push({
      id: widget.id,
      row: position.row,
      col: position.col,
      cols: widget.cols,
      rows: widget.rows,
    });
  }

  // Reading order is row-major. The packer's placement order is not the DOM
  // order, so sort here and let every renderer consume the same contract.
  return placed.sort((a, b) => a.row - b.row || a.col - b.col);
}

/** The ids the layout may show for an L2 after settings and availability. */
export function enabledDashboardWidgets(
  settings: DashboardSettings | null | undefined,
  unavailable: Iterable<DashboardWidgetId> = [],
): DashboardWidgetId[] {
  const off = new Set(unavailable);
  const source = settings?.widgets ?? {};
  return DASHBOARD_WIDGET_IDS.filter((id) => source[id] !== false && !off.has(id));
}
