import type { DashboardSettings } from './dashboard-settings';

/**
 * The SPEC-146 widget catalogue and its deterministic dense packer.
 *
 * These are pure data/functions because both the web grid and the mobile grid
 * (and their tests) must agree on each widget's allowed footprints and how the
 * auto-layout fills cells. No React or platform code lives here.
 */

export type DashboardWidgetId =
  | 'continue-watching'
  | 'explore-media'
  | 'playlists'
  | 'liked-videos'
  | 'review'
  | 'study-time'
  | 'image-reader'
  | 'books'
  | 'web-reader'
  | 'tv-shows'
  | 'live-tv'
  | 'channels'
  | 'notes'
  | 'ai-chat'
  | 'saved-words'
  | 'study-tools';

/** One fixed footprint option a widget may take (SPEC-146 follow-up sizes). */
export interface DashboardWidgetSize {
  cols: 1 | 2 | 4;
  rows: 1 | 2;
}

export interface DashboardWidgetMeta {
  id: DashboardWidgetId;
  /** Translation key for the localized widget name. */
  titleKey: string;
  /** Default footprint (also what Settings docs / old layouts assume). */
  cols: 1 | 2;
  rows: 1 | 2;
  /**
   * All footprints this widget can take. The first is the default. Larger
   * options are only selected by the auto-fill packer when they use otherwise
   * empty cells without adding a row.
   */
  sizes: readonly DashboardWidgetSize[];
}

/**
 * Catalogue order. Ties in the packer use this order, and this is also the
 * order Settings > Dashboard lists the switches in.
 */
export const DASHBOARD_WIDGETS: readonly DashboardWidgetMeta[] = [
  {
    id: 'continue-watching', titleKey: 'title.continue_watching', cols: 2, rows: 1,
    sizes: [{ cols: 2, rows: 1 }],
  },
  {
    id: 'explore-media', titleKey: 'title.explore_media', cols: 2, rows: 2,
    sizes: [{ cols: 2, rows: 2 }, { cols: 4, rows: 2 }],
  },
  { id: 'playlists', titleKey: 'title.playlists', cols: 1, rows: 1, sizes: [{ cols: 1, rows: 1 }, { cols: 2, rows: 1 }] },
  { id: 'liked-videos', titleKey: 'title.liked_videos', cols: 1, rows: 1, sizes: [{ cols: 1, rows: 1 }, { cols: 2, rows: 1 }] },
  { id: 'review', titleKey: 'title.review', cols: 1, rows: 1, sizes: [{ cols: 1, rows: 1 }, { cols: 2, rows: 1 }] },
  { id: 'study-time', titleKey: 'title.study_time', cols: 2, rows: 1, sizes: [{ cols: 2, rows: 1 }] },
  { id: 'image-reader', titleKey: 'title.image_reader', cols: 1, rows: 1, sizes: [{ cols: 1, rows: 1 }, { cols: 2, rows: 1 }] },
  { id: 'books', titleKey: 'title.books', cols: 2, rows: 1, sizes: [{ cols: 2, rows: 1 }, { cols: 2, rows: 2 }] },
  { id: 'web-reader', titleKey: 'title.web_reader', cols: 2, rows: 1, sizes: [{ cols: 2, rows: 1 }] },
  { id: 'tv-shows', titleKey: 'title.tv_shows', cols: 2, rows: 1, sizes: [{ cols: 2, rows: 1 }] },
  { id: 'live-tv', titleKey: 'title.live_tv', cols: 2, rows: 2, sizes: [{ cols: 2, rows: 2 }] },
  { id: 'channels', titleKey: 'title.channels', cols: 2, rows: 1, sizes: [{ cols: 2, rows: 1 }, { cols: 2, rows: 2 }] },
  { id: 'notes', titleKey: 'title.notes', cols: 2, rows: 1, sizes: [{ cols: 2, rows: 1 }, { cols: 2, rows: 2 }] },
  { id: 'ai-chat', titleKey: 'title.ai_chat', cols: 2, rows: 1, sizes: [{ cols: 2, rows: 1 }, { cols: 2, rows: 2 }] },
  { id: 'saved-words', titleKey: 'title.saved_words', cols: 2, rows: 1, sizes: [{ cols: 2, rows: 1 }, { cols: 2, rows: 2 }] },
  { id: 'study-tools', titleKey: 'title.study_tools', cols: 2, rows: 1, sizes: [{ cols: 2, rows: 1 }] },
];

export const DASHBOARD_WIDGET_IDS: readonly DashboardWidgetId[] = DASHBOARD_WIDGETS.map(
  (widget) => widget.id,
);

/** Leading media widgets. Phone layouts insert Review between them. */
export const DASHBOARD_PRIORITY_WIDGETS: readonly DashboardWidgetId[] = [
  'continue-watching',
  'explore-media',
];

/**
 * Auto-fill tries to grow Explore Media first, then Books, as requested by the
 * follow-up spec. Remaining resizable widgets follow in catalogue order.
 */
export const DASHBOARD_AUTO_SIZE_PRIORITY: readonly DashboardWidgetId[] = [
  'explore-media',
  'books',
  ...DASHBOARD_WIDGET_IDS.filter(
    (id) => id !== 'explore-media' && id !== 'books',
  ),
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
  cols: 1 | 2 | 4;
  rows: 1 | 2;
}

export interface PackDashboardOptions {
  columns: number;
  /** Widgets to consider; defaults to the whole catalogue. */
  enabled?: Iterable<DashboardWidgetId>;
  /** Widgets whose feature is gated off for the active L2. */
  unavailable?: Iterable<DashboardWidgetId>;
  /** Optional explicit footprint choices (defaults to the catalogue defaults). */
  sizes?: Partial<Record<DashboardWidgetId, DashboardWidgetSize>>;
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

function defaultSize(widget: DashboardWidgetMeta): DashboardWidgetSize {
  return { cols: widget.cols, rows: widget.rows };
}

function sameSize(a: DashboardWidgetSize, b: DashboardWidgetSize): boolean {
  return a.cols === b.cols && a.rows === b.rows;
}

function packWithSizes(
  gridColumns: number,
  included: readonly DashboardWidgetMeta[],
  sizes: ReadonlyMap<DashboardWidgetId, DashboardWidgetSize>,
): DashboardPlacement[] {
  const order: readonly DashboardWidgetId[] = gridColumns === 2
    ? ['continue-watching', 'review', 'explore-media', 'saved-words', 'books']
    : [...DASHBOARD_PRIORITY_WIDGETS, 'review', 'books'];
  const priority = order
    .map((id) => included.find((widget) => widget.id === id))
    .filter((widget): widget is DashboardWidgetMeta => Boolean(widget));

  const catalogueIndex = new Map(DASHBOARD_WIDGETS.map((widget, index) => [widget.id, index]));
  const rest = included
    .filter((widget) => !order.includes(widget.id))
    .sort((a, b) => {
      const aSize = sizes.get(a.id) ?? defaultSize(a);
      const bSize = sizes.get(b.id) ?? defaultSize(b);
      const areaDiff = bSize.cols * bSize.rows - aSize.cols * aSize.rows;
      if (areaDiff !== 0) return areaDiff;
      return (catalogueIndex.get(a.id) ?? 0) - (catalogueIndex.get(b.id) ?? 0);
    });

  const occupied = new Set<string>();
  const placed: DashboardPlacement[] = [];

  for (const widget of [...priority, ...rest]) {
    const size = sizes.get(widget.id) ?? defaultSize(widget);
    // Auto-fill filters candidates wider than the grid; fixed defaults are 1–2
    // columns, so only a caller-supplied legacy layout could hit this guard.
    if (size.cols > gridColumns) continue;
    const maxRow = DASHBOARD_WIDGETS.length * 2 + 1;
    let position: { row: number; col: number } | null = null;
    for (let row = 0; row <= maxRow && !position; row++) {
      for (let col = 0; col + size.cols <= gridColumns; col++) {
        if (fits(occupied, row, col, size.cols, size.rows, gridColumns)) {
          position = { row, col };
          break;
        }
      }
    }
    if (!position) continue;
    occupy(occupied, position.row, position.col, size.cols, size.rows);
    placed.push({
      id: widget.id,
      row: position.row,
      col: position.col,
      cols: size.cols,
      rows: size.rows,
    });
  }

  return placed.sort((a, b) => a.row - b.row || a.col - b.col);
}

interface LayoutStats {
  rows: number;
  free: number;
}

function layoutStats(placements: readonly DashboardPlacement[], columns: number): LayoutStats {
  const rows = placements.reduce((max, placement) => Math.max(max, placement.row + placement.rows), 0);
  const area = placements.reduce((total, placement) => total + placement.cols * placement.rows, 0);
  return { rows, free: Math.max(0, rows * columns - area) };
}

/**
 * Pack enabled, available widgets into `columns` square-column units.
 *
 * 1. Reserve space for resuming, discovery, review and recent reading first.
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
  sizes: sizeOverrides,
}: PackDashboardOptions): DashboardPlacement[] {
  const gridColumns = Math.max(1, Math.floor(columns));
  const enabledSet = enabled ? new Set(enabled) : new Set(DASHBOARD_WIDGET_IDS);
  const unavailableSet = new Set(unavailable ?? []);
  const included = DASHBOARD_WIDGETS.filter(
    (widget) => enabledSet.has(widget.id) && !unavailableSet.has(widget.id),
  );
  const sizes = new Map<DashboardWidgetId, DashboardWidgetSize>(
    included.map((widget) => [
      widget.id,
      sizeOverrides?.[widget.id] ?? defaultSize(widget),
    ]),
  );
  return packWithSizes(gridColumns, included, sizes);
}

/**
 * Dense pack, then fill spare cells in the existing rows by upgrading widgets
 * to a larger allowed footprint (SPEC-146 follow-up).
 *
 * An upgrade is accepted only when the re-packed grid uses no more rows than
 * before and strictly fewer empty cells. Explore Media is tried first, then
 * Books, then the other resizable widgets in catalogue order. Deterministic
 * for the same enabled set, availability and column count.
 */
export function packDashboardAuto({
  columns,
  enabled,
  unavailable,
}: PackDashboardOptions): DashboardPlacement[] {
  const gridColumns = Math.max(1, Math.floor(columns));
  const enabledSet = enabled ? new Set(enabled) : new Set(DASHBOARD_WIDGET_IDS);
  const unavailableSet = new Set(unavailable ?? []);
  const included = DASHBOARD_WIDGETS.filter(
    (widget) => enabledSet.has(widget.id) && !unavailableSet.has(widget.id),
  );
  const sizes = new Map<DashboardWidgetId, DashboardWidgetSize>(
    included.map((widget) => [widget.id, defaultSize(widget)]),
  );

  let placements = packWithSizes(gridColumns, included, sizes);
  let stats = layoutStats(placements, gridColumns);
  let changed = true;

  while (changed) {
    changed = false;
    for (const id of DASHBOARD_AUTO_SIZE_PRIORITY) {
      const widget = included.find((entry) => entry.id === id);
      if (!widget || widget.sizes.length < 2) continue;
      const current = sizes.get(id) ?? defaultSize(widget);
      const alternatives = widget.sizes
        .filter(
          (size) =>
            !sameSize(size, current) &&
            size.cols * size.rows > current.cols * current.rows &&
            size.cols <= gridColumns,
        )
        .sort((a, b) => a.cols * a.rows - b.cols * b.rows);

      for (const candidate of alternatives) {
        const trialSizes = new Map(sizes);
        trialSizes.set(id, candidate);
        const trialPlacements = packWithSizes(gridColumns, included, trialSizes);
        const trialStats = layoutStats(trialPlacements, gridColumns);
        if (trialStats.rows <= stats.rows && trialStats.free < stats.free) {
          sizes.set(id, candidate);
          placements = trialPlacements;
          stats = trialStats;
          changed = true;
          break;
        }
      }
      if (changed) break;
    }
  }

  return placements;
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

/** SPEC-146: device-local dashboard preview budget, not a download quota. */
export const DASHBOARD_PREVIEW_CACHE_MAX_BYTES = 32 * 1024 * 1024;
export const DASHBOARD_PREVIEW_CACHE_MAX_SCOPES = 8;

/** A cache scope must include both languages and the authenticated owner. */
export function dashboardPreviewScope(owner: string | null, l1: string, l2: string): string {
  return JSON.stringify([owner, l1, l2]);
}

/**
 * SPEC-146: do not autoplay a live stream on cellular or with data saving on.
 * Native reports `unknown` while detecting transport. Web may not expose
 * transport at all (undefined), in which case keep the existing autoplay.
 */
export function dashboardLiveTvAutoplay(type: string | undefined, saveData = false): boolean {
  return !saveData && type !== 'cellular' && type !== 'unknown' && type !== 'none';
}

/** Filter before choosing a remembered channel or scheduling failover. */
export function dashboardStreamAllowed(l2: string, name: string): boolean {
  return l2 !== 'zh' || !/(?:\bNTD(?:TV)?\b|新唐人|New Tang Dynasty)/i.test(name);
}

export function dashboardStreamDetails(locale: string, countries?: string | null, category?: string | null): string {
  // Some IPTV rows contain a literal "Undefined" alongside real values.
  const present = (value: string) => value.length > 0 && !/^(undefined|null)$/i.test(value);
  const codes = countries?.split(/[,;]/).map(c => c.trim()).filter(present) ?? [];
  let regions: Intl.DisplayNames | undefined;
  try { regions = new Intl.DisplayNames([locale], { type: 'region' }); } catch { /* Older runtimes keep ISO codes. */ }
  return [
    codes.map(code => /^[a-z]{2}$/i.test(code) ? regions?.of(code.toUpperCase()) ?? code : code).join(', '),
    category?.split(';').map(c => c.trim()).filter(present).join(', '),
  ].filter(Boolean).join(' · ');
}

/** Workbench renders just one live instance to avoid duplicate players and fetches. */
export const DASHBOARD_PREVIEWS = DASHBOARD_WIDGETS.flatMap(widget =>
  widget.sizes.map(size => ({
    widget, size, label: `${size.cols}×${size.rows}`,
    skeleton: (['notes', 'ai-chat', 'web-reader', 'review'].includes(widget.id) ? 'lines'
      : ['books', 'explore-media', 'saved-words'].includes(widget.id) ? 'grid'
      : size.cols === 1 || widget.id === 'live-tv' ? 'tile' : 'strip') as 'lines' | 'grid' | 'tile' | 'strip',
  })),
);

/** Reserve room for long headwords and their badges, without moving cards between pages. */
export function dashboardWordColumns(heads: readonly string[], expanded: boolean): number {
  // Let isolated outliers truncate rather than halving the density of a whole library.
  const lengths = heads.map(head => Array.from(head).length).sort((a, b) => a - b);
  const longest = lengths[Math.floor(lengths.length * 0.8)] ?? 0;
  return expanded ? (longest > 11 ? 2 : 3) : (longest > 16 ? 1 : 2);
}

/** Match line boxes to the script used in this title, independent of the UI locale. */
export function dashboardCaption(text: string): string {
  if (/[\u0600-\u06ff\u0e00-\u0e7f]/u.test(text)) return 'text-xs leading-5';
  if (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u.test(text)) return 'text-[13px] leading-snug';
  return 'text-xs leading-4';
}
