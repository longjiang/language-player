/**
 * Centralized pronunciation formatting for dictionary entries.
 *
 * All output uses [...] bracket notation.
 *
 * Language-specific priorities:
 *   ja  → kana ALWAYS paired with romaji. With pitch-accent data the kana
 *          carries the ↓ downstep, the romaji takes the accented vowel, and the
 *          circled pattern number is appended; without pitch data the same pair
 *          is shown plainly. Kana-less entries fall back to
 *          romanization > pronunciation > ipa.
 *   zh, yue → pinyin (tone-marked) > pronunciation
 *   ko  → romanization > pronunciation
 *   th  → Paiboon+ romanization (tone-marked) > pronunciation > IPA
 *   other → ipa > romanization > pronunciation
 */
import type { DictionaryEntry, PdfGlossMode } from '@langplayer/shared';
import { formatJapanesePron, circledPattern } from './pitch-accent';
import { isPhoneticsEligible } from './language';
import { katakanaToHiragana } from './furigana';

/**
 * Grammatical labels Wiktionary sometimes prepends to a pronunciation field
 * ("bound form, pra˨˩.tʰeːt̚˥˩, ..." → "pra˨˩.tʰeːt̚˥˩, ..."). They are not
 * part of the reading and must never be shown in ruby or the popup.
 */
const PRON_LABEL_RE = /^(?:bound form|classifier|prefix|suffix|particle|determiner|interjection|conjunction|preposition|pronoun|numeral|adverb|adjective|verb|noun|formal|informal|colloquial|slang|archaic|obsolete|rare|literary|poetic|UK|US)\s*,\s*/i;

/**
 * Strip trailing pronunciation source labels that some dictionary exports
 * embed in the pronunciation field ("t͡ɕaːk̚˨˩, wiki.local" → "t͡ɕaːk̚˨˩")
 * and leading grammatical labels ("bound form, ..." → "...").
 */
export function cleanPronunciation(
  pron: string | null | undefined,
): string | null {
  if (!pron) return null;
  let cleaned = pron.trim().replace(PRON_LABEL_RE, '');
  cleaned = cleaned.replace(/,?\s*wiki\.local\s*$/i, '').trim();
  // Trailing periods are artifacts of Wiktionary list markup ("...sa˨˩.").
  cleaned = cleaned.replace(/[.\s]+$/, '');
  return cleaned || null;
}

/**
 * Compile a pronunciation string from a dictionary entry.
 *
 * Returns e.g.:
 *   "[のこりꜜ, nokorí]③" — Japanese with pitch accent
 *   "[おべっか, obekka]" — Japanese without pitch data (kana + romaji)
 *   "[おべっか]" — Japanese kana with no romaji anywhere
 *   "[nǐ hǎo]" — Chinese pinyin (tone-marked)
 *   "[nagori]" — fallback romaji
 *   "[sà-wàt-dii]" — Thai Paiboon+ (tone-marked romanization)
 *   "[ipa]" / "[rom]" — other languages
 *
 * Returns null if no pronunciation data is available.
 */
export function formatPronunciation(
  entry: DictionaryEntry | null | undefined,
  l2Code: string,
): string | null {
  if (!entry) return null;

  const pd = entry.phonetic_detail;
  const pron = cleanPronunciation(
    entry.pronunciation && entry.pronunciation !== entry.head
      ? entry.pronunciation
      : null,
  );

  // ── Japanese: kana always shown together with romaji ──
  // Both halves carry information the other cannot: the kana is where the
  // pitch markers sit, the romaji is what a learner can actually read before
  // kana is fluent — so romaji is NOT gated on pitch-accent data.
  // Romaji source: `pronunciation` (EDICT's romaji column, which the API also
  // mirrors into `phonetic_detail.romaji`), then the phonetic_detail copies.
  if (l2Code === 'ja') {
    const kana = cleanPronunciation(pd?.kana);
    if (kana) {
      const romaji =
        pron ?? cleanPronunciation(pd?.romaji) ?? cleanPronunciation(pd?.romanization);
      // Pitch accent available → [かꜜつ, kátsu]③
      const pitch = pd?.pitch_accent?.[0];
      if (pitch != null) {
        return `[${formatJapanesePron(kana, romaji ?? '', pitch)}]${circledPattern(pitch)}`;
      }
      // No pitch data → [おべっか, obekka] (kana alone when no romaji exists)
      return romaji ? `[${kana}, ${romaji}]` : `[${kana}]`;
    }
    // Kana-less entries keep the historical fallback order and fall through to
    // the shared ipa/romanization tail below when nothing matches.
    if (pd?.romanization) return `[${cleanPronunciation(pd.romanization)}]`;
    if (pd?.romaji) return `[${cleanPronunciation(pd.romaji)}]`;
    if (pron) return `[${pron}]`;
  }

  // ── Chinese (Mandarin, Cantonese & Literary Chinese) ──
  // The dictionary's own pronunciation field is already the right reading:
  // cedict stores tone-marked pinyin, cccanto stores jyutping. Prefer it
  // over phonetic_detail so Cantonese never shows Mandarin pinyin by
  // default (phonetic_detail variants remain as fallbacks for sparse rows).
  // Literary Chinese reads aloud with modern Mandarin pinyin, same as zh.
  if (l2Code === 'zh' || l2Code === 'yue' || l2Code === 'lzh') {
    if (pron) return `[${pron}]`;
    if (pd?.pinyin) return `[${cleanPronunciation(pd.pinyin)}]`;
    if (pd?.jyutping) return `[${cleanPronunciation(pd.jyutping)}]`;
  }

  // ── Korean: romanization ──
  if (l2Code === 'ko') {
    if (pd?.romanization) return `[${cleanPronunciation(pd.romanization)}]`;
    if (pron) return `[${pron}]`;
  }

  // ── Thai: learner romanization with tone marks, IPA as fallback ──
  if (l2Code === 'th') {
    if (pd?.romanization) return `[${cleanPronunciation(pd.romanization)}]`;
    if (pron) return `[${pron}]`;
    if (pd?.ipa) return `[${cleanPronunciation(pd.ipa)}]`;
  }

  // ── Other languages: IPA > romanization > pronunciation ──
  if (pd?.ipa) return `[${cleanPronunciation(pd.ipa)}]`;
  if (pd?.romanization) return `[${cleanPronunciation(pd.romanization)}]`;
  if (pron) return `[${pron}]`;

  return null;
}

/** Header readings can already be bracketed by the dictionary formatter. */
export function formatPopupPronunciation(reading: string): string {
  const trimmed = reading.trim();
  return trimmed.startsWith('[') && trimmed.includes(']') ? trimmed : '[' + trimmed + ']';
}

// ── Raw readings (ruby) ──────────────────────────────────────────

/** Hiragana / katakana / prolonged sound mark — a Japanese kana reading. */
const KANA_RE = /^[\u3040-\u309F\u30A0-\u30FF\u30FC]+$/;

/**
 * The bare phonetic reading of an entry — what belongs in ruby, with no
 * brackets, pitch formatting, or word-replace decoration.
 *
 * Same per-language field priority as `formatPronunciation`, but returns the
 * raw string so `buildRuby()` can segment it:
 *
 *   ja → phonetic_detail.kana (or a kana-only `alternate`); romaji is not ruby
 *   zh, yue → pronunciation (CEDICT pinyin / CC-Canto jyutping) > phonetic_detail
 *   ko, th → phonetic_detail.romanization > pronunciation
 *   other → phonetic_detail.romanization > pronunciation > phonetic_detail.ipa
 *
 * Returns null when the entry carries no usable reading.
 */
export function entryReading(
  entry: DictionaryEntry | null | undefined,
  l2Code: string,
): string | null {
  if (!entry) return null;
  const base = l2Code.split('-')[0]!;
  const pd = entry.phonetic_detail;
  const pron = cleanPronunciation(
    entry.pronunciation && entry.pronunciation !== entry.head
      ? entry.pronunciation
      : null,
  );

  if (base === 'ja') {
    if (pd?.kana) return cleanPronunciation(pd.kana);
    // EDICT puts the kana reading of kana-only heads in `alternate`.
    if (entry.alternate && KANA_RE.test(entry.alternate)) {
      return cleanPronunciation(entry.alternate);
    }
    return null;
  }
  if (base === 'zh' || base === 'yue' || base === 'lzh') {
    return pron ?? cleanPronunciation(pd?.pinyin) ?? cleanPronunciation(pd?.jyutping);
  }
  if (base === 'ko' || base === 'th') {
    return cleanPronunciation(pd?.romanization) ?? pron;
  }
  return cleanPronunciation(pd?.romanization) ?? pron ?? cleanPronunciation(pd?.ipa);
}

/**
 * Does the entry's head word match the token's surface form exactly?
 *
 * Exact match is the whole point of the saved-word reading override: it steers
 * clear of inflected languages, where a token's lemma and its surface form have
 * different readings (the dictionary head would be the wrong word to annotate).
 *
 * Chinese additionally matches either script form, because the head word may be
 * stored simplified while the text is traditional (or vice versa) — the reading
 * is the same either way.
 */
export function entryMatchesSurface(
  entry: DictionaryEntry | null | undefined,
  surface: string,
  l2Code: string,
): boolean {
  if (!entry || !surface) return false;
  if (entry.head === surface) return true;
  const base = l2Code.split('-')[0];
  if (base === 'zh' || base === 'lzh') {
    const hs = entry.han_script;
    return (
      hs?.traditional === surface ||
      hs?.simplified === surface ||
      entry.alternate === surface
    );
  }
  return false;
}

/**
 * Reading to use for a saved word's ruby, or null to keep the lemmatizer's
 * pronunciation.
 *
 * The user saved a specific entry for this surface form, so when that entry's
 * head word IS the surface form its dictionary reading is more reliable than
 * the lemmatizer's — especially for homographs, where the user's choice pins
 * the sense (and therefore the reading).
 */
export function savedEntryReading({
  savedEntry,
  surface,
  l2Code,
}: {
  savedEntry: DictionaryEntry | null | undefined;
  surface: string;
  l2Code: string;
}): string | null {
  if (!savedEntry || !surface) return null;
  if (!entryMatchesSurface(savedEntry, surface, l2Code)) return null;
  const reading = entryReading(savedEntry, l2Code);
  // A reading identical to the surface needs no ruby (same rule the renderers
  // already apply to the lemmatizer pronunciation).
  if (!reading || reading === surface) return null;
  return reading;
}

/** PDF Quick Gloss uses a reading in these languages instead of a definition. */
export function pdfUsesSavedReading(l2Code: string): boolean {
  return ['zh', 'lzh', 'yue', 'ja'].includes(l2Code.split('-')[0]!);
}

export function resolvePdfGlossMode(l2Code: string, preference?: PdfGlossMode): PdfGlossMode {
  return preference ?? (pdfUsesSavedReading(l2Code) ? 'phonetic' : 'definition');
}

export function pdfAllowsSavedReading(surface: string, l2Code: string): boolean {
  return l2Code.split('-')[0] !== 'ja' || /\p{Script=Han}/u.test(surface);
}

export function pdfSavedReading(
  savedEntry: DictionaryEntry | null | undefined, surface: string, l2Code: string,
): string | null {
  if (!pdfAllowsSavedReading(surface, l2Code)) return null;
  const reading = savedEntryReading({ savedEntry, surface, l2Code });
  if (!reading) return null;
  if (l2Code.split('-')[0] !== 'ja') return reading;
  const hiragana = katakanaToHiragana(reading.normalize('NFKC'));
  return /^[\p{Script=Hiragana}\p{M}ー]+$/u.test(hiragana) ? hiragana : null;
}

/**
 * The reading a ruby/word-replace surface should render for one token, or
 * null when it must render none.
 *
 * This is the single rule every ruby surface shares (SPEC-136):
 *
 *   - Phonetics-suppressed languages (Latin-script, Burmese) get no reading at
 *     all — the language gate wins even over a saved entry's IPA, so a saved
 *     French word cannot leak an IPA ruby onto a Latin-script word. The
 *     dictionary card's bracketed pronunciation row is a different surface and
 *     keeps showing it.
 *   - For eligible languages, the saved entry's reading wins over the
 *     lemmatizer's (`savedEntryReading`), then the lemmatized token's
 *     pronunciation is the fallback.
 *
 * `savedEntry` is optional so non-token surfaces that have no saved entry (e.g.
 * the extension settings preview) can share the same gate.
 */
export function rubyReading({
  tokenPronunciation,
  savedEntry,
  surface,
  l2Code,
}: {
  tokenPronunciation: string | null | undefined;
  savedEntry?: DictionaryEntry | null;
  surface: string;
  l2Code: string;
}): string | null {
  if (!isPhoneticsEligible(l2Code)) return null;
  return savedEntryReading({ savedEntry, surface, l2Code }) ?? tokenPronunciation ?? null;
}
