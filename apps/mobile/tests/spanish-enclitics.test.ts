/**
 * SPEC-141 Stage 5 — lightweight offline Spanish enclitic resolver.
 *
 * The shared parity corpus is generated from the server's verified Stage 2
 * decomposition (`zerotohero-python-server/eval/spanish/enclitic_parity.py`)
 * against the real offline export table. Every case must agree.
 */
import { describe, expect, it } from 'vitest';
import {
  decomposeSpanishEnclitic,
  generateSpanishEnclitic,
  resolveSpanishEnclitic,
} from '../lib/spanish-enclitics';
import { loadEncliticParity } from './spanish-enclitics-parity';

const parity = loadEncliticParity();
const table = new Map(Object.entries(parity.lookup));
const lookup = (surface: string) => table.get(surface);

describe('SPEC-141 offline Spanish enclitics', () => {
  it('matches the server decomposition on the shared corpus', () => {
    const mismatches: Array<{ surface: string; expected: string[]; actual: string[] }> = [];
    for (const item of parity.cases) {
      const actual = resolveSpanishEnclitic(item.surface, lookup);
      if (JSON.stringify(actual) !== JSON.stringify(item.lemmas)) {
        mismatches.push({ surface: item.surface, expected: item.lemmas, actual });
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('covers the acceptance and irregular forms', () => {
    expect(resolveSpanishEnclitic('unirte', lookup)).toEqual(['unir']);
    expect(resolveSpanishEnclitic('hacerlo', lookup)).toEqual(['hacer']);
    expect(resolveSpanishEnclitic('suscribiéndote', lookup)).toEqual(['suscribir']);
    expect(resolveSpanishEnclitic('dímelo', lookup)).toEqual(['decir']);
    expect(resolveSpanishEnclitic('vámonos', lookup)).toEqual(['ir']);
    expect(resolveSpanishEnclitic('concédeles', lookup)).toEqual(['conceder']);
    expect(resolveSpanishEnclitic('CONCEDELES', lookup)).toEqual(['conceder']);
  });

  it('rejects false splits and missing host evidence', () => {
    for (const word of ['arte', 'parte', 'muerte', 'clase']) {
      expect(resolveSpanishEnclitic(word, lookup)).toEqual([]);
    }
    expect(resolveSpanishEnclitic('unirte', () => undefined)).toEqual([]);
    // An ineligible finite host cannot carry a clitic chain.
    expect(resolveSpanishEnclitic('bailabate', lookup)).toEqual([]);
  });

  it('is case- and NFC/NFD-insensitive', () => {
    expect(resolveSpanishEnclitic('DÍMELO', lookup)).toEqual(['decir']);
    expect(resolveSpanishEnclitic('Unirte', lookup)).toEqual(['unir']);
    expect(resolveSpanishEnclitic('suscribiéndote'.normalize('NFD'), lookup)).toEqual(['suscribir']);
  });

  it('regenerates the original surface from every accepted analysis', () => {
    for (const surface of ['unirte', 'hacerlo', 'suscribiéndote', 'dímelo', 'vámonos']) {
      const analyses = decomposeSpanishEnclitic(surface, lookup);
      expect(analyses.length).toBeGreaterThan(0);
      for (const analysis of analyses) {
        expect(generateSpanishEnclitic(analysis.host, analysis.chain)).toBe(surface);
      }
    }
  });
});
