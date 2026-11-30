import { describe, expect, it } from 'vitest';
import { highlightForms, lookupTerm, rowBreadcrumb, rowExamples, rowTitle, type GrammarItemRow } from './grammar';

/**
 * The derivations the mobile grammar detail view applies to a syllabus row (SPEC-121).
 *
 * They mirror `apps/web/src/lib/grammar.ts`, which the web detail page uses — the two must
 * agree on which word the dictionary looks up, or the same point explains itself differently on
 * the two platforms.
 */
const row = (over: Partial<GrammarItemRow> = {}): GrammarItemRow => ({
  id: '328',
  hsk_2025_level: 4,
  grammar_point: '不管……，都/也……',
  title: '条件复句 不管……，都/也……',
  source_grammar_point: '不管……，都/也……',
  category_1: '复句',
  category_2: '条件复句',
  category_3: '',
  examples: '不管在什么地方，说话、办事都要有礼貌。\n不管别人怎么说，我也不会改变主意。',
  '2010_code': '4.11.3',
  '2010_structure': '不管……，都/也……',
  '2010_structure_english': 'no matter …',
  '2010_wildcard': '',
  '2010_lecture_url': 'https://example.test/lecture',
  matched_bank_id: '290',
  ...over,
});

describe('grammar row derivations (SPEC-121)', () => {
  it('falls back to grammar_point when the title is empty', () => {
    expect(rowTitle(row({ title: '' }))).toBe('不管……，都/也……');
  });

  it('splits the examples on newlines and drops blanks', () => {
    expect(rowExamples(row({ examples: '一。\n\n 二。 ' }))).toEqual(['一。', '二。']);
    expect(rowExamples(row({ examples: '' }))).toEqual([]);
  });

  it('drops empty breadcrumb levels', () => {
    expect(rowBreadcrumb(row())).toEqual(['复句', '条件复句', '不管……，都/也……']);
  });

  it('looks up the leading words of the pattern', () => {
    expect(lookupTerm(row())).toBe('不管');
    expect(lookupTerm(row({ '2010_structure': '即使*也*' }))).toBe('即使');
    expect(lookupTerm(row({ '2010_structure': '把 + O + V + result' }))).toBe('把');
  });

  it('falls back to the first CJK run of a wildcard-first pattern', () => {
    expect(lookupTerm(row({ '2010_structure': '*好' }))).toBe('好');
  });

  it('refuses a bare slot label, so no dictionary panel opens for it', () => {
    expect(lookupTerm(row({ '2010_structure': '主语+把+宾语+动词+了' }))).toBeNull();
  });

  it('highlights the pattern’s literal words, once each, without slot labels', () => {
    expect(highlightForms(row({ '2010_structure': '既……，又/也……' }))).toEqual(['既', '又', '也']);
    expect(highlightForms(row({ '2010_structure': '不管……，都/也……' }))).toEqual([
      '不管',
      '都',
      '也',
    ]);
  });
});
