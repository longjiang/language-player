import { PYTHON_API_URL } from '@/lib/api-url';
import { log } from '@/lib/logger';

/**
 * One HSK 2025 grammar item, as `GET /grammar/items/<id>` returns it (SPEC-121).
 *
 * This is the Flask payload, not a second data model: the Focus on Form panel renders a chip's
 * row and needs no more than these fields. The web keeps the full row type in
 * `apps/web/src/lib/grammar.ts` because its browser filters across every column; the mobile
 * app has no browser yet (SPEC-119 § Non-goals), so only the detail view's fields are named.
 */
export interface GrammarItemRow {
  id: string;
  hsk_2025_level: number;
  grammar_point: string;
  title: string;
  source_grammar_point: string;
  category_1: string;
  category_2: string;
  category_3: string;
  examples: string;
  '2010_code': string;
  '2010_structure': string;
  '2010_structure_english': string;
  '2010_wildcard': string;
  '2010_lecture_url': string;
  /** The bank row `id` the item's 2010 match resolves to; "" when unmatched. */
  matched_bank_id?: string;
}

export function rowTitle(row: GrammarItemRow): string {
  return row.title || row.grammar_point;
}

export function rowGloss(row: GrammarItemRow): string {
  return row['2010_structure_english'];
}

export function rowLectureUrl(row: GrammarItemRow): string {
  return row['2010_lecture_url'];
}

/** `\n`-separated in the syllabus table. */
export function rowExamples(row: GrammarItemRow): string[] {
  return (row.examples || '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function rowBreadcrumb(row: GrammarItemRow): string[] {
  return [row.category_1, row.category_2, row.category_3, row.source_grammar_point]
    .map((part) => (part || '').trim())
    .filter(Boolean);
}

/**
 * The pattern whose literal words are highlighted in the examples — the human-readable
 * `structure`, not the wildcard form (which has no literal words).
 */
export function rowPattern(row: GrammarItemRow): string {
  return row['2010_structure'] || row.grammar_point;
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
 * The word the dictionary panel looks up, derived from the pattern (SPEC-119 § Which term the
 * dictionary looks up) — the same rule the web detail view applies.
 *
 * `即使*也*` → 即使; `把 + O + V + result` → 把; a wildcard-first pattern (`*好`) falls back to
 * its first run. A bare slot label (`主语+把…`) returns null, and the panel is hidden rather
 * than opening five empty tabs.
 */
export function lookupTerm(row: GrammarItemRow): string | null {
  const pattern = rowPattern(row);
  const head = pattern.split(PLACEHOLDER)[0] ?? '';
  const first =
    (head.match(CJK_RUN) ?? [])[0] || (pattern.match(CJK_RUN) ?? [])[0] || '';
  if (!first) return null;
  return SLOT_LABELS.has(first) ? null : first;
}

/** Literal words of the pattern, for `TokenizedText`'s `highlightTerms`. */
export function highlightForms(row: GrammarItemRow): string[] {
  const runs = rowPattern(row).match(CJK_RUN) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const run of runs) {
    if (SLOT_LABELS.has(run) || seen.has(run)) continue;
    seen.add(run);
    out.push(run);
  }
  return out;
}

/**
 * Fetch one item by id, or null.
 *
 * A 404 is an authoring typo (the id is the matched table's item id), so it is logged for the
 * person who can fix it; the chip then renders nothing (SPEC-121 § States).
 */
export async function fetchGrammarItem(itemId: string): Promise<GrammarItemRow | null> {
  try {
    const response = await fetch(
      `${PYTHON_API_URL}/grammar/items/${encodeURIComponent(itemId)}`,
    );
    if (!response.ok) {
      log('[LP Mobile] grammar item %s: HTTP %d', itemId, response.status);
      return null;
    }
    return (await response.json()) as GrammarItemRow;
  } catch (error) {
    log('[LP Mobile] grammar item %s: fetch failed %s', itemId, String(error));
    return null;
  }
}
