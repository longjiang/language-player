import { describe, it, expect } from 'vitest';
import { tokenMatchesAnyTerm, tokenMatchesAnyForm, tokenMatchesReviewTarget, markReviewTranslationText } from './highlight-match';

const inflected = {
  text: '押し切られ',
  lemmas: [{ lemma: '押し切る' }, { lemma: 'れる' }],
};

describe('highlight-match (SPEC-066 inflected saved-word highlighting)', () => {
  it('matches the surface form exactly', () => {
    expect(tokenMatchesAnyTerm(inflected, ['押し切られ'])).toBe(true);
    expect(tokenMatchesAnyTerm(inflected, ['押し切る'])).toBe(true); // via lemma
    expect(tokenMatchesAnyTerm(inflected, ['押し切られた'])).toBe(false);
    expect(tokenMatchesAnyTerm(inflected, undefined)).toBe(false);
  });

  it('matches saved forms through lemmas for inflected tokens', () => {
    const saved = new Set(['押し切る', '押し切られる']);
    expect(tokenMatchesAnyForm(inflected, saved)).toBe(true);
    expect(tokenMatchesAnyForm(inflected, new Set(['押し切られた']))).toBe(false);
    expect(tokenMatchesAnyForm(inflected, undefined)).toBe(false);
  });

  it('matches lowercased saved forms (set contract) and exact casing', () => {
    const token = { text: 'Tokyo', lemmas: [{ lemma: 'tokyo' }] };
    expect(tokenMatchesAnyForm(token, new Set(['tokyo']))).toBe(true);
    expect(tokenMatchesAnyForm(token, new Set(['Tokyo']))).toBe(true);
  });
});

describe('review target isolation', () => {
  it('does not highlight a substring in the reported Spanish context', () => {
    const par = { text: 'par', lemmas: [{ lemma: 'par' }] };
    const transparentes = { text: 'transparentes', lemmas: [{ lemma: 'transparente' }] };
    expect(tokenMatchesReviewTarget(par, ['par'], 'es')).toBe(true);
    expect(tokenMatchesReviewTarget(transparentes, ['par'], 'es')).toBe(false);
    expect(tokenMatchesReviewTarget({ text: 'Par', lemmas: [] }, ['par'], 'es')).toBe(true);
  });

  it('premarks ONLY the real target so stale two-marker translations use a different cache key', () => {
    const source = 'Asimismo, llevaba a beber al par de vacas y borregos de mi tío a los arroyos de aguas transparentes que descendían de las montañas.';
    const marked = markReviewTranslationText(source, 'par', 'es');
    expect(marked).toBe(source.replace('al par ', 'al **par** '));
    expect(marked).not.toContain('**transparentes**');
    expect(markReviewTranslationText(source.replace('transparentes', '**transparentes**'), 'par', 'es')).toBe(marked);
    expect(markReviewTranslationText('las aguas transparentes', 'par', 'es')).toBeUndefined();
  });

  it('preserves phrase matching, accents and inflected/non-spaced forms', () => {
    expect(markReviewTranslationText('Estaba por llegar y luego se fue.', 'estaba por', 'es')).toBe('**Estaba por** llegar y luego se fue.');
    expect(markReviewTranslationText('Veo días y radios.', 'día', 'es')).toBeUndefined();
    expect(tokenMatchesReviewTarget(inflected, ['押し切る'], 'ja')).toBe(true);
    expect(tokenMatchesReviewTarget({ text: '武侠片', lemmas: [] }, ['武侠'], 'zh')).toBe(true);
    expect(markReviewTranslationText('我喜欢武侠片。', '武侠', 'zh')).toBe('我喜欢**武侠**片。');
  });
});
