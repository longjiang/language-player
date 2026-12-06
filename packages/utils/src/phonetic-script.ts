/**
 * Which typeface a phonetic reading is typeset with — SPEC-131 R3.
 *
 * A dictionary reading is usually IPA, but not always: Japanese readings mix
 * kana with Latin romaji (`[のこりꜜ, nokorí]③`), while French, Thai and
 * Vietnamese readings are Latin/IPA (`kɔ.lɔ̃b`, `sa˨˩.wat̚˨˩.diː˧`). The two
 * need different faces, and the difference is visible: the phonetic face
 * (ADR-0059, `LP Phonetic`) is a Latin literacy face with no kana, and the
 * Japanese face (Hiragino Sans) has no `ꜜ` (U+A71C) — the pitch downstep every
 * Japanese reading carries.
 *
 * So the rule is:
 *
 * - Latin/IPA reading → the phonetic face.
 * - Anything containing another script → the script's own face, with the
 *   phonetic face appended so symbols that script face lacks still resolve
 *   (Hiragino's missing `ꜜ` being the concrete case).
 *
 * Deliberately a *classifier, not a parser*: it answers one binary question
 * and callers map it to a class. It never rewrites the text (SPEC-131 R4).
 */

/**
 * Scripts that must not be typeset with the Latin phonetic face.
 *
 * Latin, IPA Extensions, Spacing Modifier Letters, Combining Diacritical
 * Marks, Phonetic Extensions and Latin Extended Additional (U+1E00–1EFF) are
 * intentionally absent — those are exactly the ranges the phonetic face
 * covers. Greek and Cyrillic are included: their own readings are IPA, but a
 * string that is actually Greek or Cyrillic is L2 text, not a transcription.
 */
const NON_LATIN_SCRIPT_RE = new RegExp(
  '[' +
    '\\u0370-\\u03FF' + // Greek
    '\\u0400-\\u052F' + // Cyrillic + supplement
    '\\u0530-\\u058F' + // Armenian
    '\\u0590-\\u05FF' + // Hebrew
    '\\u0600-\\u06FF' + // Arabic
    '\\u0700-\\u074F' + // Syriac
    '\\u0900-\\u0DFF' + // Devanagari … Sinhala
    '\\u0E00-\\u0EFF' + // Thai, Lao
    '\\u0F00-\\u0FFF' + // Tibetan
    '\\u1000-\\u109F' + // Myanmar
    '\\u10A0-\\u10FF' + // Georgian
    '\\u1100-\\u11FF' + // Hangul Jamo
    '\\u1200-\\u137F' + // Ethiopic
    '\\u1780-\\u17FF' + // Khmer
    '\\u1800-\\u18AF' + // Mongolian
    '\\u3040-\\u30FF' + // Hiragana, Katakana
    '\\u31F0-\\u31FF' + // Katakana phonetic extensions
    '\\u3400-\\u4DBF' + // CJK Extension A
    '\\u4E00-\\u9FFF' + // CJK Unified Ideographs
    '\\uAC00-\\uD7AF' + // Hangul syllables
    '\\uF900-\\uFAFF' + // CJK compatibility ideographs
    '\\uFF66-\\uFF9F' + // halfwidth katakana
    '\\u{1B000}-\\u{1B16F}' + // Kana supplement
    '\\u{20000}-\\u{2FA1F}' + // CJK Extension B+ (supplementary plane)
    ']',
  'u',
);

/**
 * Whether a reading is written in Latin/IPA script — i.e. whether it is
 * typeset with the phonetic face rather than its L2 script's face.
 *
 * Empty or punctuation-only input is `true`: there is nothing in it that a
 * Latin face would render wrongly.
 */
export function isLatinPhonetic(text: string | null | undefined): boolean {
  if (!text) return true;
  return !NON_LATIN_SCRIPT_RE.test(text);
}
