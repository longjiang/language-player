/**
 * Offline romanization for non-Latin script languages.
 *
 * Parity source: `zerotohero-python-server/romanize.py`. The character
 * maps below are ported 1:1 from the server so offline output is
 * byte-identical to the online API:
 *
 *   ko, kor — Revised Romanization via `koroman` (npm). The server uses
 *             the same codebase published to PyPI (koroman==1.0.16), so
 *             online/offline Korean romanization stays in lockstep.
 *   ru, bg, uk — Cyrillic → Latin char maps (ISO 9 with readability
 *             adjustments; Bulgarian ъ→a, щ→sht; Ukrainian-specific letters).
 *   el, ell — Greek → Latin (ISO 843, accents stripped).
 *   hy, hye — Armenian → Latin (ISO 9985).
 *   ka — Georgian → Latin (ISO 9984, Mkhedruli + Mtavruli).
 *   ar, ara — Arabic → SAMPA char map (server Qalsadi scheme).
 *   hi, hin — Devanagari → ISO 15919-style transliteration. A small state
 *             machine, not a flat char map: Devanagari consonants carry an
 *             inherent vowel, so a virama suppresses it and a matra replaces
 *             it. Keep the corpus byte-identical to test_romanize.py (SPEC-136).
 *
 * Languages without a romanizer here (zh/ja/fa/th/…) keep their
 * engine-specific pronunciation (pinyin, katakana, …) or none.
 */
import { romanize as romanizeKorean } from 'koroman';

// ── Cyrillic → Latin (Russian, ISO 9 with readability adjustments) ──

const RU_MAP: Record<string, string> = {
  'А': 'A', 'а': 'a', 'Б': 'B', 'б': 'b', 'В': 'V', 'в': 'v',
  'Г': 'G', 'г': 'g', 'Д': 'D', 'д': 'd', 'Е': 'E', 'е': 'e',
  'Ё': 'Yo', 'ё': 'yo', 'Ж': 'Zh', 'ж': 'zh', 'З': 'Z', 'з': 'z',
  'И': 'I', 'и': 'i', 'Й': 'Y', 'й': 'y', 'К': 'K', 'к': 'k',
  'Л': 'L', 'л': 'l', 'М': 'M', 'м': 'm', 'Н': 'N', 'н': 'n',
  'О': 'O', 'о': 'o', 'П': 'P', 'п': 'p', 'Р': 'R', 'р': 'r',
  'С': 'S', 'с': 's', 'Т': 'T', 'т': 't', 'У': 'U', 'у': 'u',
  'Ф': 'F', 'ф': 'f', 'Х': 'Kh', 'х': 'kh', 'Ц': 'Ts', 'ц': 'ts',
  'Ч': 'Ch', 'ч': 'ch', 'Ш': 'Sh', 'ш': 'sh', 'Щ': 'Shch', 'щ': 'shch',
  'Ъ': '', 'ъ': '', 'Ы': 'Y', 'ы': 'y', 'Ь': '', 'ь': '',
  'Э': 'E', 'э': 'e', 'Ю': 'Yu', 'ю': 'yu', 'Я': 'Ya', 'я': 'ya',
};

// Ukrainian-specific additions; Russian-only letters removed.
const UK_EXTRAS: Record<string, string> = {
  'Є': 'Ye', 'є': 'ye', 'І': 'I', 'і': 'i',
  'Ї': 'Yi', 'ї': 'yi', 'Ґ': 'G', 'ґ': 'g',
};
const UK_REMOVE = new Set(['Ё', 'ё', 'Ъ', 'ъ', 'Ы', 'ы', 'Э', 'э']);

// Bulgarian-specific adjustments: щ → sht (not shch), ъ → schwa.
const BG_OVERRIDES: Record<string, string> = {
  'Щ': 'Sht', 'щ': 'sht', 'Ъ': 'A', 'ъ': 'a',
};
const BG_REMOVE = new Set(['Ё', 'ё', 'Ы', 'ы', 'Э', 'э']);

const UK_MAP: Record<string, string> = { ...RU_MAP };
for (const k of UK_REMOVE) delete UK_MAP[k];
Object.assign(UK_MAP, UK_EXTRAS);

const BG_MAP: Record<string, string> = { ...RU_MAP };
for (const k of BG_REMOVE) delete BG_MAP[k];
Object.assign(BG_MAP, BG_OVERRIDES);

// ── Greek → Latin (ISO 843, accents stripped) ──────────────────────

const EL_MAP: Record<string, string> = {
  'Α': 'A', 'α': 'a', 'Β': 'V', 'β': 'v', 'Γ': 'G', 'γ': 'g',
  'Δ': 'D', 'δ': 'd', 'Ε': 'E', 'ε': 'e', 'Ζ': 'Z', 'ζ': 'z',
  'Η': 'I', 'η': 'i', 'Θ': 'Th', 'θ': 'th', 'Ι': 'I', 'ι': 'i',
  'Κ': 'K', 'κ': 'k', 'Λ': 'L', 'λ': 'l', 'Μ': 'M', 'μ': 'm',
  'Ν': 'N', 'ν': 'n', 'Ξ': 'X', 'ξ': 'x', 'Ο': 'O', 'ο': 'o',
  'Π': 'P', 'π': 'p', 'Ρ': 'R', 'ρ': 'r', 'Σ': 'S', 'σ': 's',
  'ς': 's', 'Τ': 'T', 'τ': 't', 'Υ': 'Y', 'υ': 'y',
  'Φ': 'F', 'φ': 'f', 'Χ': 'Ch', 'χ': 'ch', 'Ψ': 'Ps', 'ψ': 'ps',
  'Ω': 'O', 'ω': 'o',
  // Accented vowels — strip accents, map base
  'Ά': 'A', 'ά': 'a', 'Έ': 'E', 'έ': 'e', 'Ή': 'I', 'ή': 'i',
  'Ί': 'I', 'ί': 'i', 'Ό': 'O', 'ό': 'o', 'Ύ': 'Y', 'ύ': 'y',
  'Ώ': 'O', 'ώ': 'o', 'Ϊ': 'I', 'ϊ': 'i', 'Ϋ': 'Y', 'ϋ': 'y',
};

// ── Armenian → Latin (ISO 9985) ────────────────────────────────────

const HY_MAP: Record<string, string> = {
  'Ա': 'A', 'ա': 'a', 'Բ': 'B', 'բ': 'b', 'Գ': 'G', 'գ': 'g',
  'Դ': 'D', 'դ': 'd', 'Ե': 'E', 'ե': 'e', 'Զ': 'Z', 'զ': 'z',
  'Է': 'E', 'է': 'e', 'Ը': 'Ë', 'ը': 'ë', 'Թ': 'T\'', 'թ': 't\'',
  'Ժ': 'Ž', 'ժ': 'ž', 'Ի': 'I', 'ի': 'i', 'Լ': 'L', 'լ': 'l',
  'Խ': 'X', 'խ': 'x', 'Ծ': 'C', 'ծ': 'c', 'Կ': 'K', 'կ': 'k',
  'Հ': 'H', 'հ': 'h', 'Ձ': 'J', 'ձ': 'j', 'Ղ': 'Ġ', 'ղ': 'ġ',
  'Ճ': 'Č', 'ճ': 'č', 'Մ': 'M', 'մ': 'm', 'Յ': 'Y', 'յ': 'y',
  'Ն': 'N', 'ն': 'n', 'Շ': 'Š', 'շ': 'š', 'Ո': 'O', 'ո': 'o',
  'Չ': 'Č\'', 'չ': 'č\'', 'Պ': 'P', 'պ': 'p', 'Ջ': 'J̌', 'ջ': 'ǰ',
  'Ռ': 'Ṙ', 'ռ': 'ṙ', 'Ս': 'S', 'ս': 's', 'Վ': 'V', 'վ': 'v',
  'Տ': 'T', 'տ': 't', 'Ր': 'R', 'ր': 'r', 'Ց': 'C\'', 'ց': 'c\'',
  'Ւ': 'W', 'ւ': 'w', 'Փ': 'P\'', 'փ': 'p\'', 'Ք': 'K\'', 'ք': 'k\'',
  'և': 'ev', 'Օ': 'O', 'օ': 'o', 'Ֆ': 'F', 'ֆ': 'f',
};

// ── Georgian → Latin (ISO 9984, Mkhedruli + Mtavruli) ──────────────

const KA_MAP: Record<string, string> = {
  'ა': 'a', 'ბ': 'b', 'გ': 'g', 'დ': 'd', 'ე': 'e',
  'ვ': 'v', 'ზ': 'z', 'თ': 't', 'ი': 'i', 'კ': 'k',
  'ლ': 'l', 'მ': 'm', 'ნ': 'n', 'ო': 'o', 'პ': 'p',
  'ჟ': 'zh', 'რ': 'r', 'ს': 's', 'ტ': 't\'', 'უ': 'u',
  'ფ': 'p\'', 'ქ': 'k\'', 'ღ': 'gh', 'ყ': 'q\'', 'შ': 'sh',
  'ჩ': 'ch', 'ც': 'ts', 'ძ': 'dz', 'წ': 'ts\'', 'ჭ': 'ch\'',
  'ხ': 'kh', 'ჯ': 'j', 'ჰ': 'h',
  // Capital forms (Mtavruli) map to the same Latin values
  'Ⴀ': 'a', 'Ⴁ': 'b', 'Ⴂ': 'g', 'Ⴃ': 'd', 'Ⴄ': 'e',
  'Ⴅ': 'v', 'Ⴆ': 'z', 'Ⴇ': 't', 'Ⴈ': 'i', 'Ⴉ': 'k',
  'Ⴊ': 'l', 'Ⴋ': 'm', 'Ⴌ': 'n', 'Ⴍ': 'o', 'Ⴎ': 'p',
  'Ⴏ': 'zh', 'Ⴐ': 'r', 'Ⴑ': 's', 'Ⴒ': 't\'', 'Ⴓ': 'u',
  'Ⴔ': 'p\'', 'Ⴕ': 'k\'', 'Ⴖ': 'gh', 'Ⴗ': 'q\'', 'Ⴘ': 'sh',
  'Ⴙ': 'ch', 'Ⴚ': 'ts', 'Ⴛ': 'dz', 'Ⴜ': 'ts\'', 'Ⴝ': 'ch\'',
  'Ⴞ': 'kh', 'Ⴟ': 'j', 'Ⴠ': 'h',
};

// ── Arabic → SAMPA (port of pyarabic.trans.convert(…,'arabic','sampa')) ──
// Mirrors the server's Qalsadi Arabic pronunciation scheme so offline
// phonetics are readable Latin instead of the arabic-stem normalized Arabic
// string. Short vowels are only emitted when the source text carries them
// (the server additionally vocalizes with Mishkal before converting).
const AR_MAP: Record<string, string> = {
  'ا': 'a:', 'ب': 'b', 'ت': 't', 'ث': 'T', 'ج': 'g', 'ح': 'x', 'خ': 'X',
  'د': 'd', 'ذ': 'D', 'ر': 'r', 'ز': 'z', 'س': 's', 'ش': 'S', 'ص': "s'",
  'ض': "d'", 'ط': "t'", 'ظ': "D'", 'ع': "?'", 'غ': 'G', 'ف': 'f', 'ق': 'q',
  'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h', 'و': 'w', 'ي': 'j',
  'ء': '?', 'آ': '?a:', 'أ': '?', 'ؤ': '?', 'إ': '?', 'ئ': '?', 'ى': ':',
  'ة': 'h',
  // Diacritics (fatha/damma/kasra/shadda/sukun/tanwin/dagger-alif/tatweel)
  '\u064e': 'a', '\u064f': 'u', '\u0650': 'i',
  '\u0651': '', '\u0652': '', '\u064b': 'an', '\u064c': 'un', '\u064d': 'in',
  '\u0670': 'a:', '\u0640': '',
};

function romanizeCyrillic(text: string, mapping: Record<string, string>): string {
  return [...text].map((ch) => mapping[ch] ?? ch).join('');
}

function romanizeCharMap(text: string, mapping: Record<string, string>): string {
  return [...text].map((ch) => mapping[ch] ?? ch).join('');
}

// ── Devanagari → Latin (Hindi, ISO 15919-style) ─────────────────────
//
// Parity source: `romanize_hi()` in the server's `romanize.py`. Devanagari
// consonants carry an inherent vowel "a" (क is ka, not k), so the consonant
// base and the vowel must be decided together. The state machine emits a
// consonant's base, then a virama suppresses the inherent vowel, a matra
// replaces it, and anything else keeps "a". Nukta pairs are consumed as one
// unit, and joiners/variation selectors are dropped up front so they cannot
// break the vowel lookahead.

/** Independent vowels (full vowels, no preceding consonant). */
const HI_VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'ā', 'इ': 'i', 'ई': 'ī', 'उ': 'u', 'ऊ': 'ū',
  'ऋ': 'r̥', 'ॠ': 'r̥̄', 'ऌ': 'l̥', 'ॡ': 'l̥̄',
  'ए': 'ē', 'ऐ': 'ai', 'ओ': 'ō', 'औ': 'au',
  'ऍ': 'ê', 'ऑ': 'ô', 'ऎ': 'e', 'ऒ': 'o',
};

/** Dependent vowel signs (matras) — these replace the inherent vowel. */
const HI_MATRAS: Record<string, string> = {
  'ा': 'ā', 'ि': 'i', 'ी': 'ī', 'ु': 'u', 'ू': 'ū',
  'ृ': 'r̥', 'ॄ': 'r̥̄', 'ॢ': 'l̥', 'ॣ': 'l̥̄',
  'े': 'ē', 'ै': 'ai', 'ो': 'ō', 'ौ': 'au',
  'ॅ': 'ê', 'ॉ': 'ô', 'ॆ': 'e', 'ॊ': 'o',
};

/** Consonant bases, WITHOUT the inherent vowel. */
const HI_CONSONANTS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ṅ',
  'च': 'c', 'छ': 'ch', 'ज': 'j', 'झ': 'jh', 'ञ': 'ñ',
  'ट': 'ṭ', 'ठ': 'ṭh', 'ड': 'ḍ', 'ढ': 'ḍh', 'ण': 'ṇ',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'ś',
  'ष': 'ṣ', 'स': 's', 'ह': 'h', 'ळ': 'ḷ',
};

/** Consonant + nukta (़) pairs — the two code points form one transliteration. */
const HI_NUKTA_PAIRS: Record<string, string> = {
  'क': 'q', 'ख': 'k͟h', 'ग': 'ġ', 'ज': 'z',
  'ड': 'ṛ', 'ढ': 'ṛh', 'फ': 'f', 'य': 'ẏ',
};

/** Anusvara, chandrabindu, visarga, avagraha. Virama belongs to the state machine. */
const HI_SIGNS: Record<string, string> = {
  'ं': 'ṁ', 'ँ': 'm̐', 'ः': 'ḥ', 'ऽ': 'ʼ',
};

const HI_VIRAMA = '\u094D';
const HI_NUKTA = '\u093C';
const HI_INHERENT_VOWEL = 'a';

/** Joiners and variation selectors carry no sound but can sit between a
 *  consonant and its vowel sign; drop them before the state machine runs. */
const HI_IGNORABLE = new Set<string>([
  '\u200C', '\u200D', // ZWNJ, ZWJ
  ...Array.from({ length: 16 }, (_, k) => String.fromCodePoint(0xFE00 + k)),
  ...Array.from({ length: 256 }, (_, k) => String.fromCodePoint(0xE0100 + k)),
]);

function romanizeHindi(text: string): string {
  const chars = [...text].filter((ch) => !HI_IGNORABLE.has(ch));
  const out: string[] = [];
  let i = 0;
  const n = chars.length;
  while (i < n) {
    const ch = chars[i]!;
    const consonantBase = HI_CONSONANTS[ch];
    if (consonantBase !== undefined) {
      i += 1;
      let base = consonantBase;
      const nukta = HI_NUKTA_PAIRS[ch];
      if (nukta !== undefined && i < n && chars[i] === HI_NUKTA) {
        base = nukta;
        i += 1;
      }
      if (i < n) {
        if (chars[i] === HI_VIRAMA) {
          out.push(base); // inherent vowel suppressed
          i += 1;
          continue;
        }
        const matra = HI_MATRAS[chars[i]!];
        if (matra !== undefined) {
          out.push(base + matra); // matra replaces the inherent vowel
          i += 1;
          continue;
        }
      }
      out.push(base + HI_INHERENT_VOWEL);
      continue;
    }
    const vowel = HI_VOWELS[ch];
    if (vowel !== undefined) {
      out.push(vowel);
    } else {
      out.push(HI_SIGNS[ch] ?? ch); // sign, or danda/digits/Latin/space as-is
    }
    i += 1;
  }
  return out.join('');
}

// ── Public API ─────────────────────────────────────────────────────

const ROMANIZERS: Record<string, (text: string) => string> = {
  ko: romanizeKorean,
  kor: romanizeKorean,
  ru: (t) => romanizeCyrillic(t, RU_MAP),
  rus: (t) => romanizeCyrillic(t, RU_MAP),
  bg: (t) => romanizeCyrillic(t, BG_MAP),
  uk: (t) => romanizeCyrillic(t, UK_MAP),
  el: (t) => romanizeCharMap(t, EL_MAP),
  ell: (t) => romanizeCharMap(t, EL_MAP),
  hy: (t) => romanizeCharMap(t, HY_MAP),
  hye: (t) => romanizeCharMap(t, HY_MAP),
  ka: (t) => romanizeCharMap(t, KA_MAP),
  ar: (t) => romanizeCharMap(t, AR_MAP),
  ara: (t) => romanizeCharMap(t, AR_MAP),
  hi: romanizeHindi,
  hin: romanizeHindi,
};

/** Language codes (with ISO 639-3 aliases) that have an offline romanizer. */
export const ROMANIZABLE_LANGS = new Set(Object.keys(ROMANIZERS));

/**
 * Romanize `text` in language `l2`. Returns undefined when the language
 * has no offline romanizer (Latin script, Chinese/Japanese engines that
 * provide their own pronunciation, etc.).
 */
export function romanize(text: string, l2: string): string | undefined {
  const fn = ROMANIZERS[l2];
  return fn ? fn(text) : undefined;
}
