import type { HighlightToken } from './highlight-match';

interface SavedForms {
  id?: string;
  forms?: string[];
  context?: { form?: unknown };
  instances?: { form?: string }[];
}

// Only the append operation knows that the previous records are unchanged.
// Associate a snapshot directly with its base. Never retain a chain of old
// arrays, or guess from matching IDs after sync, a re-save or a deletion.
const MAX_ADDITIONS = 128;
const appendedTo = new WeakMap<readonly SavedForms[], readonly SavedForms[]>();

export function appendSavedWord<T extends SavedForms>(previous: readonly T[], word: T): T[] {
  const next = [...previous, word];
  const base = appendedTo.get(previous) ?? previous;
  if (base.length >= MAX_ADDITIONS && next.length - base.length <= MAX_ADDITIONS) {
    appendedTo.set(next, base);
  }
  return next;
}

/** Share one index across paragraphs. Providers replace a language's array
 * on edits, so old snapshots can be collected without explicit eviction. */
export function createSavedFormIndex<T extends SavedForms>(
  timestamp: (word: T) => number,
  head?: (word: T) => string | undefined,
) {
  function scan(words: readonly T[]) {
    const savedFormSet = new Set<string>();
    const savedPhraseCandidates: string[] = [];
    const savedRecordByForm = new Map<string, T>();
    const byId = new Map<string, T>();
    const dates = new Map<string, number>();
    for (const word of words) {
      if (word.id) byId.set(word.id, word);
      const date = timestamp(word) || 0;
      function add(form: unknown) {
        if (typeof form !== 'string' || !form.trim()) return;
        const key = form.toLowerCase();
        if (!savedFormSet.has(key)) {
          savedFormSet.add(key);
          savedPhraseCandidates.push(form);
        }
        // Keep the first record on ties, matching the previous stable sort.
        if (date > (dates.get(key) ?? -Infinity)) {
          dates.set(key, date);
          savedRecordByForm.set(key, word);
        }
      }
      add(head?.(word));
      for (const form of word.forms ?? []) add(form);
      add(word.context?.form);
      for (const instance of word.instances ?? []) add(instance.form);
    }
    // Prefix buckets are shared across all paragraphs using this vocabulary.
    // Single-character forms cannot span two nonempty tokens.
    const buckets = new Map<string, string[]>();
    for (const form of savedPhraseCandidates) {
      const lower = form.trim().toLowerCase();
      if (lower.length < 2) continue;
      const prefix = lower.slice(0, 2);
      const bucket = buckets.get(prefix);
      if (bucket) bucket.push(lower);
      else buckets.set(prefix, [lower]);
    }
    return { savedFormSet, savedPhraseCandidates, savedRecordByForm, byId, buckets };
  }

  type Segment = ReturnType<typeof scan>;
  const bases = new WeakMap<readonly T[], Segment>();
  function baseFor(words: readonly T[]) {
    let base = bases.get(words);
    if (!base) {
      base = scan(words);
      bases.set(words, base);
    }
    return base;
  }

  function build(words: readonly T[]) {
    // The prefix comes from appendSavedWord on this exact typed array.
    const prefix = appendedTo.get(words) as readonly T[] | undefined;
    const base = baseFor(prefix ?? words);
    const additions = prefix ? scan(words.slice(prefix.length)) : undefined;
    if (additions) {
      // Resolve collisions once. Keep the earlier spelling and phrase
      // order, but the most recent record (the earlier one on ties).
      for (const [key, word] of additions.savedRecordByForm) {
        const first = base.savedRecordByForm.get(key);
        if (first && (timestamp(first) || 0) >= (timestamp(word) || 0)) {
          additions.savedRecordByForm.set(key, first);
        }
      }
      for (const [key, phrases] of additions.buckets) {
        const earlier = base.buckets.get(key);
        if (earlier) additions.buckets.set(key, earlier.concat(phrases));
      }
    }

    // PDF marks need iterable, complete maps. Text mode only needs point
    // lookups, so never copy the entire vocabulary for each new word.
    let allForms: Set<string> | undefined;
    let allRecords: Map<string, T> | undefined;
    let allPhrases: string[] | undefined;

    function phrasesIn(text: string) {
      const lower = text.toLowerCase();
      const matches = new Set<string>();
      for (let i = 0; i + 1 < lower.length; i++) {
        const key = lower.slice(i, i + 2);
        const bucket = additions?.buckets.get(key) ?? base.buckets.get(key);
        if (!bucket) continue;
        for (const phrase of bucket) {
          if (lower.startsWith(phrase, i)) matches.add(phrase);
        }
      }
      return [...matches];
    }

    function matchToken(
      token: HighlightToken,
      lookup?: (text: string) => readonly { id?: string }[] | undefined,
    ): T | undefined {
      if (!additions && !base.savedFormSet.size && !base.byId.size) return;
      let fallback: T | undefined;
      let resolved = false;
      for (const { lemma } of [{ lemma: token.text }, ...token.lemmas]) {
        const lower = lemma.toLowerCase();
        fallback ??= additions?.savedRecordByForm.get(lower) ?? base.savedRecordByForm.get(lower);
        if (!lookup) {
          if (fallback) return fallback;
          continue;
        }
        // A surface can be a dictionary entry itself AND have a saved
        // lemma later in the list. Never collapse candidates by POS.
        for (const key of lower === lemma ? [lemma] : [lemma, lower]) {
          for (const entry of lookup(key) ?? []) {
            if (!entry.id) continue;
            const saved = additions?.byId.get(entry.id) ?? base.byId.get(entry.id);
            if (saved) return saved;
            if (/^w\d+$/.test(entry.id)) resolved = true;
          }
        }
      }
      // Old Spanish Pattern output includes unrelated words. Only reject
      // a spelling match when both sides have comparable Wiktionary IDs.
      return resolved && /^w\d+$/.test(fallback?.id ?? '') ? undefined : fallback;
    }
    return {
      get savedFormSet() {
        if (!additions) return base.savedFormSet;
        return allForms ??= new Set([...base.savedFormSet, ...additions.savedFormSet]);
      },
      get savedPhraseCandidates() {
        if (!additions) return base.savedPhraseCandidates;
        return allPhrases ??= base.savedPhraseCandidates.concat(
          additions.savedPhraseCandidates.filter(form => !base.savedFormSet.has(form.toLowerCase())),
        );
      },
      get savedRecordByForm() {
        if (!additions) return base.savedRecordByForm;
        if (!allRecords) {
          allRecords = new Map(base.savedRecordByForm);
          for (const [key, word] of additions.savedRecordByForm) allRecords.set(key, word);
        }
        return allRecords;
      },
      phrasesIn,
      matchToken,
    };
  }

  const empty = build([]);
  const cache = new WeakMap<readonly T[], ReturnType<typeof build>>();
  return (words?: readonly T[]) => {
    if (!words?.length) return empty;
    const existing = cache.get(words);
    if (existing) return existing;
    const index = build(words);
    cache.set(words, index);
    return index;
  };
}
