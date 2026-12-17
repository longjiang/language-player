interface SavedForms {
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
    const dates = new Map<string, number>();
    for (const word of words) {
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
    return { savedFormSet, savedPhraseCandidates, savedRecordByForm };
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
