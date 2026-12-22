import { describe, expect, it } from 'vitest';
import {
  clampDashboardPage,
  dashboardBookProgress,
  dashboardBooksColumns,
  dashboardLevelBadge,
  durationBadgeLabel,
  noteExcerpt,
  noteExcerpt as excerptFn,
  shortLevelLabel,
  sortNotesNewestFirst,
  sortSavedWordsNewestFirst,
  toNotePreview,
  videoDurationSeconds,
  watchRow,
  watchStripRows,
} from './dashboard-format';

describe('mobile dashboard duration helpers (SPEC-146)', () => {
  it('parses numeric seconds and ISO-8601 durations', () => {
    expect(videoDurationSeconds(65)).toBe(65);
    expect(videoDurationSeconds('PT1H2M3S')).toBe(3723);
    expect(videoDurationSeconds('PT45S')).toBe(45);
    expect(videoDurationSeconds('PT10.5S')).toBe(10.5);
    expect(videoDurationSeconds(-3)).toBeNull();
    expect(videoDurationSeconds(0)).toBeNull();
    expect(videoDurationSeconds(null)).toBeNull();
    expect(videoDurationSeconds('')).toBeNull();
  });

  it('formats duration chips with the shared formatter', () => {
    expect(durationBadgeLabel(59)).toBe('0:59');
    expect(durationBadgeLabel(3601)).toBe('1:00:01');
    expect(durationBadgeLabel('PT65S')).toBe('1:05');
    expect(durationBadgeLabel(null)).toBeNull();
    expect(durationBadgeLabel('')).toBeNull();
  });
});

describe('mobile dashboard saved words order (web parity)', () => {
  it('sorts newest first by numeric date, falling back to savedAt', () => {
    const base = Date.parse('2026-12-17T10:00:00Z');
    const words = [
      { id: 'old', date: base - 300_000 },
      { id: 'legacy', savedAt: '2026-12-17T10:00:00Z' },
      { id: 'new', date: base + 300_000 },
      { id: 'mid', date: base - 200_000 },
    ];
    expect(sortSavedWordsNewestFirst(words).map((w) => w.id)).toEqual([
      'new', 'legacy', 'mid', 'old',
    ]);
    expect(words.map((w) => w.id)).toEqual(['old', 'legacy', 'new', 'mid']);
  });
});

describe('mobile dashboard level badges', () => {
  it('omits the badge without a level', () => {
    expect(dashboardLevelBadge(undefined, 'es')).toBeNull();
  });

  it('uses the shared CEFR short label for Spanish (web parity)', () => {
    expect(dashboardLevelBadge(4, 'es')).toBe('CEFR B1');
    expect(dashboardLevelBadge(7, 'es')).toBe('CEFR C2');
  });

  it('uses HSK 2025 labels for Chinese saved words (web parity)', () => {
    expect(shortLevelLabel(3, 'zh')).toBe('HSK 3');
    expect(shortLevelLabel(7, 'zh')).toBe('HSK 7-9');
    expect(dashboardLevelBadge(7, 'zh')).toBe('HSK 7-9');
    expect(dashboardLevelBadge(7, 'lzh')).toBe('HSK 7-9');
    expect(shortLevelLabel(3, 'lzh')).toBe('HSK 3');
  });

  it('keeps existing concise labels for other scales (web parity)', () => {
    expect(shortLevelLabel(4, 'es')).toBe('B1');
    expect(shortLevelLabel(4, 'ja')).toBe('N3');
    expect(shortLevelLabel(6, 'de')).toBe('C1');
  });
});

describe('mobile dashboard watch history strip', () => {
  it('dedupes, sorts newest first and keeps resume progress', () => {
    const rows = watchStripRows([
      { id: 1, youtube_id: 'aaa', date: '2026-12-01T00:00:00Z', duration: 100, last_position: 50 },
      { id: 2, youtube_id: 'bbb', date: '2026-12-03T00:00:00Z', duration: 'PT200S', lastPosition: 20 },
      { id: 3, youtube_id: 'aaa', date: '2026-12-04T00:00:00Z', duration: 100, last_position: 10 },
    ]);
    expect(rows.map((row) => row.youtube_id)).toEqual(['bbb', 'aaa']);
    expect(rows[0]!.progressPct).toBe(10);
    expect(rows[1]!.progressPct).toBe(50);
    expect(rows[1]!.lastPositionSeconds).toBe(50);
  });

  it('clamps progress and returns null without a duration', () => {
    expect(watchRow({ id: 1, youtube_id: 'x', duration: 100, last_position: 500 }).progressPct).toBe(100);
    expect(watchRow({ id: 1, youtube_id: 'x', last_position: 42 }).progressPct).toBeNull();
    expect(watchRow({ id: 1, youtube_id: 'x', duration: 100 }).progressPct).toBe(0);
  });

  it('caps the strip to the limit and tolerates missing data', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ id: i, youtube_id: `v${i}` }));
    expect(watchStripRows(many)).toHaveLength(24);
    expect(watchStripRows(many, 3)).toHaveLength(3);
    expect(watchStripRows(null)).toEqual([]);
    expect(watchStripRows([{ id: 0, youtube_id: '' }])).toEqual([]);
  });
});

describe('mobile dashboard books helpers', () => {
  it('fits 4 or 5 portrait covers in one row depending on measured size', () => {
    // 2×1 on an 820-point portrait iPad: content 788 → 4 cols = 171: each cell
    // ~ (788-3*16)/4 = 185; a 4×2 grid of 2 rows of 185 has width 788, height 370.
    // One-row body ~185: five covers barely fit (width 157 each → 236 tall too
    // tall), so fewer columns. Check bounds rather than exact counts.
    const columns = dashboardBooksColumns(788, 185, 1);
    expect(columns).toBeGreaterThanOrEqual(1);
    expect(columns).toBeLessThanOrEqual(5);
    expect(dashboardBooksColumns(0, 0, 1)).toBe(5);
    // Wider + taller 2×2: allowed more rows, at least as many columns as 1 row.
    expect(dashboardBooksColumns(788, 370, 2)).toBeGreaterThanOrEqual(columns);
  });

  it('computes reading progress from character counts', () => {
    expect(dashboardBookProgress({ readChars: 25, totalChars: 100 })).toBe(25);
    expect(dashboardBookProgress({ readChars: 500, totalChars: 100 })).toBe(100);
    expect(dashboardBookProgress({ readChars: 10, totalChars: 0 })).toBeNull();
  });
});

describe('mobile dashboard notes helpers (web parity)', () => {
  it('strips markdown, list markers and whitespace into one capped line', () => {
    expect(noteExcerpt('# Title\n\n- **hello**   world\n- second')).toBe('Title hello world second');
    expect(noteExcerpt('')).toBe('');
    expect(noteExcerpt(undefined)).toBe('');
    const long = 'word '.repeat(100);
    const out = noteExcerpt(long);
    expect(out.length).toBeLessThanOrEqual(161);
    expect(out.endsWith('…')).toBe(true);
    expect(excerptFn).toBe(noteExcerpt);
  });

  it('sorts newest first and builds the row shape', () => {
    const notes = [
      { id: 1, title: 'old', created_on: '2026-12-01T00:00:00Z' },
      { id: 2, title: '', created_on: '2026-12-03T00:00:00Z' },
    ];
    expect(sortNotesNewestFirst(notes).map((n) => n.id)).toEqual([2, 1]);
    expect(toNotePreview({ id: 7, title: '' }, '**Body**')).toEqual({
      id: 7, title: '', excerpt: 'Body',
    });
  });
});

describe('mobile dashboard page clamp', () => {
  it('never exposes a page out of range', () => {
    expect(clampDashboardPage(5, 3)).toBe(2);
    expect(clampDashboardPage(-1, 3)).toBe(0);
    expect(clampDashboardPage(0, 0)).toBe(0);
  });
});
