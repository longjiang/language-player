/**
 * SPEC-141 Stage 5 — the Spanish enclitic resolver inside the offline tokenizer.
 *
 * Mocks the lemma-table module with the real offline export entries needed for
 * the acceptance forms, then runs the local fallback chain end to end.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/tokenizer-db', async () => {
  const { loadEncliticParity } = await import('./spanish-enclitics-parity');
  const parity = loadEncliticParity();
  const table = new Map<string, string[]>(Object.entries({
    ...parity.lookup,
    unid: ['unir'],
    haced: ['hacer'],
    suscribiendo: ['suscribir'],
    vamos: ['ir'],
    sacas: ['saca', 'sacar'],
    desayunamos: ['desayunar'],
    raptaban: ['raptar'],
  }));
  return {
    hasLemmaTable: async (l2: string) => l2 === 'es',
    isLemmaTableCurrent: async (l2: string) => l2 === 'es',
    lookupLemmasBatch: async (_l2: string, words: string[]) => {
      const out = new Map<string, string[]>();
      for (const word of words) {
        const hit = table.get(word);
        if (hit) out.set(word, hit);
      }
      return out;
    },
    downloadLemmaTable: async () => true,
  };
});

import { runLocalFallbackRaw } from '../lib/tokenizer';

describe('SPEC-141 offline tokenizer integration', () => {
  beforeAll(async () => {
    // Resolve the async mock factory before the tokenizer's dynamic import.
    await import('@/lib/tokenizer-db');
  });

  it('returns the verified base verb for an attached form', async () => {
    const tokens = await runLocalFallbackRaw('unirte a nuestra membresía', 'es');
    const token = tokens.find((item) => item.text === 'unirte');
    expect(token?.lemmas.map((lemma) => lemma.lemma)).toEqual(['unir']);
    expect(token?.source).toBe('spanish-enclitic');
  });

  it('keeps the existing table result for a surface that is in the table', async () => {
    const tokens = await runLocalFallbackRaw('Las sacas de correo', 'es');
    const token = tokens.find((item) => item.text === 'sacas');
    expect(token?.lemmas.map((lemma) => lemma.lemma)).toEqual(['saca', 'sacar']);
    expect(token?.source).toBe('lemma-table');
  });

  it('leaves an ordinary missing word as surface', async () => {
    const tokens = await runLocalFallbackRaw('palabra inventada', 'es');
    const token = tokens.find((item) => item.text === 'palabra');
    expect(token?.lemmas.map((lemma) => lemma.lemma)).toEqual(['palabra']);
  });

  it('resolves the word without an attached OCR footnote marker', async () => {
    const tokens = await runLocalFallbackRaw('raptaban¹² y violaban¹³', 'es');
    const token = tokens.find((item) => item.text === 'raptaban¹²');
    expect(token?.lemmas.map((lemma) => lemma.lemma)).toEqual(['raptar']);
  });
});
