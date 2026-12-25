import { describe, expect, it } from 'vitest';
import { verifiedQuoteMatches, findVerifiedBlockQuote } from './saved-source-navigation';

describe('saved source exact quote verification', () => {
  it('accepts NFC and whitespace equivalents while retaining UTF-16 ranges', () => {
    const text = 'prefix cafe\u0301\n  azul suffix';
    const match = verifiedQuoteMatches(text, 'café azul');
    expect(match).toHaveLength(1);
    expect(text.slice(match[0]!.start, match[0]!.end)).toBe('cafe\u0301\n  azul');
  });
  it('does not treat changed case, punctuation or missing quote as a match', () => {
    expect(verifiedQuoteMatches('Hola, mundo', 'hola, mundo')).toEqual([]);
    expect(verifiedQuoteMatches('Hola, mundo', 'Hola mundo')).toEqual([]);
    expect(verifiedQuoteMatches('hola', '')).toEqual([]);
  });
  it('prefers the verified hinted block, then first saved quote in reading order', () => {
    const blocks = [{kind:'text',text:'hola amigo'}, {kind:'image'}, {kind:'text',text:'Otra vez hola amigo'}];
    expect(findVerifiedBlockQuote(blocks,'hola amigo',2)).toEqual({blockIndex:2,start:9,end:19});
    expect(findVerifiedBlockQuote(blocks,'hola amigo',1)).toEqual({blockIndex:0,start:0,end:10});
    expect(findVerifiedBlockQuote(blocks,'adiós',2)).toBeNull();
  });
});
