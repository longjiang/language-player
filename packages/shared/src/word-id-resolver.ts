import type { DictionaryEntry, SavedEntrySnapshot } from './types';

/**
 * Word ID resolution — decomposes word IDs into (dictionary, entry) pairs
 * for navigation and bookmark-state detection.
 *
 * All saved words and dictionary entries share the same ID scheme
 * (see ADR 0006 § Dictionary Entry ID Schemes):
 *
 *   CEDICT (zh):    寬廣,kuān_guǎng,0    → dict=cedict,     id=寬廣,kuān_guǎng,0
 *   EDICT (ja):     93628                → dict=edict,       id=93628
 *   Kengdic (ko):   500885               → dict=kengdic,     id=500885
 *   Wiktionary:     w1190326473          → dict=wiktionary,  id=w1190326473
 *   LLM:            llm-ja-56818f257212  → dict=llm,         id=ja-56818f257212
 *
 * Since both sides use the same scheme, saved-word matching is a direct
 * string comparison. Decomposition is only needed for navigation (constructing
 * the /dictionary/entry route) and for disambiguating pure-digit IDs between
 * EDICT and Kengdic.
 */

export interface WordIdDecomposition {
  /** Dictionary identifier for the /dictionary/entry endpoint (e.g., 'cedict', 'edict', 'llm') */
  dict: string;
  /** Scoped entry ID within that dictionary */
  id: string;
}

/**
 * Decompose a word ID into its dictionary and scoped entry ID.
 *
 * Detection rules (order matters — each pattern is mutually exclusive):
 *   1. Contains ','        → CEDICT
 *   2. LLM prefix or language-prefixed hash → LLM (strip optional llm-)
 *   3. /^w\d+$/            → Wiktionary
 *   4. /^\d+$/ + l2='ja'   → EDICT
 *   5. /^\d+$/ + l2='ko'   → Kengdic
 *   6. /^\d+$/ + other     → Wiktionary (legacy numeric-only IDs)
 *
 * Returns null for unrecognized formats.
 */
export function decomposeWordId(
  wordId: string,
  l2: string,
): WordIdDecomposition | null {
  // CEDICT: comma-separated — {traditional},{pinyin_with_underscores},{index}
  if (wordId.includes(',')) {
    return { dict: 'cedict', id: wordId };
  }

  // LLM: llm-{l2}-{12-char-md5-hash}
  if (wordId.startsWith('llm-')) {
    // Strip 'llm-' prefix to get the scoped ID for the /dictionary/entry endpoint
    return { dict: 'llm', id: wordId.slice(4) };
  }

  // The current LLM API returns its scoped hash directly. Some clients saved
  // this value as-is rather than adding the documented llm- prefix.
  // Require the current language + hexadecimal hash to avoid reclassifying
  // arbitrary composite IDs as LLM entries.
  const language = (l2.split('-')[0] ?? l2).toLowerCase();
  const scopedLlm = /^([a-z]{2,3})-([0-9a-f]{6,})$/i.exec(wordId);
  if (scopedLlm && scopedLlm[1]?.toLowerCase() === language) {
    return { dict: 'llm', id: wordId };
  }

  // Wiktionary: w + djb2 hash digits
  if (/^w\d+$/.test(wordId)) {
    return { dict: 'wiktionary', id: wordId };
  }

  // Pure digits — disambiguate EDICT vs Kengdic by language
  if (/^\d+$/.test(wordId)) {
    if (l2 === 'ja') return { dict: 'edict', id: wordId };
    if (l2 === 'ko') return { dict: 'kengdic', id: wordId };
    // Some languages (ru, tlh, yue) have legacy numeric-only Wiktionary IDs
    return { dict: 'wiktionary', id: wordId };
  }

  return null;
}

/**
 * Check whether a word ID is present in the saved-words store.
 *
 * Since dictionary entries and saved words use the same raw ID scheme,
 * this is a direct string comparison — no resolution needed.
 */
export function isWordSaved(
  hasSavedWord: (l2Code: string, wordId: string) => boolean,
  l2Code: string,
  wordId: string,
): boolean {
  return hasSavedWord(l2Code, wordId);
}

/**
 * True when an API entry id refers to the same entry as a saved word id.
 *
 * Saved LLM word ids carry the `llm-` prefix (e.g. "llm-ja-abc123") while the
 * `/dictionary/entry` API may return the scoped id ("ja-abc123"). Exact match
 * wins; otherwise the saved id is decomposed and compared to the scoped form.
 */
export function isSameEntryId(
  savedWordId: string,
  entryId: string | undefined,
  l2: string,
): boolean {
  if (!entryId) return false;
  if (entryId === savedWordId) return true;
  const decomposed = decomposeWordId(savedWordId, l2);
  if (decomposed && entryId === decomposed.id) return true;
  if (decomposed?.dict !== 'llm') return false;
  const candidate = decomposeWordId(entryId, l2);
  return candidate?.dict === 'llm' && candidate.id === decomposed.id;
}


/** Keep a bounded original LLM definition, never a text-search replacement or
 * context sentence. Both legacy prefixed and scoped IDs refer to one entry. */
export function createSavedEntrySnapshot(
  savedId: string, l2: string, l1: string, entry: DictionaryEntry | null | undefined, recovered = false,
): SavedEntrySnapshot | undefined {
  if (!entry || entry.dictionary?.id !== 'llm' || decomposeWordId(savedId, l2)?.dict !== 'llm' ||
      !isSameEntryId(savedId, entry.id, l2) || typeof entry.head !== 'string' || !entry.head.trim() ||
      !Array.isArray(entry.definitions) || !entry.definitions.length ||
      !entry.definitions.every(d => typeof d === 'string' && d.trim()) ||
      !/^[a-z]{2,3}(?:-[a-zA-Z]{2,8})?$/.test(l1)) return undefined;
  const copy = {
    id: savedId,
    kind: entry.kind,
    dictionary: entry.dictionary,
    head: entry.head,
    definitions: entry.definitions,
    pronunciation: entry.pronunciation,
    part_of_speech: entry.part_of_speech,
    match_type: entry.match_type,
    levels: entry.levels,
    phonetic_detail: entry.phonetic_detail,
  } as DictionaryEntry;
  if (JSON.stringify(copy).length > 24_000) return undefined;
  return { l1, entry: copy, ...(recovered ? { recovered: true } : {}) };
}

export function resolveSavedEntrySnapshot(
  savedId: string, l2: string, snapshot: SavedEntrySnapshot | null | undefined,
): SavedEntrySnapshot | undefined {
  return snapshot ? createSavedEntrySnapshot(savedId, l2, snapshot.l1, snapshot.entry, snapshot.recovered === true) : undefined;
}


/** Return the actual persisted ID for a displayed entry, preferring an exact
 * match when older data contains both spellings of the same LLM hash. */
export function findSavedEntryId(
  saved: readonly { id: string }[], entryId: string, l2: string,
): string | undefined {
  return saved.find(word => word.id === entryId)?.id
    ?? saved.find(word => isSameEntryId(word.id, entryId, l2))?.id;
}
