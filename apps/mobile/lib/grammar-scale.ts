/**
 * The two syllabus scales the grammar browser can show (SPEC-119 § Mobile port).
 *
 * The web app keeps this in `apps/web/src/lib/grammar-scale.ts`; mobile mirrors it so the two
 * platforms name the scales, the bands and the Chinese-only rule the same way. A separate module
 * because both the data layer and the URL helpers need the type without the whole domain module.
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
