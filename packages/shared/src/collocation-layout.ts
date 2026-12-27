/** SPEC-148: column geometry derives from content width, never device class.
 * Each group retains room for the phrase action and a wrapping text column.
 */
export const COLLOCATION_COLUMN_GAP = 16;
export const COLLOCATION_BASE_MIN_WIDTH = 200;
export function collocationMinimumWidth(textScale = 1): number {
  return COLLOCATION_BASE_MIN_WIDTH * Math.max(1, textScale);
}
export function collocationColumnCount(width: number, textScale = 1): 1 | 2 {
  return width >= 2 * collocationMinimumWidth(textScale) + COLLOCATION_COLUMN_GAP ? 2 : 1;
}

/** Read-only Design Workbench examples; never query corpus/translation APIs. */
export const COLLOCATION_LAYOUT_SPECIMENS = [
  { title: 'Modifiers of galería', phrase: 'galería fotográfica', translation: '**gallery** of photographs' },
  { title: 'Verbs with galería', phrase: 'galería abre sus puertas', translation: 'the **gallery** opens its doors' },
  { title: 'Prepositions', phrase: 'en una galería de arte contemporáneo', translation: 'in a contemporary art **gallery**' },
] as const;
