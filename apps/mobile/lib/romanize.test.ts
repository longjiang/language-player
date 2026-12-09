import { describe, expect, it } from 'vitest';
import { romanize, ROMANIZABLE_LANGS } from './romanize';

describe('romanize', () => {
  it('romanizes Korean with koroman (RR + pronunciation rules)', () => {
    // Corpus mirrors zerotohero-python-server/test_romanize.py — the npm
    // koroman package is the same codebase as the PyPI package the server
    // uses, so these must stay byte-identical to the online API.
    const cases: Record<string, string> = {
      '안녕하세요': 'annyeonghaseyo',
      '사랑해요': 'saranghaeyo',
      '좋아합니다': 'joahamnida',
      '한국어': 'hangugeo',
      '읽다': 'ikda',
      '없다': 'eopda',
      '밟다': 'bapda',
      '국물': 'gungmul',
      '닭고기': 'dakgogi',
      '맛있다': 'masitda',
      '없어요': 'eopseoyo',
      '꽃이': 'kkochi',
      '곧이': 'goji',
      '같이': 'gachi',
      '꽃잎': 'kkonnip',
      '좋아요': 'joayo',
    };
    for (const [text, expected] of Object.entries(cases)) {
      expect(romanize(text, 'ko')).toBe(expected);
    }
  });

  it('passes non-Hangul through in Korean', () => {
    expect(romanize('안녕하세요, 반갑습니다! 123 ABC', 'ko')).toBe(
      'annyeonghaseyo, bangapseumnida! 123 abc',
    );
  });

  it('matches the server Cyrillic char maps', () => {
    expect(romanize('Привет, как дела?', 'ru')).toBe('Privet, kak dela?');
    expect(romanize('Щъркелът лети в небето', 'bg')).toBe('Shtarkelat leti v nebeto');
    expect(romanize('Привіт, як справи? Їжте її ґанок', 'uk')).toBe(
      'Privit, yak spravi? Yizhte yiyi ganok',
    );
  });

  it('matches the server Greek/Armenian/Georgian char maps', () => {
    expect(romanize('Καλημέρα, πώς είσαι; Ελληνική', 'el')).toBe(
      'Kalimera, pos eisai; Elliniki',
    );
    expect(romanize('Բարև ձեզ։ Հայերեն լեզու', 'hy')).toBe(
      'Barev jez։ Hayeren lezow',
    );
    expect(romanize('გამარჯობა, როგორ ხარ? ქართული', 'ka')).toBe(
      "gamarjoba, rogor khar? k'artuli",
    );
  });

  it('transliterates Arabic to the server SAMPA scheme', () => {
    expect(romanize('مرحبًا', 'ar')).toBe('mrxbana:');
    expect(romanize('الإنسان', 'ar')).toBe('a:l?nsa:n');
    expect(romanize('أنا', 'ar')).toBe('?na:');
    expect(romanize('صديقي', 'ar')).toBe("s'djqj");
    expect(romanize('لحظة', 'ar')).toBe("lxD'h");
  });

  it('romanizes Hindi with the server ISO 15919-style corpus', () => {
    // Corpus mirrors zerotohero-python-server/test_romanize.py (HINDI_CASES):
    // both implementations must stay byte-identical (SPEC-136).
    const cases: Record<string, string> = {
      'हिन्दी': 'hindī',
      'नमस्ते': 'namastē',
      'भारत': 'bhārata',
      'कृष्ण': 'kr̥ṣṇa',
      'संस्कृतम्': 'saṁskr̥tam',
      'दुःख': 'duḥkha',
      'राम': 'rāma',
      'कमल': 'kamala',
      'ज्ञान': 'jñāna',
      'क्षेत्र': 'kṣētra',
      'बड़ा': 'baṛā',
      'पढ़ना': 'paṛhanā',
      'हिंदी': 'hiṁdī',
      'अ': 'a',
      'आ': 'ā',
    };
    for (const [text, expected] of Object.entries(cases)) {
      expect(romanize(text, 'hi')).toBe(expected);
      expect(romanize(text, 'hin')).toBe(expected);
    }
  });

  it('handles Hindi nukta, joiners, signs, and passthrough', () => {
    // Danda, digits, Latin, spaces and punctuation pass through unchanged.
    expect(romanize('हिन्दी 123 ABC।', 'hi')).toBe('hindī 123 ABC।');
    expect(romanize('', 'hi')).toBe('');
    // ZWJ/ZWNJ must not break the inherent-vowel lookahead.
    expect(romanize('\u0915\u094d\u0937', 'hi')).toBe('kṣa'); // क्ष
    expect(romanize('\u0915\u094d\u200d\u0937', 'hi')).toBe('kṣa'); // क्‍ष
    expect(romanize('\u0915\u200d', 'hi')).toBe('ka'); // क‍
    // Avagraha, chandrabindu, anusvara.
    expect(romanize('रामऽ', 'hi')).toBe('rāmaʼ');
    expect(romanize('हँसी', 'hi')).toBe('ham̐sī');
    // Nukta pairs, with and without a following matra.
    expect(romanize('क़ ख़ ग़ ज़ ड़ ढ़ फ़ य़', 'hi')).toBe(
      'qa k͟ha ġa za ṛa ṛha fa ẏa',
    );
    // Vocalic vowels keep the combining ring (and macron for the long forms).
    expect(romanize('ऋषि', 'hi')).toBe('r̥ṣi');
    expect(romanize('ॠ', 'hi')).toBe('r̥̄');
    expect(romanize('ऌ ॡ', 'hi')).toBe('l̥ l̥̄');
    expect(romanize('कॢ', 'hi')).toBe('kl̥');
    // Rare vowels and the Devanagari retroflex lateral.
    expect(romanize('ऍ ऑ ऎ ऒ', 'hi')).toBe('ê ô e o');
    expect(romanize('ळ', 'hi')).toBe('ḷa');
  });

  it('handles registry aliases and unsupported languages', () => {
    expect(ROMANIZABLE_LANGS.has('ko')).toBe(true);
    expect(ROMANIZABLE_LANGS.has('kor')).toBe(true);
    expect(ROMANIZABLE_LANGS.has('rus')).toBe(true);
    expect(romanize('안녕', 'kor')).toBe('annyeong');
    expect(romanize('你好', 'zh')).toBeUndefined();
    expect(romanize('hello', 'en')).toBeUndefined();
  });
});
