import type { InflectedForm } from '@langplayer/shared';

export const SPANISH_MOODS = ['Indicativo', 'Subjuntivo', 'Imperativo', 'Formas no personales'] as const;
export type SpanishMood = typeof SPANISH_MOODS[number];
const persons: Record<string, string> = {
  '1_SG': 'yo', '2_SG': 'tú', '3_SG': 'él/ella/usted',
  '1_PL': 'nosotros', '2_PL': 'vosotros', '3_PL': 'ellos/ustedes',
};

export function spanishConjugations(forms: readonly InflectedForm[]) {
  const groups: Record<SpanishMood, InflectedForm[]> = {
    Indicativo: [], Subjuntivo: [], Imperativo: [], 'Formas no personales': [],
  };
  for (const row of forms) {
    if (!row.form || row.table === 'head') continue;
    const match = /^(\d_(?:SG|PL))_(INDICATIVE|SUBJUNCTIVE|IMPERATIVE)$/.exec(row.field);
    const table = row.table.toUpperCase();
    if (table === 'PRESENT' && row.field === 'INDICATIVE') {
      groups['Formas no personales'].push({ ...row, table: 'Formas no personales', field: 'Gerundio' });
    } else if (table === 'PARTICIPLE' || table === 'INFINITIVE') {
      groups['Formas no personales'].push({ ...row, table: 'Formas no personales', field: table === 'PARTICIPLE' ? 'Participio' : 'Infinitivo' });
    } else {
      const mood = table.includes('SUBJUNCTIVE') || match?.[2] === 'SUBJUNCTIVE' ? 'Subjuntivo'
        : table.includes('IMPERATIVE') || match?.[2] === 'IMPERATIVE' ? 'Imperativo' : 'Indicativo';
      const labels: Record<string, string> = {
        PRESENT: 'Presente', PAST: 'Imperfecto', PRETERITE: 'Pretérito', FUTURE: 'Futuro', CONDITIONAL: 'Condicional',
        'PRESENT SUBJUNCTIVE': 'Presente', 'IMPERFECT SUBJUNCTIVE': 'Imperfecto', IMPERATIVE: 'Imperativo',
      };
      groups[mood].push({ ...row, table: labels[table] ?? row.table, field: match ? persons[match[1]!] ?? row.field : row.field });
    }
  }
  return groups;
}
