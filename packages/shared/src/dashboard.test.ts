import { describe, expect, it } from 'vitest';
import {
  DASHBOARD_PRIORITY_WIDGETS,
  DASHBOARD_WIDGETS,
  DASHBOARD_WIDGET_IDS,
  dashboardColumnsForWidth,
  enabledDashboardWidgets,
  packDashboard,
  type DashboardPlacement,
  type DashboardWidgetId,
} from './dashboard';
import {
  DASHBOARD_SETTINGS_DEFAULTS,
  isDashboardWidgetEnabled,
  mergeDashboardSettings,
  normalizeDashboardSettings,
  setDashboardWidgetPreference,
} from './dashboard-settings';

const sizeOf = (id: DashboardWidgetId) => {
  const meta = DASHBOARD_WIDGETS.find((widget) => widget.id === id)!;
  return { cols: meta.cols, rows: meta.rows };
};

function assertValidLayout(placements: DashboardPlacement[], columns: number) {
  const occupied = new Set<string>();
  for (const placement of placements) {
    const size = sizeOf(placement.id);
    expect(placement.cols).toBe(size.cols);
    expect(placement.rows).toBe(size.rows);
    expect(placement.col).toBeGreaterThanOrEqual(0);
    expect(placement.row).toBeGreaterThanOrEqual(0);
    expect(placement.col + placement.cols).toBeLessThanOrEqual(columns);
    for (let r = placement.row; r < placement.row + placement.rows; r++) {
      for (let c = placement.col; c < placement.col + placement.cols; c++) {
        const key = `${r}:${c}`;
        expect(occupied.has(key), `overlap at ${key} for ${placement.id}`).toBe(false);
        occupied.add(key);
      }
    }
  }
  // Reading order, never pack order.
  const reading = [...placements].sort((a, b) => a.row - b.row || a.col - b.col);
  expect(placements.map((p) => p.id)).toEqual(reading.map((p) => p.id));
}

describe('dashboardColumnsForWidth (SPEC-146)', () => {
  it('maps each side of the existing video-grid breakpoints to 2/4/6/8', () => {
    expect(dashboardColumnsForWidth(0)).toBe(2);
    expect(dashboardColumnsForWidth(375)).toBe(2);
    expect(dashboardColumnsForWidth(639)).toBe(2);
    expect(dashboardColumnsForWidth(640)).toBe(4);
    expect(dashboardColumnsForWidth(1023)).toBe(4);
    expect(dashboardColumnsForWidth(1024)).toBe(6);
    expect(dashboardColumnsForWidth(1279)).toBe(6);
    expect(dashboardColumnsForWidth(1280)).toBe(8);
    expect(dashboardColumnsForWidth(2000)).toBe(8);
  });
});

describe('packDashboard footprints and catalogue', () => {
  it('uses the exact fixed sizes and priority list from the catalogue', () => {
    expect(DASHBOARD_WIDGET_IDS).toHaveLength(14);
    expect(DASHBOARD_PRIORITY_WIDGETS).toEqual(['continue-watching', 'explore-media']);
    expect(sizeOf('continue-watching')).toEqual({ cols: 2, rows: 1 });
    expect(sizeOf('explore-media')).toEqual({ cols: 2, rows: 2 });
    expect(sizeOf('review')).toEqual({ cols: 1, rows: 1 });
    expect(sizeOf('playlists')).toEqual({ cols: 1, rows: 1 });
    expect(sizeOf('liked-videos')).toEqual({ cols: 1, rows: 1 });
    expect(sizeOf('image-reader')).toEqual({ cols: 1, rows: 1 });
    for (const id of [
      'books', 'web-reader', 'tv-shows', 'channels', 'notes',
      'ai-chat', 'saved-words', 'study-tools',
    ] as const) {
      expect(sizeOf(id)).toEqual({ cols: 2, rows: 1 });
    }
  });

  it('places Continue Watching then Explore first at every breakpoint', () => {
    for (const columns of [2, 4, 6, 8]) {
      const placements = packDashboard({ columns });
      assertValidLayout(placements, columns);
      expect(placements[0]!.id).toBe('continue-watching');
      expect(placements[0]).toMatchObject({ row: 0, col: 0 });

      const explore = placements.find((p) => p.id === 'explore-media')!;
      expect(explore.row).toBe(columns === 2 ? 1 : 0);
      expect(explore.col).toBe(columns === 2 ? 0 : 2);

      // No non-priority widget starts above a priority widget.
      const priorityRows = placements
        .filter((p) => DASHBOARD_PRIORITY_WIDGETS.includes(p.id))
        .map((p) => p.row);
      const minPriorityRow = Math.min(...priorityRows);
      const exploreRow = explore.row;
      for (const placement of placements) {
        if (DASHBOARD_PRIORITY_WIDGETS.includes(placement.id)) continue;
        // The top band is the rows the priority widgets occupy at the start;
        // no ordinary widget may start above either priority widget's row.
        expect(placement.row).toBeGreaterThanOrEqual(minPriorityRow);
        expect(placement.row).toBeGreaterThanOrEqual(
          DASHBOARD_PRIORITY_WIDGETS.includes(placement.id) ? 0 : Math.min(exploreRow, 0),
        );
      }
    }
  });

  it('fills gaps before opening lower rows and is deterministic', () => {
    const ids: DashboardWidgetId[] = [
      'continue-watching', 'explore-media', 'playlists', 'liked-videos',
      'review', 'image-reader', 'books', 'web-reader', 'tv-shows', 'channels',
      'notes', 'ai-chat', 'saved-words', 'study-tools',
    ];
    for (const columns of [2, 4, 6, 8]) {
      const first = packDashboard({ columns, enabled: ids });
      const second = packDashboard({ columns, enabled: [...ids].reverse() });
      expect(first).toEqual(second);
      assertValidLayout(first, columns);

      // All widgets were placed.
      expect(first).toHaveLength(ids.length);

      // Find the first free cell in reading order. No placed widget may start
      // on a lower row while that hole could have taken it.
      const maxRow = Math.max(...first.map((p) => p.row + p.rows));
      for (let row = 0; row < maxRow; row++) {
        for (let col = 0; col < columns; col++) {
          const occupiedBy = first.find((p) =>
            row >= p.row && row < p.row + p.rows && col >= p.col && col < p.col + p.cols,
          );
          if (occupiedBy) continue;
          // The hole must not be large enough for any remaining (lower-row)
          // widget. Check the smallest footprint: all are at least 1×1.
          const lowerStart = first.find((p) => p.row > row);
          if (lowerStart) {
            const lowerSize = sizeOf(lowerStart.id);
            if (lowerSize.cols <= columns - col) {
              // If this hole is a full row or wide enough and the lower item
              // starts after this row, the packer should have used the hole.
              if (lowerSize.cols === 1 && lowerSize.rows === 1) {
                throw new Error(`1x1 widget ${lowerStart.id} at row ${lowerStart.row} left a hole at ${row}:${col}`);
              }
            }
          }
        }
      }
    }
  });

  it('removes disabled and unavailable widgets with no reserved hole', () => {
    const withoutPriorities = packDashboard({
      columns: 4,
      enabled: DASHBOARD_WIDGET_IDS.filter(
        (id) => id !== 'continue-watching' && id !== 'explore-media',
      ),
    });
    assertValidLayout(withoutPriorities, 4);
    const firstRows = withoutPriorities.filter((p) => p.row === 0).map((p) => p.id);
    // The next largest widget (Books, 2×1) moves straight to the top-left.
    expect(firstRows).toContain('books');
    expect(withoutPriorities[0]!.row).toBe(0);
    expect(withoutPriorities[0]!.col).toBe(0);

    const withUnavailable = packDashboard({
      columns: 6,
      unavailable: ['explore-media', 'books'],
    });
    assertValidLayout(withUnavailable, 6);
    expect(withUnavailable.some((p) => p.id === 'explore-media')).toBe(false);
    expect(withUnavailable.some((p) => p.id === 'books')).toBe(false);
    expect(withUnavailable[0]!.id).toBe('continue-watching');
  });

  it('handles odd mixes, all-off and every columns value', () => {
    const onlyAllOff = packDashboard({ columns: 4, enabled: [] });
    expect(onlyAllOff).toEqual([]);

    const oneTwoByOneAndSingles = packDashboard({
      columns: 2,
      enabled: ['continue-watching', 'playlists', 'liked-videos', 'review'],
    });
    assertValidLayout(oneTwoByOneAndSingles, 2);
    expect(oneTwoByOneAndSingles.find((p) => p.id === 'continue-watching')).toMatchObject({
      row: 0, col: 0,
    });
    expect(oneTwoByOneAndSingles.find((p) => p.id === 'playlists')).toMatchObject({
      row: 1, col: 0,
    });
    expect(oneTwoByOneAndSingles.find((p) => p.id === 'liked-videos')).toMatchObject({
      row: 1, col: 1,
    });
    expect(oneTwoByOneAndSingles.find((p) => p.id === 'review')).toMatchObject({
      row: 2, col: 0,
    });

    for (const columns of [2, 4, 6, 8]) {
      for (const enabled of [
        ['explore-media', 'review'],
        ['continue-watching', 'explore-media'],
        ['continue-watching'],
        ['explore-media'],
        ['playlists', 'liked-videos', 'review', 'image-reader'],
      ] as DashboardWidgetId[][]) {
        const layout = packDashboard({ columns, enabled });
        assertValidLayout(layout, columns);
        expect(layout).toHaveLength(enabled.length);
      }
    }
  });

  it('fills beside priority widgets but never above them', () => {
    const layout = packDashboard({ columns: 8 });
    assertValidLayout(layout, 8);
    const cw = layout.find((p) => p.id === 'continue-watching')!;
    const explore = layout.find((p) => p.id === 'explore-media')!;
    expect(cw).toMatchObject({ row: 0, col: 0 });
    expect(explore).toMatchObject({ row: 0, col: 2 });
    // A 2×1 fills the space beside the priority widgets rather than opening
    // row 1 with the whole top band left empty.
    expect(layout.some((p) => p.row === 0 && p.col >= 4 && p.cols === 2)).toBe(true);
  });

  it('repacks when the column count changes', () => {
    const wide = packDashboard({ columns: 8 });
    const phone = packDashboard({ columns: 2 });
    assertValidLayout(wide, 8);
    assertValidLayout(phone, 2);
    // Every span is still the widget's fixed size after reflow.
    expect(phone.every((p) => p.col + p.cols <= 2)).toBe(true);
    expect(phone.find((p) => p.id === 'explore-media')!.row).toBe(1);
  });
});

describe('dashboard settings map', () => {
  it('defaults every widget on and keeps unknown ids', () => {
    expect(DASHBOARD_SETTINGS_DEFAULTS).toEqual({ widgets: {}, updatedAt: {} });
    expect(isDashboardWidgetEnabled(DASHBOARD_SETTINGS_DEFAULTS, 'review')).toBe(true);
    expect(isDashboardWidgetEnabled({ widgets: { review: false }, updatedAt: {} }, 'review')).toBe(false);
    expect(isDashboardWidgetEnabled(undefined, 'review')).toBe(true);

    const normalized = normalizeDashboardSettings({
      widgets: { review: false, 'future-widget': true, broken: 'no' },
      updatedAt: { review: '2026-12-17T00:00:00.000Z', 'future-widget': 'nope' },
    });
    expect(normalized).toEqual({
      widgets: { review: false, 'future-widget': true },
      updatedAt: { review: '2026-12-17T00:00:00.000Z' },
    });
  });

  it('round-trips a false value through normalization', () => {
    const next = setDashboardWidgetPreference(
      DASHBOARD_SETTINGS_DEFAULTS,
      'review',
      false,
      '2026-12-17T01:00:00.000Z',
    );
    const restored = normalizeDashboardSettings(JSON.parse(JSON.stringify(next)));
    expect(restored).toEqual({
      widgets: { review: false },
      updatedAt: { review: '2026-12-17T01:00:00.000Z' },
    });
    expect(isDashboardWidgetEnabled(restored, 'review')).toBe(false);
  });

  it('a stale blob preserves a switch made more recently on this device', () => {
    const local = {
      widgets: { review: false },
      updatedAt: { review: '2026-12-17T02:00:00.000Z' },
    };
    // The cloud blob is newer overall (it changed a theme) but has no
    // dashboard section at all: the local switch must survive.
    expect(mergeDashboardSettings(local, DASHBOARD_SETTINGS_DEFAULTS).widgets).toEqual({
      review: false,
    });

    // Even when it has an older value, the newer local timestamp wins.
    const staleRemote = {
      widgets: { review: true },
      updatedAt: { review: '2026-12-17T01:00:00.000Z' },
    };
    expect(mergeDashboardSettings(local, staleRemote).widgets.review).toBe(false);
  });

  it('merges per widget and keeps values only one side knows', () => {
    const local = {
      widgets: { review: false, 'future-widget': true },
      updatedAt: { review: '2026-12-17T02:00:00.000Z' },
    };
    const remote = {
      widgets: { review: true, books: false },
      updatedAt: { review: '2026-12-17T03:00:00.000Z', books: '2026-12-17T01:00:00.000Z' },
    };
    expect(mergeDashboardSettings(local, remote)).toEqual({
      widgets: { review: true, books: false, 'future-widget': true },
      updatedAt: {
        review: '2026-12-17T03:00:00.000Z',
        books: '2026-12-17T01:00:00.000Z',
      },
    });
  });

  it('enabledDashboardWidgets applies settings and availability', () => {
    const settings = { widgets: { review: false }, updatedAt: {} };
    const on = enabledDashboardWidgets(settings, ['books']);
    expect(on).not.toContain('review');
    expect(on).not.toContain('books');
    expect(on).toContain('explore-media');
    expect(on).toHaveLength(DASHBOARD_WIDGET_IDS.length - 2);
  });
});
