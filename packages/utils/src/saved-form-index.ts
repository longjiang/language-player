import type { HighlightToken } from './highlight-match';

interface SavedForms {
  id?: string;
  forms?: string[];
  context?: { form?: unknown };
  instances?: { form?: string }[];
}

/** Share one index across paragraphs. Providers replace a language's array
 * on edits, so old snapshots can be collected without explicit eviction. */
export function createSavedFormIndex<T extends SavedForms>(
  timestamp: (word: T) => number,
  head?: (word: T) => string | undefined,
) {
  function build(words: readonly T[]) {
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
    function phrasesIn(text: string) {
      const lower = text.toLowerCase();
      const matches = new Set<string>();
      for (let i = 0; i + 1 < lower.length; i++) {
        const bucket = buckets.get(lower.slice(i, i + 2));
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
      if (!savedFormSet.size && !byId.size) return;
      let fallback: T | undefined;
      let resolved = false;
      for (const { lemma } of [{ lemma: token.text }, ...token.lemmas]) {
        const lower = lemma.toLowerCase();
        fallback ??= savedRecordByForm.get(lower);
        if (!lookup) {
          if (fallback) return fallback;
          continue;
        }
        // A surface can be a dictionary entry itself AND have a saved
        // lemma later in the list. Never collapse candidates by POS.
        for (const key of lower === lemma ? [lemma] : [lemma, lower]) {
          for (const entry of lookup(key) ?? []) {
            if (!entry.id) continue;
            const saved = byId.get(entry.id);
            if (saved) return saved;
            if (/^w\d+$/.test(entry.id)) resolved = true;
          }
        }
      }
      // Old Spanish Pattern output includes unrelated words. Only reject
      // a spelling match when both sides have comparable Wiktionary IDs.
      return resolved && /^w\d+$/.test(fallback?.id ?? '') ? undefined : fallback;
    }
    return { savedFormSet, savedPhraseCandidates, savedRecordByForm, phrasesIn, matchToken };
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
