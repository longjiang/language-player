import { describe, expect, it } from 'vitest';
import { findSavedLlmPopupQuery, savedLlmPopupId } from './saved-llm-popup-query';

describe('legacy saved popup query identity', () => {
  it('reconstructs the actual reported fincada ID, not the plain lookup hash', () => {
    expect(savedLlmPopupId('es', 'fincada', 'fincada')).toBe('es-4a98503a68a2');
    const word = { forms: ['fincada'], context: { form: 'fincada' } };
    expect(findSavedLlmPopupQuery('es-4a98503a68a2', 'es', word)).toEqual({ text: 'fincada', surface: 'fincada' });
    expect(findSavedLlmPopupQuery('llm-es-4a98503a68a2', 'es', word)).toEqual({ text: 'fincada', surface: 'fincada' });
    expect(findSavedLlmPopupQuery('es-d93278563e48', 'es', word)).toBeUndefined();
  });

  it('reconstructs a distinct saved lemma and encountered surface', () => {
    expect(findSavedLlmPopupQuery('es-7f50f0248654', 'es', {
      forms: ['captar', 'captando'], context: { form: 'captando' },
    })).toEqual({ text: 'captar', surface: 'captando' });
  });

  it('matches Python JSON ASCII escaping for accents, CJK and surrogate pairs', () => {
    expect(savedLlmPopupId('es', 'veía', 'veía')).toBe('es-aecd3326ba66');
    expect(savedLlmPopupId('zh', '骑士', '骑士')).toBe('zh-1c2b7a66f87c');
    expect(savedLlmPopupId('ja', '𠮷', '𠮷')).toBe('ja-76655abb1da8');
  });

  it('does not generate candidates for unrelated or unknown IDs', () => {
    const word = { forms: ['fincada'], context: { form: 'fincada' } };
    expect(findSavedLlmPopupQuery('w123', 'es', word)).toBeUndefined();
    expect(findSavedLlmPopupQuery('es-123456789abc', 'es', word)).toBeUndefined();
    expect(findSavedLlmPopupQuery('unknown', 'es', word)).toBeUndefined();
  });
});
