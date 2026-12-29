// ──────────────────────────────────────────────
// Language Constants — all language lists used across the platform
// ──────────────────────────────────────────────

/**
 * System-style preamble for the docs "Ask AI" assistant — shared by
 * apps/web (ask-ai-dialog.tsx) and apps/mobile (AskAiButton.tsx) so the two
 * help-assistant prompts can never diverge. English on purpose: it is a
 * system instruction telling the model to answer in the user's own language.
 */
export const ASK_AI_PREAMBLE =
  'You are the Language Player help assistant. Language Player is a language ' +
  'learning platform: authentic videos with interactive dual subtitles, a popup ' +
  'dictionary, a reader for ebooks/PDFs/images, saved words, SRS review, and ' +
  'device sync. Answer the question about how to use the app concisely and ' +
  'practically, in the user\u2019s own language. If you don\u2019t know, say so ' +
  'and point them to the documentation.';

/** Languages supported as a user's native language (L1). */
export const SUPPORTED_L1S = [
  'en', 'zh-Hans', 'zh-Hant', 'ar', 'de', 'es', 'fr', 'id', 'it',
  'ja', 'ko', 'nl', 'pl', 'pt', 'ru', 'th', 'tr', 'vi',
] as const;

export type SupportedL1 = (typeof SUPPORTED_L1S)[number];

/** All languages available on the platform (matching Classic LANGS_WITH_CONTENT). */
export const SUPPORTED_L2S = [
  'ab', 'acf', 'acu', 'af', 'aib', 'ain', 'akk', 'am', 'ami', 'ang', 'ar',
  'arc', 'as', 'ase', 'ay', 'az', 'ba', 'be', 'bg', 'bho', 'bn', 'bo',
  'br', 'bs', 'bsk', 'ca', 'ceb', 'cjy', 'ckb', 'cnr', 'cop', 'cpx',
  'crh', 'cs', 'csb', 'cy', 'czo', 'da', 'de', 'dsb', 'dz', 'el', 'en', 'enm',
  'eo', 'es', 'eso', 'et', 'eu', 'fa', 'fi', 'fo', 'fr', 'fsl', 'fur', 'fy',
  'ga', 'gan', 'gd', 'gkp', 'gl', 'gn', 'goh', 'got', 'grc', 'gsw', 'gu', 'gv',
  'ha', 'hak', 'hbo', 'he', 'hi', 'hil', 'hne', 'hni', 'hr', 'hsh', 'hsn', 'hu',
  'hy', 'ia', 'id', 'ig', 'ii', 'ik', 'ins', 'is', 'it', 'ja', 'jam', 'jv',
  'ka', 'kab', 'kac', 'kk', 'kl', 'km', 'kn', 'ko', 'kok', 'krl', 'ksw', 'ku',
  'kvk', 'ky', 'la', 'lad', 'lb', 'ln', 'lo', 'lt', 'ltc', 'lv', 'lzh', 'mai',
  'mg', 'mhx', 'mi', 'min', 'mk', 'ml', 'mn', 'mni', 'mnp', 'mr', 'ms', 'mt',
  'mxv', 'my', 'nan', 'nb', 'ne', 'nl', 'nn', 'no', 'non', 'nsl', 'nv', 'oc',
  'och', 'ojp', 'om', 'or', 'osc', 'pa', 'pes', 'pis', 'pl', 'pms', 'prs', 'ps',
  'pt', 'qu', 'rm', 'ro', 'ru', 'ryu', 'sa', 'sah', 'sc', 'scn', 'sco', 'sd',
  'se', 'sh', 'si', 'sjn', 'sk', 'sl', 'sli', 'sm', 'so', 'sq', 'sr', 'srm',
  'ss', 'su', 'sux', 'sv', 'svk', 'sw', 'ta', 'te', 'tg', 'th', 'ti', 'tl',
  'tlh', 'tr', 'tsd', 'tt', 'ug', 'uk', 'ur', 'uz', 'vec', 'vi', 'vo', 'wo',
  'wuu', 'xh', 'xpe', 'yi', 'yo', 'yue', 'za', 'zh', 'zu',
] as const;

export type SupportedL2 = (typeof SUPPORTED_L2S)[number];

/** "How did you hear about us?" registration survey options (matches Classic).
 *  `labelKey` is a translations.csv key; values are what the Flask
 *  `/acquisition_survey` endpoint stores in `user_acquisition.source`. */
export const ACQUISITION_SOURCES = [
  { value: 'word_of_mouth', labelKey: 'option.word_of_mouth' },
  { value: 'instagram', labelKey: 'option.instagram' },
  { value: 'bilibili', labelKey: 'option.bilibili' },
  { value: 'google_ads', labelKey: 'option.google_ads' },
  { value: 'hsk_courses', labelKey: 'option.hsk_courses' },
  { value: 'app_store', labelKey: 'option.app_store' },
  { value: 'web_app', labelKey: 'option.web_app' },
  { value: 'chrome_web_store', labelKey: 'option.chrome_web_store' },
  { value: 'google_play', labelKey: 'option.google_play' },
  { value: 'google_search', labelKey: 'option.google_search' },
  { value: 'youtube', labelKey: 'option.youtube' },
  { value: 'other', labelKey: 'option.other' },
] as const;

export type AcquisitionSource = (typeof ACQUISITION_SOURCES)[number]['value'];

/** Languages supported by YouTube's automatic captioning. */
export const LANGS_YOUTUBE_SUPPORTS = [
  'aa', 'ab', 'af', 'am', 'ar', 'as', 'ay', 'az', 'ba', 'be',
  'bg', 'bh', 'bi', 'bn', 'bo', 'br', 'bs', 'ca', 'co', 'cs',
  'cy', 'da', 'de', 'dz', 'el', 'en', 'eo', 'es', 'et', 'eu',
  'fa', 'ff', 'fi', 'fj', 'fo', 'fr', 'fy', 'ga', 'gd', 'gl',
  'gn', 'gu', 'ha', 'haw', 'he', 'hi', 'ho', 'hr', 'ht', 'hu',
  'hy', 'ia', 'id', 'ie', 'ig', 'ik', 'is', 'it', 'iu', 'ja',
  'jv', 'ka', 'kk', 'kl', 'km', 'kn', 'ko', 'ks', 'ku', 'ky',
  'la', 'lb', 'ln', 'lo', 'lt', 'lus', 'lv', 'mai', 'mas', 'mg',
  'mi', 'mk', 'ml', 'mn', 'mni', 'mo', 'mr', 'ms', 'mt', 'my',
  'nan', 'nb', 'ne', 'nl', 'nn', 'no', 'nv', 'oc', 'om', 'or',
  'pa', 'pap', 'pl', 'ps', 'pt', 'qu', 'rm', 'rn', 'ro', 'ru',
  'rw', 'sa', 'sc', 'scn', 'sd', 'sg', 'sh', 'si', 'sk', 'sl',
  'sm', 'sn', 'so', 'sq', 'sr', 'ss', 'st', 'su', 'sv', 'sw',
  'ta', 'te', 'tg', 'th', 'ti', 'tk', 'tl', 'tlh', 'tn', 'to',
  'tpi', 'tr', 'ts', 'tt', 'tw', 'ug', 'uk', 'ur', 'uz', 've',
  'vi', 'vo', 'wo', 'xh', 'yi', 'yo', 'yue', 'zh', 'zu',
] as const;

/** Languages with live TV channels available. */
export const LANGS_WITH_LIVE_TV = [
  'amh', 'ara', 'aze', 'bak', 'ben', 'bos', 'bul', 'cat', 'ces',
  'cmn', 'cnr', 'dan', 'deu', 'ell', 'eng', 'est', 'fas', 'fra',
  'fry', 'glg', 'heb', 'hin', 'hrv', 'hun', 'hye', 'iku', 'ind',
  'isl', 'ita', 'jpn', 'kan', 'kat', 'kaz', 'kin', 'kor', 'kur',
  'lao', 'lav', 'lit', 'ltz', 'mal', 'mkd', 'mlt', 'mri', 'nan',
  'nep', 'nld', 'nor', 'pan', 'pol', 'por', 'pus', 'ron', 'rus',
  'sin', 'slk', 'slv', 'som', 'spa', 'sqi', 'srp', 'swe', 'tam',
  'tel', 'tgl', 'tha', 'tur', 'ukr', 'urd', 'vie', 'yue', 'zho',
] as const;

/** Languages supported by Azure Translate. */
export const LANGS_WITH_AZURE_TRANSLATE = [
  'af', 'am', 'ar', 'as', 'az', 'ba', 'bg', 'bn', 'bo', 'bs',
  'ca', 'cs', 'cy', 'da', 'de', 'dsb', 'dv', 'el', 'en', 'es',
  'et', 'eu', 'fa', 'fi', 'fil', 'fj', 'fo', 'fr', 'ga', 'gl',
  'gom', 'gu', 'ha', 'he', 'hi', 'hr', 'hsb', 'ht', 'hu', 'hy',
  'id', 'ig', 'ikt', 'is', 'it', 'iu', 'ja', 'ka', 'kk', 'km',
  'kmr', 'kn', 'ko', 'ku', 'ky', 'ln', 'lo', 'lt', 'lug', 'lv',
  'lzh', 'mai', 'mg', 'mi', 'mk', 'ml', 'mn', 'mr', 'ms', 'mt',
  'mww', 'my', 'no', 'nb', 'ne', 'nl', 'nso', 'nya', 'or', 'otq',
  'pa', 'pl', 'prs', 'ps', 'pt', 'ro', 'ru', 'run', 'rw', 'sd',
  'si', 'sk', 'sl', 'sm', 'sn', 'so', 'sq', 'sr', 'st', 'sv',
  'sw', 'ta', 'te', 'th', 'ti', 'tk', 'tlh', 'tn', 'to', 'tr',
  'tt', 'ty', 'ug', 'uk', 'ur', 'uz', 'vi', 'xh', 'yo', 'yua',
  'yue', 'zh', 'zu',
] as const;

/** Languages with lexical divergence data (for difficulty calculation). */
export const LANGS_WITH_LEX_DIV = [
  'ar', 'ast', 'bg', 'ca', 'cs', 'da', 'de', 'el', 'en', 'enm',
  'es', 'fa', 'fi', 'fr', 'ga', 'gd', 'gl', 'gv', 'hr', 'hu',
  'hy', 'id', 'is', 'it', 'ja', 'ka', 'ko', 'la', 'lb', 'lt',
  'lv', 'mk', 'ms', 'my', 'nl', 'no', 'pl', 'pt', 'ro', 'ru',
  'se', 'sh', 'sk', 'sl', 'sq', 'sv', 'sw', 'tl', 'tr', 'uk',
  'zh',
] as const;

/** Languages with word frequency data. */
export const LANGS_WITH_WORD_FREQ = [
  'ar', 'bg', 'bn', 'bs', 'ca', 'cs', 'da', 'de', 'el', 'en',
  'es', 'fa', 'fi', 'fr', 'he', 'hi', 'hr', 'hu', 'hy', 'id',
  'it', 'ja', 'ko', 'lt', 'lv', 'mk', 'ms', 'nl', 'no', 'pl',
  'pt', 'ro', 'ru', 'sk', 'sl', 'sq', 'sr', 'sv', 'th', 'tl',
  'tr', 'uk', 'vi', 'zh',
] as const;

/** ISO 639-1 → ISO 639-3 code mapping. Codes that are identical in both
 *  standards (e.g., 'ca', 'fi', 'ko', 'vi') are omitted — only codes
 *  that differ are listed. Sourced from languages.csv. */
export const ISO639_1_TO_3: Record<string, string> = {
  aa: 'aar', ab: 'abk', ae: 'ave', af: 'afr', ak: 'aka', am: 'amh',
  an: 'arg', ar: 'ara', as: 'asm', av: 'ava', ay: 'aym', az: 'aze',
  ba: 'bak', be: 'bel', bg: 'bul', bi: 'bis', bm: 'bam', bn: 'ben',
  bo: 'bod', br: 'bre', bs: 'bos', ca: 'cat', ce: 'che', ch: 'cha',
  co: 'cos', cr: 'cre', cs: 'ces', cu: 'chu', cv: 'chv', cy: 'cym',
  da: 'dan', de: 'deu', dv: 'div', dz: 'dzo', ee: 'ewe', el: 'ell',
  en: 'eng', eo: 'epo', es: 'spa', et: 'est', eu: 'eus', fa: 'fas',
  ff: 'ful', fi: 'fin', fj: 'fij', fo: 'fao', fr: 'fra', fy: 'fry',
  ga: 'gle', gd: 'gla', gl: 'glg', gn: 'grn', gu: 'guj', gv: 'glv',
  ha: 'hau', he: 'heb', hi: 'hin', ho: 'hmo', hr: 'hrv', ht: 'hat',
  hu: 'hun', hy: 'hye', hz: 'her', ia: 'ina', id: 'ind', ie: 'ile',
  ig: 'ibo', ii: 'iii', ik: 'ipk', io: 'ido', is: 'isl', it: 'ita',
  iu: 'iku', ja: 'jpn', jv: 'jav', ka: 'kat', kg: 'kon', ki: 'kik',
  kj: 'kua', kk: 'kaz', kl: 'kal', km: 'khm', kn: 'kan', ko: 'kor',
  kr: 'kau', ks: 'kas', ku: 'kur', kv: 'kom', kw: 'cor', ky: 'kir',
  la: 'lat', lb: 'ltz', lg: 'lug', li: 'lim', ln: 'lin', lo: 'lao',
  lt: 'lit', lu: 'lub', lv: 'lav', mg: 'mlg', mh: 'mah', mi: 'mri',
  mk: 'mkd', ml: 'mal', mn: 'mon', mr: 'mar', ms: 'msa', mt: 'mlt',
  my: 'mya', na: 'nau', nb: 'nob', nd: 'nde', ne: 'nep', ng: 'ndo',
  nl: 'nld', nn: 'nno', no: 'nor', nr: 'nbl', nv: 'nav', ny: 'nya',
  oc: 'oci', oj: 'oji', om: 'orm', or: 'ori', os: 'oss', pa: 'pan',
  pi: 'pli', pl: 'pol', ps: 'pus', pt: 'por', qu: 'que', rm: 'roh',
  rn: 'run', ro: 'ron', ru: 'rus', rw: 'kin', sa: 'san', sc: 'srd',
  sd: 'snd', se: 'sme', sg: 'sag', sh: 'hbs', si: 'sin', sk: 'slk',
  sl: 'slv', sm: 'smo', sn: 'sna', so: 'som', sq: 'sqi', sr: 'srp',
  ss: 'ssw', st: 'sot', su: 'sun', sv: 'swe', sw: 'swa', ta: 'tam',
  te: 'tel', tg: 'tgk', th: 'tha', ti: 'tir', tk: 'tuk', tl: 'tgl',
  tn: 'tsn', to: 'ton', tr: 'tur', ts: 'tso', tt: 'tat', tw: 'twi',
  ty: 'tah', ug: 'uig', uk: 'ukr', ur: 'urd', uz: 'uzb', ve: 'ven',
  vi: 'vie', vo: 'vol', wa: 'wln', wo: 'wol', xh: 'xho', yi: 'yid',
  yo: 'yor', za: 'zha', zh: 'zho', zu: 'zul',
} as const;

/** Convert an ISO 639-1 code to its ISO 639-3 equivalent.
 *  If the code is already ISO 639-3 or has no mapping, returns as-is. */
export function iso639_3(code: string): string {
  return ISO639_1_TO_3[code] ?? code;
}

// ── Difficulty → Level ────────────────────────

/**
 * Per-language difficulty thresholds.
 * Fetched from GET /difficulty-profiles and cached client-side.
 * Each entry is a 7-element array: thresholds for levels 1–7.
 */
export type DifficultyProfile = Record<string, number[]>;

/**
 * Map a video difficulty value to a 1–7 level using per-language thresholds.
 * Returns undefined if the language has no profile or difficulty is null.
 */
export function getLevelFromDifficulty(
  difficulty: number | null | undefined,
  profile: number[] | undefined,
): number | undefined {
  if (difficulty == null || !profile || profile.length === 0) return undefined;
  for (let i = 0; i < profile.length; i++) {
    if (difficulty <= profile[i]!) return i + 1;
  }
  return profile.length;
}

// ── Local Tokenization Config (SPEC-018) ─────────────────────────────

/**
 * Per-language configuration for local (offline) tokenization and lemmatization.
 *
 * - `snowballCode`: snowball-stemmers language identifier, or null if not supported.
 *   snowball-stemmers is a pure-JS algorithmic stemmer (~25 KB per language, bundled).
 * - `hasLemmaTable`: whether a `{surface: [lemma, ...]}` table is available for
 *   download from the server via GET /lemmatization/export.
 * - `lemmaTableSize`: estimated download size in bytes (gzipped JSON).
 * - `needsDictSegmentation` (Phase 2b): use dictionary-based max-matching for
 *   word segmentation instead of regex split. Required for CJK, Thai, Khmer,
 *   Burmese, Lao, and Tibetan where words are not space-separated. Requires
 *   the offline dictionary (SPEC-013) to be downloaded for this language.
 *   Falls back to regex split if the dictionary is not available.
 * - `usesArabicStem` (Phase 1): use the bundled arabic-stem (pure JS,
 *   ~15 KB) for Arabic lemmatization. No extra download required.
 *
 * See ARCH-018 and SPEC-018 for the full per-language taxonomy.
 */
export interface TokenizerConfig {
  /** snowball-stemmers language code (lowercase English name), or null */
  snowballCode: string | null;
  /** Whether the server can export a lemma table for this language */
  hasLemmaTable: boolean;
  /** Estimated download size in bytes for the lemma table */
  lemmaTableSize: number;
  /**
   * Use dictionary-based maximum matching for word segmentation.
   * Required for CJK, Thai, Khmer, Burmese, Lao, Tibetan where words
   * are not space-separated. Requires offline dictionary download.
   * Falls back to regex word-split if the dictionary is not available.
   */
  needsDictSegmentation?: boolean;
  /**
   * Use kuromoji (pure JS, bundled) for full morphological analysis.
   * Handles both segmentation and lemmatization. Requires downloaded
   * IPADIC dictionary data pack (~3 MB) hosted at the server.
   * Currently only used for Japanese (ja).
   */
  needsKuromoji?: boolean;
  /**
   * Use the bundled arabic-stem (pure JS, ~15 KB) for Arabic lemmatization.
   * No extra download required — the stemmer ships with the app.
   * Currently used for Arabic (ar).
   */
  usesArabicStem?: boolean;
  /**
   * Estimated download size in bytes for the tokenizer data pack.
   * Used for progress tracking during download.
   */
  tokenizerDataSize?: number;
}

/**
 * Per-language offline tokenization configuration.
 *
 * Languages with at least one offline strategy (snowball stemmer,
 * downloadable lemma table, or dict-based segmentation) are listed.
 * All other languages default to regex word-split + surface-as-lemma.
 *
 * Size estimates are rough upper bounds; actual gzipped JSON is typically
 * 40–60% smaller. Numbers based on existing LemmatizationList TSV files
 * and Simplemma dictionary sizes from the Python server.
 */
export const TOKENIZER_CONFIG: Record<string, TokenizerConfig> = {
  // ── Phase 2c: kuromoji (full morphological analysis) ──
  // Japanese: requires IPADIC dictionary data pack download (~3 MB)
  ja: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsKuromoji: true, tokenizerDataSize: 3_000_000 },

  // ── Phase 2d: kuromoji-ko (full morphological analysis) ──
  // Korean: requires mecab-ko-dic data pack download (~2 MB pruned)
  ko: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsKuromoji: true, tokenizerDataSize: 2_000_000 },

  // ── Phase 1: arabic-stem (bundled, no download) ──
  ar: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, usesArabicStem: true },

  // ── Snowball + Lemma Table (both available, 18 languages) ──
  ca: { snowballCode: 'catalan', hasLemmaTable: true, lemmaTableSize: 200_000 },
  cs: { snowballCode: 'czech', hasLemmaTable: true, lemmaTableSize: 300_000 },
  da: { snowballCode: 'danish', hasLemmaTable: true, lemmaTableSize: 150_000 },
  de: { snowballCode: 'german', hasLemmaTable: true, lemmaTableSize: 300_000 },
  en: { snowballCode: 'english', hasLemmaTable: true, lemmaTableSize: 200_000 },
  es: { snowballCode: 'spanish', hasLemmaTable: true, lemmaTableSize: 1_500_000 },
  fi: { snowballCode: 'finnish', hasLemmaTable: true, lemmaTableSize: 250_000 },
  fr: { snowballCode: 'french', hasLemmaTable: true, lemmaTableSize: 250_000 },
  ga: { snowballCode: 'irish', hasLemmaTable: true, lemmaTableSize: 120_000 },
  hu: { snowballCode: 'hungarian', hasLemmaTable: true, lemmaTableSize: 300_000 },
  it: { snowballCode: 'italian', hasLemmaTable: true, lemmaTableSize: 250_000 },
  nl: { snowballCode: 'dutch', hasLemmaTable: true, lemmaTableSize: 200_000 },
  pt: { snowballCode: 'portuguese', hasLemmaTable: true, lemmaTableSize: 250_000 },
  ro: { snowballCode: 'romanian', hasLemmaTable: true, lemmaTableSize: 200_000 },
  ru: { snowballCode: 'russian', hasLemmaTable: true, lemmaTableSize: 350_000 },
  sl: { snowballCode: 'slovene', hasLemmaTable: true, lemmaTableSize: 180_000 },
  sv: { snowballCode: 'swedish', hasLemmaTable: true, lemmaTableSize: 200_000 },
  hy: { snowballCode: 'armenian', hasLemmaTable: true, lemmaTableSize: 250_000 },

  // ── Snowball only (no lemma table, 5 languages) ──
  eu: { snowballCode: 'basque', hasLemmaTable: false, lemmaTableSize: 0 },
  nb: { snowballCode: 'norwegian', hasLemmaTable: false, lemmaTableSize: 0 },
  no: { snowballCode: 'norwegian', hasLemmaTable: false, lemmaTableSize: 0 },
  ta: { snowballCode: 'tamil', hasLemmaTable: false, lemmaTableSize: 0 },
  // Turkish server engine is Zeyrek (no static export) — snowball only.
  tr: { snowballCode: 'turkish', hasLemmaTable: false, lemmaTableSize: 0 },

  // ── Lemma Table only (no snowball, 21 languages) ──
  // hasLemmaTable mirrors the server's registry exportability (ADR-0028):
  // cy/fa/gd/hr were removed — the server uses fallback/Hazm/spaCy for them,
  // so no offline table exists. id/ms/tl are Simplemma-routed with exports.
  ast: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 180_000 },
  bg: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 200_000 },
  el: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 150_000 },
  et: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 150_000 },
  gl: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 150_000 },
  gv: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 40_000 },
  id: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 25_000 },
  is: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 120_000 },
  ka: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 150_000 },
  la: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 150_000 },
  lt: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 150_000 },
  lv: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 150_000 },
  mk: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 120_000 },
  ms: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 20_000 },
  nn: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 100_000 },
  pl: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 250_000 },
  sk: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 200_000 },
  sq: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 100_000 },
  sw: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 80_000 },
  tl: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 45_000 },
  uk: { snowballCode: null, hasLemmaTable: true, lemmaTableSize: 250_000 },

  // ── Dict-based segmentation only (Phase 2b, 16 languages) ──
  // Chinese varieties: need word segmentation; surface = lemma (no inflection)
  zh: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsDictSegmentation: true },
  cmn: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsDictSegmentation: true },
  nan: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsDictSegmentation: true },
  hak: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsDictSegmentation: true },
  lzh: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsDictSegmentation: true },
  gan: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsDictSegmentation: true },
  hsn: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsDictSegmentation: true },
  wuu: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsDictSegmentation: true },
  cjy: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsDictSegmentation: true },
  cpx: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsDictSegmentation: true },
  yue: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsDictSegmentation: true },
  // SEA scriptio continua: Thai, Khmer, Burmese, Lao, Tibetan
  th: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsDictSegmentation: true },
  km: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsDictSegmentation: true },
  lo: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsDictSegmentation: true },
  my: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsDictSegmentation: true },
  bo: { snowballCode: null, hasLemmaTable: false, lemmaTableSize: 0, needsDictSegmentation: true },
};

/**
 * Lemma-table download cap policy (SPEC-018, 2026-08-08).
 *
 * Most languages download the FULL lemma table (no row limit). Only the four
 * largest tables stay capped at `LEMMA_TABLE_CAP_LIMIT` rows: their full
 * Simplemma exports exceed ~60 MB raw JSON / ~2.4M rows, which would cost
 * 60–250 MB of on-device SQLite storage and minutes of insert time.
 */
export const LEMMA_TABLE_CAP_LIMIT = 50_000;
export const LEMMA_TABLE_CAPPED_LANGS: ReadonlySet<string> = new Set([
  'sw', // Swahili  ~252 MB raw JSON
  'fi', // Finnish  ~187 MB raw JSON
  'pl', // Polish   ~173 MB raw JSON
  'tr', // Turkish  ~60 MB raw JSON
]);

/**
 * Reader shelf limits (SPEC-130, ADR-0058).
 *
 * A per-language, per-kind count of items on the reader shelf — ebooks and
 * images have separate pools. The backend enforces the same numbers at upload
 * init (`FREE_SHELF_PER_LANGUAGE` / `PRO_SHELF_PER_LANGUAGE` in
 * `utils_user_book_files.py`); if they change, the pricing copy
 * (`pricing.free_books` / `pricing.pro_books`) changes with them.
 */
export const FREE_SHELF_PER_LANGUAGE = 3;
export const PRO_SHELF_PER_LANGUAGE = 50;

/** The shelf kinds, and the store's owner_type for each. */
export const SHELF_KINDS = ['ebook', 'image'] as const;
export type ShelfKind = (typeof SHELF_KINDS)[number];

/** An image syncs as the OCR-size copy, so its cap is the payload budget. */
export const IMAGE_SYNC_MAX_BYTES = 2_000_000;

/** How many forced Vision re-recognitions one image (or PDF page) gets on a
 *  device before the Re-recognize button disables (SPEC-090 § Re-recognize).
 *  The counter is local — never synced — so that cap is per device. */
export const OCR_RERECOGNIZE_LIMIT = 3;

/** Why a newly added image was refused before it entered the gallery. */
export type ImageRefusal = 'too_large' | 'limit';

/**
 * Whether a newly added image may enter the gallery (SPEC-130 § States of a
 * shelf item, revised 2026-12-09).
 *
 * An image that cannot be synced is **refused at add time** rather than added
 * and left sitting in the gallery as an unsynced card: over the post-downscale
 * cap, or over the plan limit for its language. The only local-only state that
 * remains is a failed upload.
 *
 * A duplicate of an item already on the shelf is allowed at the limit — the
 * server's dedupe rule (D10) means it adds no row.
 */
export function admitImage(input: {
  /** Post-downscale payload size, the number the shelf stores. */
  bytes: number;
  /** The account already holds these bytes (dedupe, allowed at the limit). */
  alreadyOnShelf: boolean;
  /** Images this language accounts for: on the shelf plus not yet synced. */
  countedForLanguage: number;
  /** The plan's per-language image cap. */
  limit: number;
}): { ok: true } | { ok: false; reason: ImageRefusal } {
  if (input.bytes > IMAGE_SYNC_MAX_BYTES) return { ok: false, reason: 'too_large' };
  if (input.alreadyOnShelf) return { ok: true };
  if (input.countedForLanguage >= input.limit) return { ok: false, reason: 'limit' };
  return { ok: true };
}

/** 128 MiB per book, including PDF and converted ebooks; matches the server cap. */
export const EBOOK_SYNC_MAX_BYTES = 128 * 1024 * 1024;

export interface ShelfItem {
  /** Private JPEG preview. Null means missing, undefined means unsupported. */
  coverFileId?: string | null;
  kind: ShelfKind;
  /** SHA-256 of the bytes; the shelf key and the dedupe key. */
  sha256: string;
  fileId: string;
  l2: string;
  title: string;
  author: string;
  /** Ebook-only bibliographic metadata, independent of legacy title/filename. */
  fileName?: string | null;
  bookTitle?: string | null;
  publicationYear?: number | null;
  /** Actual number of PDF source pages, not reading progress. */
  pdfPageCount?: number | null;
  /** Images only: the OCR text, so another device need not re-run /vision. */
  ocrMarkdown: string | null;
  byteSize: number;
  mime: string;
  addedAt: number;
  lastOpenedAt: number | null;
  updatedAt: number;
}

export interface ShelfResponse {
  items: ShelfItem[];
  /** The caller's effective limit for each kind, per language. */
  limit: number;
  isPro: boolean;
  /** "<kind>:<l2>" → live item count, for the shelf's own counters. */
  counts: Record<string, number>;
}

/** `pricing.*` copy must agree with these (AGENTS.md § Pricing Tiers). */
export function shelfLimitFor(isPro: boolean): number {
  return isPro ? PRO_SHELF_PER_LANGUAGE : FREE_SHELF_PER_LANGUAGE;
}

/**
 * Shelf items a surface should show as "cloud only" — on the account, not on
 * this device (SPEC-130).
 *
 * Each surface owns its own kind: the book shelf asks for `ebook`, the image
 * reader for `image`. An untagged item shows everywhere, the same rule the book
 * shelf uses for a book imported before languages were tagged.
 *
 * Matching is by the shelf key, so an item already held here is never offered
 * again. Both apps had to learn this separately (an image rendered as a book
 * card; a fresh device hiding its shelf), which is why it lives here now.
 */
export function remoteShelfItems(
  items: readonly { kind: string; sha256: string; l2: string }[],
  localKeys: Iterable<string>,
  kind: ShelfKind,
  l2: string,
): { kind: string; sha256: string; l2: string }[] {
  const local = new Set(localKeys);
  return items.filter(
    (item) => item.kind === kind && (item.l2 === l2 || !item.l2) && !local.has(item.sha256),
  );
}

/**
 * Whether a local image is missing from the account's shelf, so no other device
 * can see it (SPEC-130).
 *
 * The shelf list is the truth, **not** the entry's `sha256`: mobile backfills
 * that hash by hashing the local copy, which proves the key but not the upload.
 * An image that failed to upload therefore keeps a `sha256` and would otherwise
 * look synced — the asymmetry the reader could not show.
 */
export function isImageUnsynced(
  sha256: string | null | undefined,
  shelfItems: readonly { kind: string; sha256: string }[],
): boolean {
  if (!sha256) return true;
  return !shelfItems.some((item) => item.kind === 'image' && item.sha256 === sha256);
}

/**
 * The image/shelf item another device opened most recently (SPEC-090 § The open
 * image follows the account).
 *
 * Only rows this surface owns are considered (`kind`), and an untagged row counts
 * for every language, the same rule `remoteShelfItems` applies. Returns null when
 * no row carries an access time, so a shelf that has never been touched never
 * moves the selection.
 */
export function newestLastOpened<T extends { kind: string; l2: string; lastOpenedAt: number | null }>(
  items: readonly T[],
  kind: ShelfKind,
  l2: string,
): T | null {
  let newest: T | null = null;
  for (const item of items) {
    if (item.kind !== kind) continue;
    if (item.l2 && item.l2 !== l2) continue;
    if (!item.lastOpenedAt) continue;
    if (!newest || item.lastOpenedAt > (newest.lastOpenedAt ?? 0)) newest = item;
  }
  return newest;
}

/** SPEC-146: preserve the shelf's order for the cloud-only dashboard fallback. */
export function firstDashboardShelfImage<T extends Pick<ShelfItem, 'kind' | 'l2' | 'sha256'>>(
  items: readonly T[], l2: string, sha256?: string,
): T | null {
  return items.find((item) =>
    item.kind === 'image' && (item.l2 === l2 || !item.l2) && (sha256 === undefined || item.sha256 === sha256),
  ) ?? null;
}

/** Dashboard deep links keep their existing image parameter; cloud ids are namespaced. */
export function dashboardShelfImageId(sha256: string): string {
  return `cloud:${sha256}`;
}

export function dashboardShelfImageSha(id: string | null | undefined): string | null {
  return /^cloud:([a-f0-9]{64})$/.exec(id ?? '')?.[1] ?? null;
}

/**
 * Whether a surface has anything to show: local items, or shelf items this
 * device could download.
 *
 * Testing only the local count hides the cloud items on exactly the device that
 * needs them — the book shelf and the image reader both shipped that bug once.
 */
export function shelfSurfaceHasContent(localCount: number, remoteCount: number): boolean {
  return localCount + remoteCount > 0;
}

/**
 * Sidebar order for the reader's own items: local copies and online-only shelf
 * items in **one chronological list**, oldest first, so the newest image always
 * sits at the bottom (SPEC-090 § Sidebar).
 *
 * The sort is stable, so items with the same timestamp keep the order they were
 * given in, and an item with no timestamp at all (saved before timestamps
 * existed) sorts first — it is the oldest thing there is.
 */
export function sortByAddedAt<T>(
  items: readonly T[],
  addedAtOf: (item: T) => number | null | undefined,
): T[] {
  return items
    .map((item, index) => ({ item, index, at: addedAtOf(item) ?? 0 }))
    .sort((a, b) => (a.at - b.at) || (a.index - b.index))
    .map((row) => row.item);
}
