import { describe, expect, it } from 'vitest';
import {
  browserPath,
  buildCategoryTree,
  categoryOptions,
  detailPath,
  filterRows,
  filtersFromQuery,
  filtersToQuery,
  hasNonCategoryFilter,
  highlightForms,
  keywordFields,
  levelBands,
  levelLabel,
  lookupTerm,
  naturalCompare,
  nodeFilterPatch,
  parseQuery,
  QUERY,
  returnedQuery,
  rowBreadcrumb,
  rowCategories,
  rowCode,
  rowExamples,
  rowGloss,
  rowKey,
  rowLectureUrl,
  rowLevel,
  rowTitle,
  rowsFor,
  sortRows,
  type GrammarBank2010,
  type GrammarFilters,
  type GrammarItem2025,
  type GrammarItemRow,
} from './grammar';

/**
 * The grammar browser's domain logic on mobile (SPEC-119 § Mobile port).
 *
 * The derivations are the web module's, ported: this file pins that the two platforms agree on
 * which word the dictionary looks up, which rows a filter keeps and how the category tree counts.
 * The SPEC-121 single-row cases are here too, because they share the same functions.
 */

const row = (over: Partial<GrammarItemRow> = {}): GrammarItemRow => ({
  id: '328',
  parent_id: '328',
  hsk_2025_level: 4,
  split_policy: '',
  grammar_point: '不管……，都/也……',
  title: '条件复句 不管……，都/也……',
  source_grammar_point: '不管……，都/也……',
  qualifier: '',
  category_1: '复句',
  category_2: '条件复句',
  category_3: '',
  examples: '不管在什么地方，说话、办事都要有礼貌。\n不管别人怎么说，我也不会改变主意。',
  '2010_code': '4.11.3',
  '2010_structure': '不管……，都/也……',
  '2010_structure_english': 'no matter …',
  '2010_wildcard': '',
  '2010_review': '',
  '2010_example': '',
  '2010_example_english': 'wherever you are, be polite',
  '2010_lecture_url': 'https://example.test/lecture',
  scorer_status: '',
  match_source: '',
  matched_bank_id: '290',
  ...over,
});

const bank = (over: Partial<GrammarBank2010> = {}): GrammarBank2010 => ({
  id: '290',
  level: '4',
  code: '4.11.3',
  structure: '不管……，都/也……',
  pattern: '不管*都*',
  pinyin: 'bùguǎn',
  english: 'no matter …',
  review: '',
  example: '不管在什么地方，说话、办事都要有礼貌。',
  exampleTranslation: 'Wherever you are, be polite.',
  url: 'https://example.test/lecture',
  ...over,
});

const filters = (over: Partial<GrammarFilters> = {}): GrammarFilters => ({
  scale: '2025',
  level: '',
  q: '',
  field: '',
  category1: '',
  category2: '',
  category3: '',
  lecture: 'any',
  ...over,
});

describe('grammar row derivations (SPEC-121 / SPEC-119)', () => {
  it('falls back to grammar_point when the 2025 title is empty', () => {
    expect(rowTitle('2025', row({ title: '' }))).toBe('不管……，都/也……');
  });

  it('splits the examples on newlines and drops blanks', () => {
    expect(rowExamples('2025', row({ examples: '一。\n\n 二。 ' }))).toEqual(['一。', '二。']);
    expect(rowExamples('2025', row({ examples: '' }))).toEqual([]);
  });

  it('drops empty breadcrumb levels', () => {
    expect(rowBreadcrumb(row())).toEqual(['复句', '条件复句', '不管……，都/也……']);
  });

  it('looks up the leading words of the pattern', () => {
    expect(lookupTerm('2025', row())).toBe('不管');
    expect(lookupTerm('2025', row({ '2010_structure': '即使*也*' }))).toBe('即使');
    expect(lookupTerm('2025', row({ '2010_structure': '把 + O + V + result' }))).toBe('把');
  });

  it('falls back to the first CJK run of a wildcard-first pattern', () => {
    expect(lookupTerm('2025', row({ '2010_structure': '*好' }))).toBe('好');
  });

  it('refuses a bare slot label, so no dictionary panel opens for it', () => {
    expect(lookupTerm('2025', row({ '2010_structure': '主语+把+宾语+动词+了' }))).toBeNull();
  });

  it('highlights the pattern’s literal words, once each, without slot labels', () => {
    expect(highlightForms('2025', row({ '2010_structure': '既……，又/也……' }))).toEqual(['既', '又', '也']);
    expect(highlightForms('2025', row({ '2010_structure': '不管……，都/也……' }))).toEqual([
      '不管',
      '都',
      '也',
    ]);
  });
});

describe('grammar 2010 bank rows', () => {
  it('reads each column through the 2010 field map', () => {
    expect(rowCode('2010', bank())).toBe('4.11.3');
    expect(rowKey('2010', bank())).toBe('290');
    expect(rowTitle('2010', bank())).toBe('不管……，都/也……');
    expect(rowGloss('2010', bank())).toBe('no matter …');
    expect(rowLectureUrl('2010', bank())).toBe('https://example.test/lecture');
    expect(rowLevel('2010', bank())).toBe('4');
    expect(rowExamples('2010', bank())).toEqual(['不管在什么地方，说话、办事都要有礼貌。']);
  });

  it('has no categories or breadcrumb — the 2010 bank has neither', () => {
    expect(rowCategories(bank())).toEqual([]);
    expect(rowBreadcrumb(bank())).toEqual([]);
  });

  it('derives the dictionary term from structure, not the wildcard pattern', () => {
    expect(lookupTerm('2010', bank())).toBe('不管');
    expect(lookupTerm('2010', bank({ structure: '即使*也*' }))).toBe('即使');
  });

  it('falls back to the wildcard pattern when structure is empty', () => {
    expect(lookupTerm('2010', bank({ structure: '', pattern: '*好' }))).toBe('好');
  });

  it('picks its rows from the right dataset', () => {
    const data = { items: [row()], bank: [bank()] };
    expect(rowsFor('2025', data)).toHaveLength(1);
    expect(rowsFor('2010', data)[0]).toMatchObject({ id: '290' });
  });
});

describe('levels and sorting', () => {
  it('uses each scale’s own bands', () => {
    expect(levelBands('2025')).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(levelBands('2010')).toEqual(['1', '2', '3', '4', '5', '6', '7-9']);
  });

  it('prints 2025’s 7 as the 7-9 band', () => {
    expect(levelLabel('2025', '7')).toBe('7-9');
    expect(levelLabel('2025', '3')).toBe('3');
    expect(levelLabel('2010', '7-9')).toBe('7-9');
  });

  it('sorts naturally inside a level, so 2.10 follows 2.9', () => {
    expect(naturalCompare('2.9', '2.10')).toBeLessThan(0);
    expect(naturalCompare('9', '10')).toBeLessThan(0);
    const sorted = sortRows('2025', [
      row({ id: '2.10', hsk_2025_level: 2 }),
      row({ id: '9', hsk_2025_level: 1 }),
      row({ id: '2.9', hsk_2025_level: 2 }),
    ]);
    expect(sorted.map((r) => r.id)).toEqual(['9', '2.9', '2.10']);
  });
});

describe('filters', () => {
  const data = {
    items: [
      row({ id: '1', hsk_2025_level: 1 }),
      row({
        id: '2',
        hsk_2025_level: 3,
        '2010_example_english': 'a needle in a haystack',
        '2010_lecture_url': '',
      }),
    ],
    bank: [bank({ id: '290' }), bank({ id: '300', level: '7-9', url: '' })],
  };

  it('matches the keyword across every listed 2025 field', () => {
    expect(keywordFields('2025')).toContain('2010_example_english');
    // A keyword present only in 2010_example_english still finds the row.
    const hits = filterRows('2025', data.items, filters({ q: 'haystack' }));
    expect(hits.map((r) => r.id)).toEqual(['2']);
  });

  it('scopes the keyword to one field when asked', () => {
    expect(filterRows('2025', data.items, filters({ q: 'haystack', field: 'english' }))).toEqual([]);
    expect(
      filterRows('2025', data.items, filters({ q: 'haystack', field: '2010_example_english' })),
    ).toHaveLength(1);
  });

  it('filters by level band per scale', () => {
    expect(filterRows('2025', data.items, filters({ level: '3' })).map((r) => r.id)).toEqual(['2']);
    expect(filterRows('2010', data.bank, filters({ scale: '2010', level: '7-9' }))).toHaveLength(1);
  });

  it('treats the lecture filter as scoped to the picked scale', () => {
    expect(filterRows('2025', data.items, filters({ lecture: 'has' })).map((r) => r.id)).toEqual(['1']);
    expect(filterRows('2025', data.items, filters({ lecture: 'none' })).map((r) => r.id)).toEqual(['2']);
    expect(
      filterRows('2010', data.bank, filters({ scale: '2010', lecture: 'none' })).map((r) => r.id),
    ).toEqual(['300']);
  });

  it('matches the compacted category path, not the raw columns', () => {
    const items = [
      row({ id: 'a', category_1: '动作的态', category_2: '', category_3: '变化态' }),
      row({ id: 'b', category_1: '词类', category_2: '代词', category_3: '' }),
    ];
    expect(rowCategories(items[0]!)).toEqual(['动作的态', '变化态']);
    const hits = filterRows('2025', items, filters({ category1: '动作的态', category2: '变化态' }));
    expect(hits.map((r) => r.id)).toEqual(['a']);
    expect(filterRows('2025', items, filters({ category1: '词类', category2: '代词' })).map((r) => r.id))
      .toEqual(['b']);
    // A positional comparison against the raw columns would have matched nothing here.
    expect(filterRows('2025', items, filters({ category1: '动作的态', category2: '' }))).toHaveLength(1);
  });

  it('tells the browser when a non-category filter is narrowing the list', () => {
    expect(hasNonCategoryFilter(filters())).toBe(false);
    expect(hasNonCategoryFilter(filters({ q: 'x' }))).toBe(true);
    expect(hasNonCategoryFilter(filters({ lecture: 'has' }))).toBe(true);
    expect(hasNonCategoryFilter(filters({ category1: '词类' }))).toBe(false);
  });
});

describe('category tree', () => {
  it('counts a branch’s points and places a blank level at the deepest real node', () => {
    const items = [
      row({ id: '1', category_1: '词类', category_2: '代词', category_3: '' }),
      row({ id: '2', category_1: '词类', category_2: '代词', category_3: '' }),
      row({ id: '3', category_1: '词类', category_2: '名词', category_3: '' }),
      row({ id: '4', category_1: '动作的态', category_2: '', category_3: '变化态' }),
    ];
    const tree = buildCategoryTree(items);
    expect(tree.map((node) => node.name)).toEqual(['动作的态', '词类']);
    expect(tree[1]!.count).toBe(3);
    expect(tree[1]!.children.map((node) => `${node.name}:${node.count}`)).toEqual(['代词:2', '名词:1']);
    // The item with a blank category_2 sits under 变化态, not dropped.
    expect(tree[0]!.children[0]!.rows.map((r) => r.id)).toEqual(['4']);
  });

  it('every node’s filter returns exactly its own count (no tree/list drift)', () => {
    const items = [
      row({ id: '1', category_1: '词类', category_2: '代词' }),
      row({ id: '2', category_1: '词类', category_2: '代词' }),
      row({ id: '3', category_1: '词类', category_2: '名词' }),
    ];
    const walk = (nodes: ReturnType<typeof buildCategoryTree>): void => {
      for (const node of nodes) {
        const patch = nodeFilterPatch(node);
        expect(filterRows('2025', items, filters(patch))).toHaveLength(node.count);
        walk(node.children);
      }
    };
    walk(buildCategoryTree(items));
  });

  it('cascades the category options off the chosen parent', () => {
    const items = [
      row({ id: '1', category_1: '词类', category_2: '代词' }),
      row({ id: '2', category_1: '词类', category_2: '名词' }),
      row({ id: '3', category_1: '复句', category_2: '条件复句' }),
    ];
    expect(categoryOptions(items, 1)).toEqual(['复句', '词类']);
    expect(categoryOptions(items, 2, { c1: '词类' })).toEqual(['代词', '名词']);
    expect(categoryOptions(items, 2, { c1: '复句' })).toEqual(['条件复句']);
  });
});

describe('detail-route state', () => {
  it('round-trips a filter state through the query string', () => {
    const state = filters({
      scale: '2010',
      level: '7-9',
      q: '不管',
      field: 'structure',
      lecture: 'has',
    });
    const query = filtersToQuery(state, 'categories');
    const parsed = filtersFromQuery(query, '2025');
    expect(parsed.filters).toEqual(state);
    expect(parsed.view).toBe('categories');
    expect(parseQuery(query)[QUERY.q]).toBe('不管');
  });

  it('omits defaults and rejects a band that is not on the scale', () => {
    expect(filtersToQuery(filters(), 'list')).toBe('scale=2025');
    // 2010 spells it 7-9; a 2025 `7` must not survive into the 2010 filters.
    expect(filtersFromQuery('scale=2010&level=7', '2025').filters.level).toBe('');
    expect(filtersFromQuery('scale=2010&level=7-9', '2025').filters.level).toBe('7-9');
  });

  it('carries the list state into the detail route and back out', () => {
    const listQuery = filtersToQuery(filters({ q: '把' }), 'list');
    const href = detailPath('290', '2010', listQuery);
    expect(href).toContain('/(tabs)/(vocab)/grammar/290?');
    expect(href).toContain('scale=2010');
    const params = parseQuery(href.split('?')[1] ?? '');
    expect(returnedQuery(params as { return?: string })).toBe(listQuery);
  });

  it('builds the browser route with and without a restore state', () => {
    expect(browserPath()).toBe('/(tabs)/(vocab)/grammar');
    expect(browserPath('scale=2025&q=%E6%8A%8A')).toBe(
      '/(tabs)/(vocab)/grammar?restore=scale%3D2025%26q%3D%25E6%258A%258A',
    );
  });

  it('survives a malformed query instead of throwing', () => {
    expect(parseQuery('q=%E6%8A&nope&scale=2025')).toEqual({ q: '%E6%8A', nope: '', scale: '2025' });
    expect(filtersFromQuery('q=%zz&scale=2025', '2025').filters.q).toBe('%zz');
  });
});
