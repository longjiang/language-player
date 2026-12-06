import { describe, expect, it } from 'vitest';
import { isLatinPhonetic } from './phonetic-script';

/**
 * SPEC-131 R3: only Latin/IPA readings take the phonetic face. These cases are
 * the real readings the API returns (measured 2026-12-06), so a change in the
 * classifier that would send, say, a kana reading to a Latin-only face fails
 * here rather than in a screenshot.
 */
describe('isLatinPhonetic', () => {
  it('accepts French IPA, including the combining-mark nasals', () => {
    expect(isLatinPhonetic('kɔ.lɔ̃b')).toBe(true);
    expect(isLatinPhonetic('fʁwas.mɑ̃, fʁwɑs.mɑ̃')).toBe(true);
    expect(isLatinPhonetic('bʁœ̃')).toBe(true);
  });

  it('accepts Thai and Vietnamese IPA (tone letters, affricates, marks)', () => {
    expect(isLatinPhonetic('sa˨˩.wat̚˨˩.diː˧')).toBe(true);
    expect(isLatinPhonetic('sin˧˧ t͡ɕaːw˨˩')).toBe(true);
  });

  it('accepts romanizations and pinyin', () => {
    expect(isLatinPhonetic('sà-wàt-dii')).toBe(true);
    expect(isLatinPhonetic('ni1 go3')).toBe(true);
    expect(isLatinPhonetic('nǐ hǎo')).toBe(true);
    expect(isLatinPhonetic('ˈɪŋ.ɡlɪʃ')).toBe(true);
  });

  it('rejects readings that need their own script face', () => {
    // Japanese readings pair kana with romaji and the U+A71C downstep.
    expect(isLatinPhonetic('のこりꜜ, nokorí')).toBe(false);
    expect(isLatinPhonetic('おべっか')).toBe(false);
    expect(isLatinPhonetic('ひらがな')).toBe(false);
    expect(isLatinPhonetic('カタカナ')).toBe(false);
  });

  it('rejects other scripts', () => {
    expect(isLatinPhonetic('你好')).toBe(false);
    expect(isLatinPhonetic('안녕')).toBe(false);
    expect(isLatinPhonetic('كتاب')).toBe(false);
    expect(isLatinPhonetic('שלום')).toBe(false);
    expect(isLatinPhonetic('привет')).toBe(false);
    expect(isLatinPhonetic('नमस्ते')).toBe(false);
    expect(isLatinPhonetic('สวัสดี')).toBe(false);
  });

  it('treats empty and punctuation-only input as Latin', () => {
    expect(isLatinPhonetic('')).toBe(true);
    expect(isLatinPhonetic(null)).toBe(true);
    expect(isLatinPhonetic(undefined)).toBe(true);
    expect(isLatinPhonetic('[ ]')).toBe(true);
  });
});
