/**
 * Grammar browser domain logic (SPEC-119 § Mobile port).
 *
 * This is the mobile port of `apps/web/src/lib/grammar.ts`: the same two datasets, the same field
 * maps, the same filters, the same category tree and the same lookup-term derivation. It is a
 * port rather than a second implementation — keeping one module per platform but identical
 * functions is what stops the two syllabi (and the two platforms) explaining themselves
 * differently.
 *
 * Pure functions only: the rows come from `lib/grammar-data.ts`, which fetches the corpus once per
 * session. Everything here is derived locally at this size (~1.2 MB, both datasets), so filtering
 * and the tree are instant and testable under vitest.
 */

import type { GrammarScale } from './grammar-scale';

export type { GrammarScale };

/** One HSK 2025 atomic item (SPEC-117), with SPEC-118's 2010 payload. */
export interface GrammarItem2025 {
  id: string;
  parent_id: string;
  hsk_2025_level: number;
  split_policy: string;
  grammar_point: string;
  title: string;
  source_grammar_point: string;
  qualifier: string;
  category_1: string;
  category_2: string;
  category_3: string;
  examples: string;
  '2010_code': string;
  '2010_structure': string;
  '2010_structure_english': string;
  '2010_wildcard': string;
  '2010_review': string;
  '2010_example': string;
  '2010_example_english': string;
  '2010_lecture_url': string;
  scorer_status: string;
  match_source: string;
}

/** One HSK 2010 bank row (SPEC-116's source bank). */
export interface GrammarBank2010 {
  id: string;
  level: string;
  code: string;
  structure: string;
  pattern: string;
  pinyin: string;
  english: string;
  review: string;
  example: string;
  exampleTranslation: string;
  url: string;
}

export type GrammarRow = GrammarItem2025 | GrammarBank2010;

/**
 * One item as `GET /grammar/items/<id>` returns it (SPEC-121's Focus on Form chips): the browser's
 * 22 fields plus the `matched_bank_id` the server resolves, because the bank row id is not in the
 * items payload.
 */
export type GrammarItemRow = GrammarItem2025 & { matched_bank_id?: string };

export interface GrammarData {
  items: GrammarItem2025[];
  bank: GrammarBank2010[];
}

export function is2025(row: GrammarRow): row is GrammarItem2025 {
  return 'grammar_point' in row;
}

export function rowsFor(scale: GrammarScale, data: GrammarData): GrammarRow[] {
  return scale === '2025' ? data.items : data.bank;
}

// ── Level bands ───────────────────────────────────────────────────────────
// The bands are per scale: 2025 uses 7 for the 7-9 band, 2010 spells it 7-9.
// They are never mixed.

export const LEVELS_2025 = ['1', '2', '3', '4', '5', '6', '7'] as const;
export const LEVELS_2010 = ['1', '2', '3', '4', '5', '6', '7-9'] as const;

export function levelBands(scale: GrammarScale): readonly string[] {
  return scale === '2025' ? LEVELS_2025 : LEVELS_2010;
}

/** The band as the syllabus prints it: 2025's `7` is the 7-9 band. */
export function levelLabel(scale: GrammarScale, level: string): string {
  return scale === '2025' && level === '7' ? '7-9' : level;
}

export function rowLevel(scale: GrammarScale, row: GrammarRow): string {
  return scale === '2025'
    ? String((row as GrammarItem2025).hsk_2025_level)
    : (row as GrammarBank2010).level;
}

// ── Row accessors (the per-scale field map) ───────────────────────────────

/** Stable key for routing: the 2025 item id, or the bank's own row id.
 *  A 2010 `code` is not unique (one code spans several structures), so the
 *  route carries the row id and the code is what the reader sees. */
export function rowKey(scale: GrammarScale, row: GrammarRow): string {
  return row.id;
}

/** What the reader sees in the id column and the detail header. */
export function rowCode(scale: GrammarScale, row: GrammarRow): string {
  return scale === '2025' ? row.id : (row as GrammarBank2010).code;
}

export function rowTitle(scale: GrammarScale, row: GrammarRow): string {
  return scale === '2025'
    ? ((row as GrammarItem2025).title || (row as GrammarItem2025).grammar_point)
    : (row as GrammarBank2010).structure;
}

export function rowGloss(scale: GrammarScale, row: GrammarRow): string {
  return scale === '2025'
    ? (row as GrammarItem2025)['2010_structure_english']
    : (row as GrammarBank2010).english;
}

export function rowLectureUrl(scale: GrammarScale, row: GrammarRow): string {
  return scale === '2025'
    ? (row as GrammarItem2025)['2010_lecture_url']
    : (row as GrammarBank2010).url;
}

/** `\n`-separated for 2025 items, one sentence for 2010 rows. */
export function rowExamples(scale: GrammarScale, row: GrammarRow): string[] {
  const text = scale === '2025'
    ? (row as GrammarItem2025).examples
    : (row as GrammarBank2010).example;
  return (text || '').split('\n').map((s) => s.trim()).filter(Boolean);
}

/** The 2025 category trail (empty for the 2010 scale, which has none). */
export function rowCategories(row: GrammarRow): string[] {
  if (!is2025(row)) return [];
  return [row.category_1, row.category_2, row.category_3].filter(Boolean);
}

/** 2025 only: the audit trail from syllabus category down to the split source. */
export function rowBreadcrumb(row: GrammarRow): string[] {
  if (!is2025(row)) return [];
  const parts = [row.category_1, row.category_2, row.category_3, row.source_grammar_point];
  return parts.map((p) => (p || '').trim()).filter(Boolean);
}

/**
 * The pattern whose literal words are highlighted in the examples.
 *
 * `structure` is the human-readable form (`V 好`, `一 + M + N + 也／都 + 不 +
 * V`); the bank's `pattern` is the wildcard form (`*好`, `一*也不*`), which has
 * no literal words to highlight, so it is not used here.
 */
export function rowPattern(scale: GrammarScale, row: GrammarRow): string {
  if (scale === '2025') {
    const item = row as GrammarItem2025;
    return item['2010_structure'] || item.grammar_point;
  }
  const bank = row as GrammarBank2010;
  return bank.structure || bank.pattern;
}

const CJK_RUN = /[\u4e00-\u9fff]+/g;
// `*……+／/` separate slots; the text after the first one is not the term.
const PLACEHOLDER = /[*+／/]|……|\.\.\./;

/** Grammatical role labels: not words, so a dictionary lookup is useless. */
export const SLOT_LABELS = new Set([
  '主语', '谓语', '宾语', '定语', '状语', '补语', '中心语', '修饰语',
  '名词', '动词', '形容词', '副词', '数量短语', '名词性短语',
  '动词性短语', '形容词性短语', '主谓短语', '介词短语', '量词',
]);

/**
 * The word the dictionary panel looks up, derived from the pattern.
 *
 * Take the leading CJK run before the first placeholder (`即使*也*` → `即使`,
 * `把 + O + V + result` → `把`). A wildcard-first pattern (`*好`) has no run
 * before the placeholder, so the first run of the whole string is used instead
 * (`好`) — otherwise every wildcard row would lose its term.
 *
 * Returns `null` for a bare slot label (`主语+把+宾语…` → `主语`): there is no
 * dictionary entry for it, so the panel is hidden rather than sending the
 * learner to a useless page.
 */
export function lookupTerm(scale: GrammarScale, row: GrammarRow): string | null {
  const pattern = rowPattern(scale, row);
  const head = pattern.split(PLACEHOLDER)[0] ?? '';
  const first = (head.match(CJK_RUN) ?? [])[0]
    || (pattern.match(CJK_RUN) ?? [])[0]
    || '';
  if (!first) return null;
  return SLOT_LABELS.has(first) ? null : first;
}

/** Literal words of the pattern, for `TokenizedText`'s `highlightTerms`. */
export function highlightForms(scale: GrammarScale, row: GrammarRow): string[] {
  const runs = rowPattern(scale, row).match(CJK_RUN) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const run of runs) {
    if (SLOT_LABELS.has(run) || seen.has(run)) continue;
    seen.add(run);
    out.push(run);
  }
  return out;
}

// ── Keyword search ────────────────────────────────────────────────────────

/** Fields the free-text keyword matches, per scale. */
export const KEYWORD_FIELDS_2025 = [
  'id', 'grammar_point', 'source_grammar_point', 'examples', '2010_code',
  '2010_structure', '2010_structure_english', '2010_wildcard', '2010_review',
  '2010_example', '2010_example_english',
] as const;

export const KEYWORD_FIELDS_2010 = [
  'id', 'code', 'structure', 'pattern', 'pinyin', 'english', 'review',
  'example', 'exampleTranslation',
] as const;

export function keywordFields(scale: GrammarScale): readonly string[] {
  return scale === '2025' ? KEYWORD_FIELDS_2025 : KEYWORD_FIELDS_2010;
}

function fieldValue(row: GrammarRow, field: string): string {
  const value = (row as unknown as Record<string, unknown>)[field];
  return typeof value === 'string' ? value : String(value ?? '');
}

// ── Filters ───────────────────────────────────────────────────────────────

export type LectureFilter = 'any' | 'has' | 'none';

export interface GrammarFilters {
  scale: GrammarScale;
  level: string;
  q: string;
  field: string;
  category1: string;
  category2: string;
  category3: string;
  lecture: LectureFilter;
}

export const EMPTY_FILTERS: Omit<GrammarFilters, 'scale'> = {
  level: '', q: '', field: '', category1: '', category2: '', category3: '',
  lecture: 'any',
};

/** True when a filter other than the category one is narrowing the list. The
 *  category tree then falls back to the flat list, because grouping a filtered
 *  result duplicates rows across branches. */
export function hasNonCategoryFilter(f: GrammarFilters): boolean {
  return Boolean(f.q || f.level) || f.lecture !== 'any';
}

export function matchesFilters(
  scale: GrammarScale,
  row: GrammarRow,
  f: GrammarFilters,
): boolean {
  if (f.level && rowLevel(scale, row) !== f.level) return false;

  if (scale === '2025') {
    // Compare the *compacted* path, not the raw columns. The syllabus leaves a
    // level blank in places (`动作的态` has no `category_2`; `变化态` sits in
    // `category_3`), and the tree builds its nodes from the compacted path, so a
    // positional field comparison would match nothing and empty the list.
    const wanted = [f.category1, f.category2, f.category3].filter(Boolean);
    if (wanted.length > 0) {
      const path = rowCategories(row);
      if (!wanted.every((part, index) => path[index] === part)) return false;
    }
  }

  if (f.lecture !== 'any') {
    const hasLecture = Boolean(rowLectureUrl(scale, row));
    if (f.lecture === 'has' && !hasLecture) return false;
    if (f.lecture === 'none' && hasLecture) return false;
  }

  if (f.q) {
    const needle = f.q.toLowerCase();
    const fields = f.field ? [f.field] : keywordFields(scale);
    const hit = fields.some((field) => fieldValue(row, field).toLowerCase().includes(needle));
    if (!hit) return false;
  }

  return true;
}

/** Numeric-aware compare so `2.10` sorts after `2.9` and `10` after `9`. */
export function naturalCompare(a: string, b: string): number {
  const pa = a.split(/(\d+)/);
  const pb = b.split(/(\d+)/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = Number(x);
    const ny = Number(y);
    if (!Number.isNaN(nx) && !Number.isNaN(ny)) {
      if (nx !== ny) return nx - ny;
    } else if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

const LEVEL_ORDER: Record<string, number> = Object.fromEntries(
  LEVELS_2010.map((lv, i) => [lv, i]),
);

/** Level band, then the point's own id/code. */
export function sortRows(scale: GrammarScale, rows: GrammarRow[]): GrammarRow[] {
  return [...rows].sort((a, b) => {
    const la = LEVEL_ORDER[rowLevel(scale, a)] ?? 99;
    const lb = LEVEL_ORDER[rowLevel(scale, b)] ?? 99;
    if (la !== lb) return la - lb;
    return naturalCompare(rowCode(scale, a), rowCode(scale, b))
      || naturalCompare(rowKey(scale, a), rowKey(scale, b));
  });
}

export function filterRows(
  scale: GrammarScale,
  rows: GrammarRow[],
  f: GrammarFilters,
): GrammarRow[] {
  return sortRows(scale, rows.filter((row) => matchesFilters(scale, row, f)));
}

// ── Category tree (2025 only) ─────────────────────────────────────────────

export interface CategoryNode {
  name: string;
  /** The category path from level 1 down to this node, e.g. ['词类','代词']. */
  path: string[];
  count: number;
  children: CategoryNode[];
  /** Items whose deepest category is this node — the leaf's points. */
  rows: GrammarItem2025[];
}

/**
 * Three-level tree over `category_1 → category_2 → category_3`.
 *
 * An item with a blank deeper category belongs to the deepest node it does
 * have, so nothing is dropped by a gap in the syllabus labels.
 */
export function buildCategoryTree(items: GrammarItem2025[]): CategoryNode[] {
  const roots: CategoryNode[] = [];
  const index = new Map<string, CategoryNode>();

  const nodeFor = (parent: CategoryNode | null, list: CategoryNode[], name: string, path: string[]) => {
    const key = path.join('\u0000');
    const existing = index.get(key);
    if (existing) return existing;
    const node: CategoryNode = { name, path, count: 0, children: [], rows: [] };
    index.set(key, node);
    list.push(node);
    return node;
  };

  for (const item of items) {
    const path = rowCategories(item);
    if (path.length === 0) continue;
    let parent: CategoryNode | null = null;
    let list = roots;
    let node: CategoryNode | null = null;
    for (let i = 0; i < path.length; i++) {
      node = nodeFor(parent, list, path[i]!, path.slice(0, i + 1));
      parent = node;
      list = node.children;
    }
    node!.rows.push(item);
  }

  const count = (node: CategoryNode): number => {
    node.count = node.rows.length + node.children.reduce((n, c) => n + count(c), 0);
    node.children.sort((a, b) => naturalCompare(a.name, b.name));
    return node.count;
  };
  roots.forEach(count);
  roots.sort((a, b) => naturalCompare(a.name, b.name));
  return roots;
}

/** The path up to the node that actually holds the item (for the tree filter). */
export function nodeFilterPatch(node: CategoryNode): Pick<GrammarFilters, 'category1' | 'category2' | 'category3'> {
  return {
    category1: node.path[0] ?? '',
    category2: node.path[1] ?? '',
    category3: node.path[2] ?? '',
  };
}

/**
 * Options for one category filter group, cascaded off its parent's choice.
 *
 * Built from the compacted path, like the tree: `level` is a position in
 * `rowCategories(item)`, so a row that skips a syllabus level still offers its
 * label at the level where it actually sits.
 */
export function categoryOptions(
  items: GrammarItem2025[],
  level: 1 | 2 | 3,
  chosen?: { c1?: string; c2?: string },
): string[] {
  const out = new Set<string>();
  for (const item of items) {
    const path = rowCategories(item);
    if (chosen?.c1 && path[0] !== chosen.c1) continue;
    if (chosen?.c2 && path[1] !== chosen.c2) continue;
    const value = path[level - 1];
    if (value) out.add(value);
  }
  return [...out].sort(naturalCompare);
}

// ── Detail-route state ────────────────────────────────────────────────────
// The browser keeps its filters in component state (a native screen has no
// shareable query string), but the detail route receives `scale` and `return` so
// it can order the neighbours and the back action can restore the filters if the
// list had to mount fresh (a deep link).

export type GrammarView = 'list' | 'categories';

export const QUERY = {
  scale: 'scale',
  level: 'level',
  q: 'q',
  field: 'field',
  category1: 'category_1',
  category2: 'category_2',
  category3: 'category_3',
  lecture: 'lecture',
  view: 'view',
  returnTo: 'return',
  restore: 'restore',
} as const;

/** Parse a `k=v&k=v` string into a plain record (no URLSearchParams in RN). */
export function parseQuery(query: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!query) return out;
  for (const part of query.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const rawKey = eq === -1 ? part : part.slice(0, eq);
    const key = safeDecode(rawKey);
    if (!key) continue;
    out[key] = eq === -1 ? '' : safeDecode(part.slice(eq + 1).replace(/\+/g, ' '));
  }
  return out;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function filtersFromQuery(
  query: string | null | undefined,
  fallbackScale: GrammarScale,
): { filters: GrammarFilters; view: GrammarView } {
  const params = parseQuery(query);
  const rawScale = params[QUERY.scale];
  const scale: GrammarScale = rawScale === '2010' ? '2010' : rawScale === '2025' ? '2025' : fallbackScale;
  const lecture = params[QUERY.lecture];
  const level = params[QUERY.level] ?? '';
  return {
    filters: {
      scale,
      level: (levelBands(scale) as readonly string[]).includes(level) ? level : '',
      q: params[QUERY.q] ?? '',
      field: params[QUERY.field] ?? '',
      category1: params[QUERY.category1] ?? '',
      category2: params[QUERY.category2] ?? '',
      category3: params[QUERY.category3] ?? '',
      lecture: lecture === 'has' || lecture === 'none' ? lecture : 'any',
    },
    view: params[QUERY.view] === 'categories' ? 'categories' : 'list',
  };
}

/** Build the query string for a filter state, omitting defaults. */
export function filtersToQuery(filters: GrammarFilters, view: GrammarView): string {
  const params: string[] = [];
  const set = (key: string, value: string) => {
    if (value) params.push(`${key}=${encodeURIComponent(value)}`);
  };
  params.push(`${QUERY.scale}=${filters.scale}`);
  set(QUERY.level, filters.level);
  set(QUERY.q, filters.q);
  set(QUERY.field, filters.field);
  set(QUERY.category1, filters.category1);
  set(QUERY.category2, filters.category2);
  set(QUERY.category3, filters.category3);
  if (filters.lecture !== 'any') set(QUERY.lecture, filters.lecture);
  if (view === 'categories') set(QUERY.view, view);
  return params.join('&');
}

/** The mobile browser route (inside the Study tab group). */
export const GRAMMAR_ROUTE = '/(tabs)/(vocab)/grammar';

/**
 * The href of one point's detail route, carrying the list state back.
 *
 * Relative to the app root rather than the current screen, because the browser
 * itself lives at `/grammar`, so a relative `grammar/<id>` would nest.
 */
export function detailPath(id: string, scale: GrammarScale, listQuery: string): string {
  const params: string[] = [`${QUERY.scale}=${scale}`];
  if (listQuery) params.push(`${QUERY.returnTo}=${encodeURIComponent(listQuery)}`);
  return `${GRAMMAR_ROUTE}/${encodeURIComponent(id)}?${params.join('&')}`;
}

/** The browser route, optionally restoring a filtered list (`restore` query). */
export function browserPath(restore?: string | null): string {
  return restore ? `${GRAMMAR_ROUTE}?${QUERY.restore}=${encodeURIComponent(restore)}` : GRAMMAR_ROUTE;
}

/**
 * The matched 2010 point of a 2025 item, as a label + detail path (SPEC-119 § Detail page).
 *
 * A chip / detail view only knows the bank row's id (`matched_bank_id`, resolved server-side by
 * the per-id endpoint) and the label it printed (`2010_code` + `2010_structure`), so this is the
 * one place both the browser's detail route and the Focus on Form dialog build the link from.
 */
export function matchedBankTarget(
  row: GrammarItemRow,
  returnQuery = '',
): { label: string; path: string } | null {
  if (!row.matched_bank_id) return null;
  const label = [row['2010_code'], row['2010_structure']].map((part) => (part || '').trim()).filter(Boolean).join(' ');
  if (!label) return null;
  return { label, path: detailPath(row.matched_bank_id, '2010', returnQuery) };
}

/** The list state a detail visit arrived from, if any. */
export function returnedQuery(params: { [QUERY.returnTo]?: string | string[] }): string | null {
  const value = params[QUERY.returnTo];
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}
