/**
 * The two syllabus scales the grammar browser can show (SPEC-119).
 *
 * A separate module so both the data layer and the URL helpers can name the
 * type without importing the whole domain module (which pulls in the row
 * types and the filter logic).
 */
export type GrammarScale = '2025' | '2010';

export const GRAMMAR_SCALES: readonly GrammarScale[] = ['2025', '2010'];

export const DEFAULT_SCALE: GrammarScale = '2025';

export function isScale(value: string | null | undefined): value is GrammarScale {
  return value === '2025' || value === '2010';
}

/** Grammar data exists for Chinese only (SPEC-119 § Non-goals). */
export function supportsGrammar(l2Code: string): boolean {
  return l2Code === 'zh' || l2Code.startsWith('zh-');
}
