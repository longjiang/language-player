/**
 * Mobile Local Tokenization & Lemmatization
 *
 * Single entry point for all tokenization and lemmatization on mobile.
 *
 * Pipeline: in-memory cache → server (3s timeout, always preferred) → local fallback
 *
 * See SPEC-018 for full design:
 *   docs/specs/018-local-tokenization-mobile.md
 *
 * Phase 1 — Zero-Cost Baseline:
 *   - Regex word-split (all 207 languages)
 *   - Surface-as-lemma (~166 languages with no inflections)
 *   - arabic-stem integration (Arabic, ~85% coverage)
 *   - Server POST /lemmatize-normalized as primary (3s timeout)
 *
 * Phase 2a — Snowball Stemmers + Lemma Tables:
 *   - snowball-stemmers (pure JS, ~25 KB per language, bundled)
 *   - Downloaded lemma tables ({surface → [lemma]} stored in SQLite)
 *   - Extended fallback: lemma table → snowball → arabic-stem → surface
 *
 * Phase 2b — Dict-Based Segmentation (CJK + SEA scriptio continua):
 *   - Forward maximum matching using offline dictionary headwords
 *   - Word set includes both simplified heads and traditional alternates so
 *     both scripts segment the same way (script conversion stays at the
 *     render layer, per ADR-0019)
 *   - Covers Chinese varieties (zh, cmn, yue, nan, ...) + Thai, Khmer,
 *     Burmese, Lao, Tibetan (th, km, my, lo, bo)
 *   - ~90% accuracy for Chinese (cedict, 30K entries)
 *   - Falls back to regex word-split if offline dict not downloaded
 *   - No npm dependencies — reuses SPEC-013 offline dictionary SQLite
 *
 * Phase 2c — kuromoji (Japanese, full morphological analysis):
 *   - Pure JS bundled engine (~200 KB), downloaded IPADIC data pack (~3 MB)
 *   - Handles both segmentation and lemmatization in one call
 *   - Custom RN loader reads .dat.gz from device filesystem via expo-file-system
 *   - Falls back to regex + surface-as-lemma if data pack not downloaded
 *   - npm dependency: kuromoji (engine), fflate (zip extraction), pako (gzip)
 *
 * Phase 2d — kuromoji-ko (Korean, full morphological analysis):
 *   - Pure TS bundled engine (~200 KB), downloaded mecab-ko-dic data pack (~2 MB)
 *   - Same custom RN loader pattern as Phase 2c
 *   - Inline shim classes for DynamicDictionaries internals (kuromoji-ko is tsup-bundled)
 *   - Token lemma extracted from kuromoji-ko's expression field (e.g., '먹/VV+었/EP+다/EF')
 *   - npm dependency: kuromoji-ko (engine), doublearray (trie), pako (gzip)
 */

import Stemmer from 'arabic-stem';
import { newStemmer as snowballNewStemmer } from 'snowball-stemmers';
import { ExpressionToken } from 'kuromoji-ko';
import { PYTHON_API_URL } from '@/lib/api-url';
import { LEMMA_TABLE_CAP_LIMIT, LEMMA_TABLE_CAPPED_LANGS, TOKENIZER_CONFIG } from '@langplayer/shared';
import type { LemmatizedToken, TokenizerConfig } from '@langplayer/shared';
import { lemmatizeLogger } from '@/lib/logger';
import { isOfflineModeEnabled } from '@/lib/offline-mode';
import {
  tokenizeDictSegInWorker,
  tokenizeJapaneseInWorker,
  resetDictWorker,
} from '@/lib/tokenizer-worker';
import { cleanJapaneseLemma } from '@/lib/japanese-lemma';
import { romanize, ROMANIZABLE_LANGS } from '@/lib/romanize';
import {
  resolveSpanishEnclitic,
  spanishDiscoveryKeys,
} from '@/lib/spanish-enclitics';
import { cleanPronunciation, stripFootnoteSuffix } from '@langplayer/utils';

const { log, logwarn } = lemmatizeLogger;

const arabicStemmer = new Stemmer();

// ── Shared in-memory cache ──────────────────────────────────────────
// All callers share this Map, so if two components render the same text,
// only one server call is made. Keyed by `${l2}:${text}`.
const lemmatizeCache = new Map<string, LemmatizedToken[]>();

/**
 * LRU-aware cache setter — evicts oldest entry when at capacity.
 * Re-inserts on get to maintain LRU ordering via Map insertion order.
 */
const MAX_LEMMATIZE_CACHE = 2000; // ~2–10 MB worst case

function cacheSet(key: string, value: LemmatizedToken[]): void {
  if (lemmatizeCache.size >= MAX_LEMMATIZE_CACHE) {
    const firstKey = lemmatizeCache.keys().next().value;
    if (firstKey !== undefined) lemmatizeCache.delete(firstKey);
  }
  lemmatizeCache.set(key, value);
}

function cacheGet(key: string): LemmatizedToken[] | undefined {
  const value = lemmatizeCache.get(key);
  if (value !== undefined) {
    // Re-insert to promote to most-recent (LRU via Map insertion order)
    lemmatizeCache.delete(key);
    lemmatizeCache.set(key, value);
  }
  return value;
}

// ── In-flight request deduplication ─────────────────────────────────
// Prevents thundering herd when many components mount simultaneously
// and all miss the cache for the same text.
const lemmatizeInflight = new Map<string, Promise<LemmatizedToken[]>>();

// ── Tokenization ────────────────────────────────────────────────────

/**
 * Yield to the UI thread so long synchronous tokenization work can be
 * time-sliced (keeps scrolling/rendering responsive on long paragraphs).
 */
function yieldToUI(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Split text into word tokens using a regex.
 * Works for all space-separated languages (Category A, B, D, E in ARCH-018).
 *
 * Pattern: /[\w']+|[^\w\s']+/g
 * - `[\w']+` — word characters plus apostrophes (for contractions: don't, l'avion)
 * - `[^\w\s']+` — non-word, non-space, non-apostrophe characters (punctuation)
 */
function tokenizeWords(text: string): string[] {
  // Unicode-aware: JS \w is ASCII-only, so Greek/Cyrillic/Armenian/… words
  // were falling into the punctuation class and glued to adjacent commas
  // (e.g. "αιώνα," became one token). \p{M} keeps decomposed accents inside
  // the word run (e.g. pre-2018 normalized EPUB text).
  const matches = text.match(/[\p{L}\p{N}\p{M}']+|[^\p{L}\p{N}\p{M}\s']+/gu);
  return matches ?? [];
}

// ── Dict-Based Segmentation (Phase 2b) ──────────────────────────────
// Forward maximum matching using offline dictionary headwords.
// Used for CJK, Thai, Khmer, Burmese, Lao, Tibetan where words are
// not space-separated. Reuses the SPEC-013 offline dictionary SQLite.

/** In-memory cache of dict headword sets keyed by L2 code. */
const dictWordSets = new Map<string, Set<string>>();
const dictMaxWordLen = new Map<string, number>();
const dictPosByWord = new Map<string, Map<string, string>>();
const dictPronByWord = new Map<string, Map<string, string>>();

/**
 * Load the dictionary headword set for a language from the offline
 * dictionary SQLite database. Caches in memory for subsequent calls.
 *
 * Returns null if the dictionary is not downloaded for this language.
 */
async function loadDictWordSet(l2: string): Promise<{
  wordSet: Set<string>;
  maxWordLen: number;
  posByWord: Map<string, string>;
  pronByWord: Map<string, string>;
} | null> {
  // Check memory cache first
  const cached = dictWordSets.get(l2);
  if (cached) {
    return {
      wordSet: cached,
      maxWordLen: dictMaxWordLen.get(l2) ?? 5,
      posByWord: dictPosByWord.get(l2) ?? new Map(),
      pronByWord: dictPronByWord.get(l2) ?? new Map(),
    };
  }

  try {
    const { openOfflineDictionaryDB, openDictionaryDB } = await import('@/lib/dictionary-db');
    // Precompiled per-language files first; legacy central tables as fallback.
    let l2Db: Awaited<ReturnType<typeof openOfflineDictionaryDB>> | null = null;
    try {
      l2Db = await openOfflineDictionaryDB(l2);
    } catch {
      l2Db = null;
    }
    const db = l2Db ?? (await openDictionaryDB());
    const table = `dict_${l2.replace(/-/g, '_')}`;
    // part_of_speech is optional (not present in current zh downloads) —
    // probe defensively and fall back to the head/alternate query.
    let rows: Array<{
      head: string;
      pronunciation: string | null;
      part_of_speech: string | null;
    }>;
    try {
      rows = await db.getAllAsync<{ head: string; pronunciation: string | null; part_of_speech: string | null }>(
        // head = simplified form (zh/lzh), alternate = traditional form (zh/yue/lzh).
        // UNION dedupes across both scripts.
        `SELECT head, pronunciation, part_of_speech FROM ${table} WHERE head != ''
         UNION
         SELECT alternate, pronunciation, part_of_speech FROM ${table} WHERE alternate IS NOT NULL AND alternate != ''`,
      );
    } catch {
      try {
        rows = await db.getAllAsync<{ head: string; pronunciation: string | null; part_of_speech: string | null }>(
          `SELECT head, pronunciation FROM ${table} WHERE head != ''
           UNION
           SELECT alternate, pronunciation FROM ${table} WHERE alternate IS NOT NULL AND alternate != ''`,
        );
      } catch {
        rows = await db.getAllAsync<{ head: string; pronunciation: string | null; part_of_speech: string | null }>(
          `SELECT head, NULL AS pronunciation FROM ${table} WHERE head != ''
           UNION
           SELECT alternate, NULL AS pronunciation FROM ${table} WHERE alternate IS NOT NULL AND alternate != ''`,
        );
      }
    }
    if (!rows || rows.length === 0) return null;

    const wordSet = new Set<string>();
    const posByWord = new Map<string, string>();
    const pronByWord = new Map<string, string>();
    let maxWordLen = 1;
    for (const row of rows) {
      if (!wordSet.has(row.head)) {
        wordSet.add(row.head);
        if (row.part_of_speech) posByWord.set(row.head, row.part_of_speech);
        const pron = cleanPronunciation(row.pronunciation);
        if (pron) pronByWord.set(row.head, pron);
      }
      if (row.head.length > maxWordLen) maxWordLen = row.head.length;
    }
    if (l2 === 'th') {
      const pronCount = pronByWord.size;
      const sample = Array.from(pronByWord.entries()).slice(0, 8)
        .map(([w, p]) => `${w}→${p}`).join(', ');
      log(`[lemmatize] 📖 DICT-PRON l2=th ${pronCount}/${rows.length} words have pronunciation; sample: ${sample}`);
    }

    // Evict oldest language if at capacity (keep only last 3 to cap at ~3–6 MB)
    if (dictWordSets.size >= 3) {
      const firstKey = dictWordSets.keys().next().value;
      if (firstKey !== undefined) {
        dictWordSets.delete(firstKey);
        dictMaxWordLen.delete(firstKey);
        dictPosByWord.delete(firstKey);
        dictPronByWord.delete(firstKey);
      }
    }

    dictWordSets.set(l2, wordSet);
    dictMaxWordLen.set(l2, maxWordLen);
    dictPosByWord.set(l2, posByWord);
    dictPronByWord.set(l2, pronByWord);
    return { wordSet, maxWordLen, posByWord, pronByWord };
  } catch {
    // Table doesn't exist (dict not downloaded) or DB error
    return null;
  }
}

/**
 * Forward maximum matching word segmentation.
 *
 * At each position in the text, find the longest dictionary word that
 * starts at that position. If no match, emit a single-character token.
 *
 * This is the same core algorithm used by jieba (Chinese tokenizer) —
 * without the HMM layer for unknown words (~+5% accuracy). If the
 * missing ~5% proves insufficient, we can explore WASM jieba or a
 * lightweight HMM in pure JS using bigram frequencies.
 *
 * @param text - The text to segment
 * @param wordSet - Set of known dictionary headwords
 * @param maxWordLen - Maximum word length in the dictionary
 * @returns Promise of segmented tokens (async so long text can yield to the UI)
 */
async function maxMatchSegment(text: string, wordSet: Set<string>, maxWordLen: number): Promise<string[]> {
  const result: string[] = [];
  let i = 0;
  let charsSinceYield = 0;
  while (i < text.length) {
    // Group ASCII letters/digits into one token (ISBN, 978, URLs) instead of
    // emitting char-by-char tokens — matches the online jieba output and keeps
    // the tokenized rendering from looking spaced out.
    if (/[A-Za-z0-9]/.test(text[i]!)) {
      let j = i + 1;
      while (j < text.length && /[A-Za-z0-9]/.test(text[j]!)) j++;
      result.push(text.slice(i, j));
      i = j;
      continue;
    }
    let longestMatch = text[i]!;
    const searchEnd = Math.min(i + maxWordLen, text.length);
    for (let len = searchEnd - i; len >= 1; len--) {
      const candidate = text.slice(i, i + len);
      if (wordSet.has(candidate)) {
        longestMatch = candidate;
        break;
      }
    }
    // Thai/SEA spacing marks (\p{M}) must stay attached to the previous token
    // — standalone marks render disjoined in ruby mode (same text-run rule as
    // the worker's dict segmentation).
    if (longestMatch.length === 1 && /\p{M}/u.test(text[i]!) && result.length > 0) {
      result[result.length - 1]! += text[i]!;
      i++;
      continue;
    }
    result.push(longestMatch);
    i += longestMatch.length;
    charsSinceYield += longestMatch.length;
    // Time-slice: let the UI breathe between chunks of long text.
    if (charsSinceYield >= 200) {
      charsSinceYield = 0;
      await yieldToUI();
    }
  }
  return result;
}

/**
 * Segment text using the best available method for the language.
 *
 * For languages with `needsDictSegmentation` (CJK, Thai, Khmer, etc.):
 *   1. Try offline dictionary headword set → maxMatchSegment
 *   2. Fall back to regex word-split (tokenizeWords)
 *
 * For all other languages:
 *   1. Regex word-split (always available)
 */
async function segmentText(text: string, l2: string, config: TokenizerConfig | undefined): Promise<string[]> {
  // Phase 2b: Dict-based segmentation for CJK/SEA languages
  if (config?.needsDictSegmentation) {
    const dictData = await loadDictWordSet(l2);
    if (dictData) {
    log(`[lemmatize] 📖 DICT-SEG l2=${l2} words=${dictData.wordSet.size} maxLen=${dictData.maxWordLen}`);
      return await maxMatchSegment(text, dictData.wordSet, dictData.maxWordLen);
    }
    log(`[lemmatize] 📖 DICT-MISS l2=${l2} → falling to regex`);
  }

  // Default: regex word-split (works for all space-separated languages)
  log(`[lemmatize] 📝 REGEX-SPLIT l2=${l2} text="${text.slice(0, 50)}…"`);
  return tokenizeWords(text);
}

// ── Lemmatization strategies ───────────────────────────────────────

/**
 * Each token is its own lemma (surface-as-lemma).
 *
 * For languages where the inflected form equals the base form
 * (Chinese, Vietnamese, Thai, etc.) or as a last-resort fallback
 * for all languages when no other strategy is available.
 */
function surfaceAsLemma(tokens: string[]): LemmatizedToken[] {
  return tokens.map((t) => ({
    text: t,
    lemmas: [{ lemma: t }],
    source: 'surface',
  }));
}

/**
 * Arabic lemmatization using arabic-stem (pure JS, ~15 KB).
 * Covers ~85% of forms via suffix stripping + pattern matching.
 *
 * Falls back to surface-as-lemma on any stemmer error.
 */
function lemmatizeArabic(words: string[]): LemmatizedToken[] {
  return words.map((t) => {
    try {
      const result = arabicStemmer.stem(t);
      const stem = result.stem?.[0];
      return {
        text: t,
        lemmas: [{ lemma: stem || t }],
        pronunciation: result.normalized !== t ? result.normalized : undefined,
        source: 'arabic-stem',
      };
    } catch {
      return { text: t, lemmas: [{ lemma: t }], source: 'arabic-stem' };
    }
  });
}

// ── Snowball stemmer singleton ───────────────────────────────────────
// Lazily-initialized stemmers, one per language. snowball-stemmers
// are pure JS (~25 KB each, bundled at build time) — no data files.

const snowballStemmers = new Map<string, (word: string) => string>();

/** Suppletive Korean honorific lemmas (ARCH-018 kuromoji-ko table):
 *  드시다 (honorific of 먹다) canonicalizes to 들다, not 드시다. */
const KO_SUPPLETIVE_LEMMAS: Record<string, string> = {
  드시: '들다',
};

/** Predicate tags that get 다 appended by kuromoji-ko's lemma logic. */
const KO_VERB_TAGS = new Set(['VV', 'VA', 'VX', 'VCP', 'VCN']);

/**
 * Dictionary form for a kuromoji-ko Korean token.
 *
 * Uses the library's own `ExpressionToken.lemma` (morpheme + 다 for verbs
 * and adjectives) instead of re-implementing root+다 by hand — the hand-rolled
 * version missed stems like 읽/아프/없. Falls back to surface + 다 when the
 * token itself is tagged as a predicate but carries no expression.
 */
function koreanDictionaryLemma(
  surface: string,
  expression: string | undefined,
  pos: string | undefined,
): string {
  if (expression && expression !== '*' && expression !== surface) {
    const firstPart = expression.split('+')[0];
    if (firstPart) {
      try {
        return new ExpressionToken(firstPart).lemma;
      } catch {
        // Malformed expression — fall through to surface handling.
      }
    }
  }
  if (pos && KO_VERB_TAGS.has(pos) && !surface.endsWith('다')) {
    return surface + '다';
  }
  return surface;
}

function getSnowballStemmer(snowballCode: string): ((word: string) => string) | null {
  const cached = snowballStemmers.get(snowballCode);
  if (cached) return cached;
  if (typeof snowballNewStemmer !== 'function') {
    // snowball-stemmers is CommonJS; if the bundler interop ever fails to
    // provide the named export, degrade to surface-as-lemma instead of
    // crashing the whole offline fallback chain.
    logwarn(`[Tokenizer] snowball-stemmers unavailable (${snowballCode}) — falling back to surface lemma`);
    return null;
  }
  try {
    const instance = snowballNewStemmer(snowballCode);
    const stemmer = (word: string) => instance.stem(word);
    snowballStemmers.set(snowballCode, stemmer);
    return stemmer;
  } catch (e) {
    logwarn(`[Tokenizer] snowball-stemmers init failed (${snowballCode}):`, e);
    return null;
  }
}

// ── Local lemmatization (offline fallback) ───────────────────────────

/**
 * Apply the full local (offline) lemmatization chain for a batch of words.
 *
 * Per-word fallback order:
 *   1. Lemma table SQLite lookup (if hasLemmaTable and table is downloaded)
 *   2. Surface form as lemma when the lemma table is present but misses —
 *      mirrors the server's LemmatizationList/Simplemma fallback and avoids
 *      Snowball stems (blancura→blancur) that never match dictionary heads.
 *   3. Snowball stemmer (if snowballCode is configured and no table exists)
 *   4. arabic-stem (if l2 === 'ar')
 *   5. Surface form as lemma (always available)
 *
 * On first call for a language, fires a background download of the lemma
 * table if one is configured but not yet downloaded. Subsequent calls
 * benefit from the downloaded table.
 *
 * POS note: lemma-table / snowball / surface paths have no local POS source,
 * so their lemmas carry no `part_of_speech` (equivalent to the server's
 * `''` for LemmatizationList/fallback). POS parity only applies where the
 * engine itself provides tags (kuromoji ja/ko, dictionary sidecar for zh).
 */
async function lemmatizeLocal(
  words: string[],
  l2: string,
  config: TokenizerConfig | undefined,
): Promise<LemmatizedToken[]> {
  // Fast path: no config at all → surface-as-lemma for everything
  if (!config) {
    log(`[lemmatize] 🏷️ SURFACE-AS-LEMMA l2=${l2} words=${words.length} (no config)`);
    return surfaceAsLemma(words);
  }

  // Track which strategy resolved each word (for logging)
  let tableHits = 0;
  let snowballHits = 0;

  // Check if lemma table is downloaded (non-blocking — if it's not ready
  // yet, we fall through to snowball/surface on this call).
  // OCR can attach a superscript footnote reference to the word ("raptaban¹²").
  // Keep the displayed token intact, but look up and stem the word without
  // the reference so it resolves to its lemma instead of the surface form.
  const lookups = words.map(stripFootnoteSuffix);
  let tableReady = false;
  if (config.hasLemmaTable) {
    try {
      const { hasLemmaTable } = await import('@/lib/tokenizer-db');
      tableReady = await hasLemmaTable(l2);
    } catch {
      // DB not open or error — proceed without table
    }
  }

  // Pre-warm lemma table lookups if available (batch for efficiency)
  let lemmaMap: Map<string, string[]> | null = null;
  if (tableReady) {
    try {
      // One SQLite query per chunk instead of one async round-trip per word.
      const { lookupLemmasBatch } = await import('@/lib/tokenizer-db');
      // Spanish also fetches the host-attestation probes (`unid`, `haced`,
      // `suscribiendo`…) in the same batch, so an attached form can be
      // decomposed offline against the existing table (SPEC-141 Stage 5).
      const surfaces = l2 === 'es'
        ? Array.from(new Set([...lookups, ...spanishDiscoveryKeys(lookups)]))
        : lookups;
      const results = await lookupLemmasBatch(l2, surfaces);
      if (results.size > 0) lemmaMap = results;
    } catch {
      // Table query failed — fall through to snowball/surface.
    }
  }

  // Get snowball stemmer if configured
  const stemmer = config.snowballCode
    ? getSnowballStemmer(config.snowballCode)
    : null;
  // When the real lemma table is installed, a miss should fall back to the
  // surface form (server parity) instead of Snowball. Snowball remains the
  // approximate path only when no lemma table is available at all.
  const preferSurfaceOnMiss = tableReady;

  // Process each word through the fallback chain
  const result = words.map((word, index) => {
    const lookup = lookups[index]!;
    // 1. Lemma table
    if (lemmaMap?.has(lookup)) {
      tableHits++;
      return {
        text: word,
        lemmas: lemmaMap.get(lookup)!.map((l) => ({ lemma: l })),
        source: 'lemma-table' as const,
      };
    }

    // 1b. Spanish attached pronouns (SPEC-141 Stage 5 amendment): decompose
    // an attached form against probes attested in the downloaded table and
    // return the verified base verb. No pronominal head is invented offline.
    if (l2 === 'es' && lemmaMap) {
      const enclitic = resolveSpanishEnclitic(lookup, (surface) => lemmaMap?.get(surface));
      if (enclitic.length > 0) {
        return {
          text: word,
          lemmas: enclitic.map((lemma) => ({ lemma })),
          source: 'spanish-enclitic' as const,
        };
      }
    }

    // 2. Snowball stemmer (only when no lemma table is installed)
    if (!preferSurfaceOnMiss && stemmer) {
      try {
        const stem = stemmer(lookup);
        if (stem && stem !== lookup) {
          snowballHits++;
          return { text: word, lemmas: [{ lemma: stem }], source: 'snowball' as const };
        }
      } catch {
        // Stemmer error — fall through
      }
    }

    // 3. Arabic stemmer (Phase 1) — bundled arabic-stem, no download
    if (config.usesArabicStem) {
      return { ...lemmatizeArabic([lookup])[0]!, text: word };
    }

    // 4. Surface as lemma
    return { text: word, lemmas: [{ lemma: lookup }], source: 'surface' as const };
  });

  // Attach romanization for the non-Latin scripts the server romanizes
  // (ko/ru/bg/uk/el/hy/ka/ar/hi) so offline tokens match online output. Word
  // tokens only — non-word tokens keep `lemmas: []` and no pronunciation.
  const romanizer = ROMANIZABLE_LANGS.has(l2) ? (word: string) => romanize(word, l2) : null;
  const romanized = romanizer
    ? result.map((t) => {
        if (t.lemmas.length === 0) return t;
        const pron = romanizer(t.text);
        return pron ? { ...t, pronunciation: pron } : t;
      })
    : result;

  const stemmed = romanized.filter(t => t.lemmas[0]?.lemma !== t.text).length;
  const sample = romanized.filter(t => t.lemmas[0]?.lemma !== t.text).slice(0, 10)
    .map(t => `${t.text}→${t.lemmas[0]?.lemma}`).join(', ');
  log(`[lemmatize] 🏷️ LOCAL-DONE l2=${l2} words=${romanized.length} stemmed=${stemmed} table=${tableHits} snowball=${snowballHits} sample="${sample}"`);

  return romanized;
}

// Track which languages we've already attempted background download for,
// plus the timestamp of the last attempt (for retry on failure).
const lemmaDownloadState = new Map<string, number>();

/** Retry failed lemma table downloads after this many ms. */
const LEMMA_DOWNLOAD_RETRY_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Fire-and-forget background download of lemma table.
 * Called on first local fallback invocation for a language.
 * Retries after LEMMA_DOWNLOAD_RETRY_MS on previous failure.
 */
function backgroundDownloadLemmaTable(l2: string, apiUrl: string): void {
  const lastAttempt = lemmaDownloadState.get(l2);
  if (lastAttempt !== undefined && Date.now() - lastAttempt < LEMMA_DOWNLOAD_RETRY_MS) {
    return;
  }
  lemmaDownloadState.set(l2, Date.now());

  // Don't await — fire and forget
  void import('@/lib/tokenizer-db').then(async ({ isLemmaTableCurrent, downloadLemmaTable }) => {
    // A v2 table stays readable (hasLemmaTable) while this refresh runs; only
    // skip when the installed table is already current. Don't download in
    // Offline Mode, where the fetch is blocked and just logs a scary error.
    if (await isLemmaTableCurrent(l2)) {
      log(`[lemmatize] ✅ lemma table already current — l2=${l2}`);
      return;
    }
    if (isOfflineModeEnabled()) {
      log(`[lemmatize] ⏭ skip background lemma download — offline mode — l2=${l2}`);
      return;
    }
    try {
      await downloadLemmaTable(
        l2,
        apiUrl,
        LEMMA_TABLE_CAPPED_LANGS.has(l2) ? LEMMA_TABLE_CAP_LIMIT : undefined,
      );
    } catch {
      // Non-fatal — the next local fallback retries after the throttle window.
    }
  }).catch((e) => {
    // Non-fatal: `hasLemmaTable` rejects when dictionary.db cannot be opened.
    // The next lemmatization retries after the throttle window.
    logwarn('[lemmatize] background lemma-table check failed:', (e as Error)?.message ?? e);
  });
}

/**
 * Fetch tokens from the server with a 3-second timeout.
 *
 * The server (POST /lemmatize-normalized) has the best accuracy —
 * it uses language-specific lemmatizers (MeCab, Jieba, Qalsadi, etc.)
 * and handles both tokenization and lemmatization in one call.
 *
 * Returns null on any failure (network error, timeout, non-2xx) —
 * the caller is expected to fall through to local fallback.
 */
async function lemmatizeFromServer(
  text: string,
  l2: string,
  signal?: AbortSignal,
): Promise<LemmatizedToken[] | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  const shortText = text.length > 50 ? text.slice(0, 50) + '…' : text;

  log(`[lemmatize] 🔵 REQ l2=${l2} text="${shortText}"`);

  try {
    const combinedSignal = signal
      ? anySignal(signal, controller.signal)
      : controller.signal;

    const response = await fetch(`${PYTHON_API_URL}/lemmatize-normalized`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, l2 }),
      signal: combinedSignal,
    });
    if (!response.ok) {
      log(`[lemmatize] ❌ HTTP ${response.status} l2=${l2} text="${shortText}"`);
      return null;
    }
    const data = await response.json();
    const tokens = (data.tokens ?? []) as LemmatizedToken[];
    const wordTokens = tokens.filter(t => t.lemmas.length > 0);
    const lemmaSample = wordTokens.slice(0, 10).map(t => `${t.text}→${t.lemmas[0]?.lemma}`).join(', ');
    log(`[lemmatize] ✅ RES l2=${l2} total=${tokens.length} words=${wordTokens.length} lemmas="${lemmaSample}"`);
    return tokens.map((t) => ({ ...t, source: 'server' as const }));
  } catch (e: any) {
    if (e?.name === 'AbortError') {
      log(`[lemmatize] ⏰ TIMEOUT l2=${l2} text="${shortText}"`);
    } else {
      log(`[lemmatize] ❌ ERR l2=${l2} text="${shortText}"`, e?.message ?? e);
    }
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// ── AbortSignal combiner ────────────────────────────────────────────

/**
 * Combine multiple AbortSignals into one.
 * The returned signal aborts when any of the input signals abort.
 * This allows the component's AbortSignal (from useEffect cleanup)
 * to cancel the server request alongside the internal 3s timeout.
 */
function anySignal(...signals: AbortSignal[]): AbortSignal {
  const controller = new AbortController();
  for (const sig of signals) {
    if (sig.aborted) {
      controller.abort(sig.reason);
      return controller.signal;
    }
    sig.addEventListener('abort', () => controller.abort(sig.reason), { once: true });
  }
  return controller.signal;
}

// ── Phase 2c/2d: kuromoji/kuromoji-ko (Japanese & Korean) ──────────
// Full morphological analysis: handles both segmentation and lemmatization
// in one call. Requires downloaded dictionary data pack on the device
// filesystem. Falls back to regex word-split + surface-as-lemma if the
// data pack is not available.
//
// Architecture:
//   getKuromojiTokenizer(l2) — singleton per language, lazily loads
//   resetTokenizer(l2) — resets singleton (called after data pack download)
//   tokenizeJapanese() / tokenizeKorean() — wraps engine output into
//     LemmatizedToken[] shape
//
// Languages:
//   ja — kuromoji, IPADIC dict (~3 MB), npm: kuromoji (Phase 2c)
//   ko — kuromoji-ko, mecab-ko-dic (~2 MB pruned), npm: kuromoji-ko (Phase 2d)

/**
 * Singleton promises for kuromoji-based tokenizers, keyed by language code.
 * Lazily initialized on first access.
 */
const kuromojiTokenizers = new Map<string, Promise<any | null>>();

/**
 * Get (or create) a kuromoji-based tokenizer singleton for a language.
 *
 * Lazily loads the dictionary data pack from the device filesystem on
 * first call. Returns null if the data pack has not been downloaded.
 * Subsequent calls reuse the cached instance.
 *
 * Currently supports:
 *   - 'ja' → kuromoji (IPADIC)
 *   - 'ko' → kuromoji-ko (mecab-ko-dic)
 *
 * @param l2 - Language code ('ja' or 'ko')
 */
async function getKuromojiTokenizer(l2: string): Promise<any | null> {
  const existing = kuromojiTokenizers.get(l2);
  if (existing) {
    log(`[lemmatize] 🤖 TOKENIZER-CACHED l2=${l2}`);
    return existing;
  }

  log(`[lemmatize] 🤖 TOKENIZER-INIT l2=${l2} (loading data pack…)`);
  const promise = (async () => {
    try {
      const { hasKuromojiData, getKuromojiDataPath } = await import('@/lib/tokenizer-db');
      const hasData = await hasKuromojiData(l2);
      if (!hasData) return null;

      const dicPath = getKuromojiDataPath(l2);

      if (l2 === 'ko') {
        const { loadKuromojiKo } = await import('@/lib/kuromoji-ko-loader');
        return await loadKuromojiKo(dicPath);
      }

      // Default to kuromoji (Japanese)
      const { loadKuromoji } = await import('@/lib/kuromoji-loader');
      const result = await loadKuromoji(dicPath);
      log(`[lemmatize] 🤖 TOKENIZER-READY l2=${l2} loaded=${!!result}`);
      return result;
    } catch (e) {
      logwarn(`[Tokenizer] kuromoji (${l2}) init error:`, e);
      return null;
    }
  })();

  kuromojiTokenizers.set(l2, promise);
  return promise;
}

/**
 * Reset a kuromoji-based tokenizer singleton for a language.
 *
 * Called after the data pack finishes downloading so the next
 * lemmatizeText() call will load the fresh dictionary files.
 *
 * @param l2 - Language code ('ja', 'ko', etc.)
 */
export function resetTokenizer(l2: string): void {
  kuromojiTokenizers.delete(l2);
}

/**
 * Drop all in-memory tokenizer/lemma state for a language.
 *
 * Called when an offline dictionary is deleted so stale headword sets,
 * kuromoji singletons, and cached lemmatizations don't linger after the
 * on-device data is gone.
 */
export function clearDictionaryCaches(l2: string): void {
  dictWordSets.delete(l2);
  dictMaxWordLen.delete(l2);
  dictPosByWord.delete(l2);
  dictPronByWord.delete(l2);
  kuromojiTokenizers.delete(l2);
  lemmaDownloadState.delete(l2);
  resetDictWorker(l2);

  for (const key of [...lemmatizeCache.keys()]) {
    if (key.startsWith(`${l2}:`)) lemmatizeCache.delete(key);
  }
  for (const key of [...lemmatizeInflight.keys()]) {
    if (key.startsWith(`${l2}:`)) lemmatizeInflight.delete(key);
  }
}

/**
 * Backward-compatible alias for resetTokenizer('ja').
 */
export function resetJaTokenizer(): void {
  resetTokenizer('ja');
}

/**
 * Backward-compatible alias for resetTokenizer('ko').
 */
export function resetKoTokenizer(): void {
  resetTokenizer('ko');
}

/**
 * Split long text into chunks at natural boundaries so tokenization can
 * yield to the UI between chunks. Short texts (typical subtitle lines) are
 * returned untouched as a single chunk.
 *
 * Boundaries are chosen at sentence-final punctuation first, then whitespace,
 * then a hard length split (rare) — never inside a normal word.
 */
function chunkTextForYield(text: string, maxChunk = 300): string[] {
  if (text.length <= maxChunk) return [text];
  const chunks: string[] = [];
  const lowerBound = Math.floor(maxChunk / 2);
  let rest = text;
  while (rest.length > maxChunk) {
    let cut = -1;
    for (let i = maxChunk - 1; i >= lowerBound; i--) {
      const ch = rest[i];
      if (ch === '。' || ch === '！' || ch === '？' || ch === '…' || ch === '!' || ch === '?' || ch === '；' || ch === ';') {
        cut = i + 1;
        break;
      }
    }
    if (cut === -1) {
      for (let i = maxChunk - 1; i >= lowerBound; i--) {
        if (/\s/.test(rest[i]!)) {
          cut = i + 1;
          break;
        }
      }
    }
    if (cut === -1) cut = maxChunk;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest.length > 0) chunks.push(rest);
  return chunks;
}

/**
 * Tokenize and lemmatize Japanese text using kuromoji.
 *
 * kuromoji performs morphological analysis: segmentation + POS tagging +
 * lemmatization (basic_form). Each token's `basic_form` is the dictionary
 * lemma form (e.g., 食べた → 食べる, 美味しかった → 美味しい).
 *
 * @param text - Japanese text to analyze
 * @returns LemmatizedToken[] with kuromoji's results, or null if
 *   kuromoji is not available (data pack not downloaded / error)
 */
async function tokenizeJapanese(text: string): Promise<LemmatizedToken[] | null> {
  log(`[lemmatize] 🤖 JA-TOKENIZE start text="${text.slice(0, 40)}…"`);
  const t0 = Date.now();
  const tokenizer = await getKuromojiTokenizer('ja');
  if (!tokenizer) {
    log(`[lemmatize] 🤖 JA-NO-TOKENIZER`);
    return null;
  }

  try {
    const chunks = chunkTextForYield(text);
    const out: LemmatizedToken[] = [];
    for (let ci = 0; ci < chunks.length; ci++) {
      if (ci > 0) await yieldToUI();
      const tokens = tokenizer.tokenize(chunks[ci]) as Array<{
        surface_form: string;
        basic_form: string;
        reading?: string;
        pronunciation?: string;
        pos?: string;
      }>;
      for (const t of tokens) {
        out.push({
          text: t.surface_form,
          lemmas: [{
            lemma: cleanJapaneseLemma(t.surface_form, t.basic_form),
            part_of_speech: t.pos || undefined,
          }],
          // Include reading if available (kuromoji provides this for most
          // tokens, useful for furigana rendering in the UI)
          ...(t.reading ? { pronunciation: t.reading } : {}),
          source: 'ja-kuromoji' as const,
        });
      }
    }
    return out;
  } catch (e) {
    logwarn('[Tokenizer] kuromoji tokenize error:', e);
    return null;
  } finally {
    log(`[lemmatize] 🤖 JA-TOKENIZE done took=${Date.now() - t0}ms`);
  }
}

/**
 * Tokenize and lemmatize Korean text using kuromoji-ko.
 *
 * kuromoji-ko performs morphological analysis: segmentation + POS tagging +
 * lemmatization. Korean verbs and adjectives inflect heavily. kuromoji-ko
 * returns tokens with an `expression` field containing the decomposed form
 * (e.g., '먹었습니다' → expression: '먹/VV+었/EP+습니다/EF'). The lemma
 * (dictionary form) is the root verb/adjective + '다' suffix.
 *
 * For simple tokens (nouns, particles), the surface form is the lemma.
 *
 * @param text - Korean text to analyze
 * @returns LemmatizedToken[] with kuromoji-ko's results, or null if
 *   kuromoji-ko is not available (data pack not downloaded / error)
 */
async function tokenizeKorean(text: string): Promise<LemmatizedToken[] | null> {
  log(`[lemmatize] 🤖 KO-TOKENIZE start text="${text.slice(0, 40)}…"`);
  const tokenizer = await getKuromojiTokenizer('ko');
  if (!tokenizer) {
    log(`[lemmatize] 🤖 KO-NO-TOKENIZER`);
    return null;
  }

  try {
    const chunks = chunkTextForYield(text);
    const out: LemmatizedToken[] = [];
    let pronRomanized = 0;
    let pronNone = 0;
    for (let ci = 0; ci < chunks.length; ci++) {
      if (ci > 0) await yieldToUI();
      const tokens = tokenizer.tokenize(chunks[ci]) as Array<{
        surface_form: string;
        expression?: string;
        pos?: string;
        reading?: string;
        type?: string;
        word_type?: string;
      }>;
      for (const t of tokens) {
        // Dictionary form comes from the library (ExpressionToken.lemma),
        // which adds 다 for verbs/adjectives. Expression format:
        // '먹/VV+었/EP+습니다/EF' → first part '먹/VV' → lemma '먹다'.
        let lemma = koreanDictionaryLemma(t.surface_form, t.expression, t.pos);
        let lemmaPos = t.pos;

        if (t.expression && t.expression !== '*' && t.expression !== t.surface_form) {
          const firstPart = t.expression.split('+')[0];
          if (firstPart) {
            try {
              lemmaPos = new ExpressionToken(firstPart).pos;
            } catch {
              // Keep the token-level POS on malformed expressions.
            }
          }
        }

        // Suppletive override (드시 → 들다) applies to the dictionary root
        // (with or without the 다 suffix).
        const suppletive =
          KO_SUPPLETIVE_LEMMAS[lemma] ??
          (lemma.endsWith('다') ? KO_SUPPLETIVE_LEMMAS[lemma.slice(0, -1)] : undefined);
        if (suppletive) lemma = suppletive;

        // Korean phonetics are the Latin romanization (koroman) — matching
        // the server. kuromoji-ko's `reading` is Hangul and is usually
        // identical to the surface, which would suppress ruby rendering
        // (`pronunciation === word` → no ruby), so we never use it here.
        const isHangul = /[\uAC00-\uD7A3]/.test(t.surface_form);
        const pron = isHangul ? romanize(t.surface_form, 'ko') : undefined;
        if (isHangul) pronRomanized++;
        else pronNone++;

        out.push({
          text: t.surface_form,
          lemmas: [{ lemma, part_of_speech: lemmaPos || undefined }],
          ...(pron ? { pronunciation: pron } : {}),
          source: 'ko-kuromoji' as const,
        });
      }
    }
    const pronEqSurface = out.filter((t) => t.pronunciation && t.pronunciation === t.text).length;
    log(`[lemmatize] 🎙 KO-PRON l2=ko tokens=${out.length} romanized=${pronRomanized} none=${pronNone} pronEqSurface=${pronEqSurface} sample=${out.slice(0, 12).map((t) => `${t.text}→${t.pronunciation ?? '∅'}`).join(', ')}`);
    return out;
  } catch (e) {
    logwarn('[Tokenizer] kuromoji-ko tokenize error:', e);
    return null;
  } finally {
    log(`[lemmatize] 🤖 KO-TOKENIZE done`);
  }
}

// ── Public API ──────────────────────────────────────────────────────

/** Whitespace or punctuation/symbol-only token → canonical non-word. */
const NONWORD_RE = /^[\s\p{P}\p{S}]+$/u;

function isNonWordToken(text: string): boolean {
  return text.length > 0 && NONWORD_RE.test(text);
}

/**
 * Canonicalize local tokens to the unified contract (SPEC-018 / ARCH-016):
 * whitespace and punctuation/symbol tokens become non-interactive
 * (`lemmas: []`), and any whitespace the tokenizer dropped (regex path,
 * kuromoji chunking) is restored as gap tokens from the original text —
 * mirroring the server's `_recover_spaces`. This guarantees the token list
 * reconstructs `text` exactly, so format ranges and search highlights stay
 * aligned on every local path.
 */
function canonicalizeLocalTokens(tokens: LemmatizedToken[], text: string): LemmatizedToken[] {
  const result: LemmatizedToken[] = [];
  let pos = 0;
  for (const token of tokens) {
    const tokenText = token.text;
    if (!tokenText) {
      result.push(token);
      continue;
    }
    const idx = text.indexOf(tokenText, pos);
    if (idx > pos) {
      for (let i = pos; i < idx; i++) {
        const ch = text[i]!;
        if (ch === ' ' || ch === '\n' || ch === '\t') {
          result.push({ text: ch, lemmas: [] });
        }
      }
    }
    result.push(isNonWordToken(tokenText) ? { ...token, lemmas: [] } : token);
    pos = idx >= 0 ? idx + tokenText.length : pos + tokenText.length;
  }
  // Trailing whitespace after the last token (regex path drops it).
  for (let i = pos; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === ' ' || ch === '\n' || ch === '\t') {
      result.push({ text: ch, lemmas: [] });
    }
  }
  return result;
}

/**
 * Run the full local (offline) fallback chain and cache the result.
 *
 * Order: kuromoji/kuromoji-ko (JA/KO) → dict-based segmentation (CJK/SEA)
 * → regex word-split → lemma table → snowball → arabic-stem → surface.
 */
async function runLocalFallback(
  text: string,
  l2: string,
  cacheKey: string,
): Promise<LemmatizedToken[]> {
  const tokens = await runLocalFallbackRaw(text, l2);
  const canonical = canonicalizeLocalTokens(tokens, text);
  cacheSet(cacheKey, canonical);
  return canonical;
}

/** Raw fallback chain (no canonicalization/caching — see runLocalFallback). */
async function runLocalFallbackRaw(
  text: string,
  l2: string,
): Promise<LemmatizedToken[]> {
  log(`[lemmatize] 🔽 FALLBACK l2=${l2} text="${text.slice(0, 50)}…"`);
  const config = TOKENIZER_CONFIG[l2];

  // Background download for future calls (fire-and-forget)
  if (config?.hasLemmaTable) {
    backgroundDownloadLemmaTable(l2, PYTHON_API_URL);
  }

  // Phase 2c/2d: kuromoji/kuromoji-ko (Japanese & Korean).
  // Full morphological analysis — handles both segmentation and
  // lemmatization in one call with best offline accuracy.
  if (config?.needsKuromoji) {
    // WebView worker first (off the RN JS thread) — ja only for now; the
    // main-thread kuromoji singleton remains the fallback.
    if (l2 === 'ja') {
      log(`[lemmatize] 🤖 WEBVIEW-WORKER l2=${l2} text="${text.slice(0, 50)}…"`);
      const workerTokens = await tokenizeJapaneseInWorker(text);
      if (workerTokens && workerTokens.length > 0) {
        log(`[lemmatize] ✅ WEBVIEW-WORKER OK l2=${l2} tokens=${workerTokens.length}`);
        return workerTokens;
      }
      log(`[lemmatize] ⚠️ WEBVIEW-WORKER UNAVAIL l2=${l2} → main-thread kuromoji`);
    }
    const tokenizeFn = l2 === 'ko' ? tokenizeKorean : l2 === 'ja' ? tokenizeJapanese : null;
    if (tokenizeFn) {
      log(`[lemmatize] 🤖 KUPOMOJI l2=${l2} text="${text.slice(0, 50)}…"`);
      const kuromojiTokens = await tokenizeFn(text);
      if (kuromojiTokens) {
        log(`[lemmatize] ✅ KUPOMOJI OK l2=${l2} tokens=${kuromojiTokens.length}`);
        return kuromojiTokens;
      }
      // Data pack not available — fall through to generic path
      log(`[lemmatize] ⚠️ KUPOMOJI UNAVAIL l2=${l2} → falling to segment+local`);
    }
  }

  // Phase 2b: Use dict-based segmentation for CJK/SEA languages
  // Falls back to regex word-split if dict not downloaded
  if (config?.needsDictSegmentation) {
    // WebView worker first — it internally waits for a launch-time warm so
    // even the first page uses the worker when possible.
    log(`[lemmatize] 🤖 WEBVIEW-DICT-WORKER l2=${l2} text="${text.slice(0, 50)}…"`);
    const workerTokens = await tokenizeDictSegInWorker(text, l2);
    if (workerTokens && workerTokens.length > 0) {
      log(`[lemmatize] ✅ WEBVIEW-DICT-WORKER OK l2=${l2} tokens=${workerTokens.length}`);
      return workerTokens;
    }
    log(`[lemmatize] ⚠️ WEBVIEW-DICT-WORKER UNAVAIL l2=${l2} → main-thread dict-seg`);
  }
  log(`[lemmatize] 🔽 GENERIC-FALLBACK l2=${l2} (${config?.needsKuromoji ? 'kuromoji unavailable' : 'no kuromoji for this lang'})`);
  const words = await segmentText(text, l2, config);
  const tokens = await lemmatizeLocal(words, l2, config);
  // If dict segmentation actually ran (dictionary downloaded), attach the
  // dictionary's POS when available and mark the source. POS is absent from
  // current zh downloads, so lemmas keep `part_of_speech` undefined until a
  // server-side head→POS sidecar exists (Phase 1 follow-up).
  if (config?.needsDictSegmentation) {
    const dictData = await loadDictWordSet(l2);
    if (dictData) {
      const posByWord = dictData.posByWord;
      const pronByWord = dictData.pronByWord;
      return tokens.map(t => {
        if (t.lemmas.length === 0) return t;
        const pron = t.pronunciation ?? pronByWord.get(t.lemmas[0]?.lemma ?? t.text);
        return {
          ...t,
          ...(pron ? { pronunciation: pron } : {}),
          lemmas: t.lemmas.map(l => ({ ...l, part_of_speech: l.part_of_speech ?? posByWord.get(l.lemma) })),
          source: 'dict-seg' as const,
        };
      });
    }
  }
  return tokens;
}

/**
 * Single entry point for lemmatization on mobile.
 *
 * Pipeline:
 *   1. In-memory cache hit → instant return
 *   2. Offline Mode active → local fallback (no network attempt at all)
 *   3. POST /lemmatize-normalized (server, 3s timeout) → cache & return
 *   4. Local fallback (regex split + surface/stem) → cache & return
 *
 * The server is always preferred when reachable (best accuracy).
 * Local fallback produces lower-accuracy tokens but is always available.
 *
 * @param text - The text to tokenize and lemmatize
 * @param l2 - Target language code (e.g., 'zh', 'ja', 'ar', 'de')
 * @param signal - Optional AbortSignal for cancellation
 * @returns Array of LemmatizedToken. Never throws — degrades gracefully.
 */
export async function lemmatizeText(
  text: string,
  l2: string,
  signal?: AbortSignal,
): Promise<LemmatizedToken[]> {
  const cacheKey = `${l2}:${text}`;

  // 1. In-memory cache
  const cached = cacheGet(cacheKey);
  if (cached) {
    log(`[lemmatize] 💾 CACHE HIT l2=${l2} text="${text.slice(0, 50)}…"`);
    return cached;
  }

  // In-flight deduplication so concurrent callers for the same text share
  // one request (server or local fallback).
  let inflight = lemmatizeInflight.get(cacheKey);
  if (inflight) {
    log(`[lemmatize] 🔗 REUSE in-flight l2=${l2} text="${text.slice(0, 50)}…"`);
    return inflight;
  }

  log(`[lemmatize] 🚀 DISPATCH l2=${l2} text="${text.slice(0, 50)}…"`);

  // 2. Offline Mode: skip the server round-trip entirely. The network gate
  //    would reject instantly anyway, but skipping keeps the local fallback
  //    instant and makes the intent explicit in logs.
  if (isOfflineModeEnabled()) {
    log(`[lemmatize] 🚫 OFFLINE-MODE l2=${l2} text="${text.slice(0, 50)}…" → local fallback`);
    inflight = runLocalFallback(text, l2, cacheKey).finally(() => {
      lemmatizeInflight.delete(cacheKey);
    });
    lemmatizeInflight.set(cacheKey, inflight);
    return inflight;
  }

  // 3. Server (primary) — with in-flight deduplication so concurrent
  //    callers for the same text share one request.
  inflight = lemmatizeFromServer(text, l2, signal)
      .then((serverTokens) => {
        if (serverTokens) {
          cacheSet(cacheKey, serverTokens);
          return serverTokens;
        }
        // 4. Local fallback — extended chain
        return runLocalFallback(text, l2, cacheKey);
      })
      .finally(() => {
        lemmatizeInflight.delete(cacheKey);
      });
    lemmatizeInflight.set(cacheKey, inflight);

  return inflight;
}

/**
 * Pre-warm the local tokenizer machinery (kuromoji data pack + dictionary
 * headword set) in the background so the first visible line doesn't pay the
 * full one-time initialization cost. Fire-and-forget; safe to call from
 * every TokenizedText mount (singletons dedupe the work).
 */
export function prewarmLocalLemmatizer(l2: string): void {
  const config = TOKENIZER_CONFIG[l2];
  if (config?.needsKuromoji) {
    void getKuromojiTokenizer(l2);
  }
  if (config?.needsDictSegmentation) {
    void loadDictWordSet(l2).catch(() => null);
  }
}

// ── Eval/test hooks (SPEC-058) ─────────────────────────────────────
// Exported for the automated offline tokenizer eval suite
// (apps/mobile/tests/tokenizer-eval). Production behavior is unchanged —
// these are the same functions the app's local fallback chain calls.
export { runLocalFallback, runLocalFallbackRaw, canonicalizeLocalTokens };
