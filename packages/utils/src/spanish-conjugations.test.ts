import { describe, expect, it } from 'vitest';
import { spanishConjugations } from './spanish-conjugations';

describe('Spanish conjugation layout', () => {
  it('groups moods without repeating raw mood labels and separates gerunds', () => {
    const groups = spanishConjugations([
      { table: 'PRESENT', field: '1_SG_INDICATIVE', form: 'veo' },
      { table: 'PRESENT', field: 'INDICATIVE', form: 'viendo' },
      { table: 'PAST', field: '1_PL_INDICATIVE', form: 'veíamos' },
      { table: 'PRESENT SUBJUNCTIVE', field: '1_SG_SUBJUNCTIVE', form: 'vea' },
      { table: 'IMPERATIVE', field: '2_SG_IMPERATIVE', form: 've' },
      { table: 'PARTICIPLE', field: 'PAST', form: 'visto' },
    ]);
    expect(groups.Indicativo.map(r => [r.table, r.field, r.form])).toEqual([
      ['Presente', 'yo', 'veo'], ['Imperfecto', 'nosotros', 'veíamos'],
    ]);
    expect(groups.Subjuntivo[0]?.field).toBe('yo');
    expect(groups.Imperativo[0]?.field).toBe('tú');
    expect(groups['Formas no personales'].map(r => r.field)).toEqual(['Gerundio', 'Participio']);
  });
});
