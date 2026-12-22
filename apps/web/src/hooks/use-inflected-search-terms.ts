'use client';

import { useState, useEffect, useMemo } from 'react';
import { isInflectable } from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log } from '@/lib/logger';
import { baseCode } from '@/lib/language-data';
import {
  reduceSearchTerms,
  writtenFormVariants,
  subsSearchHanForms,
  type SubsSearchHanForms,
  entryKanaForm,
  inflectionEndpoint,
  inflectionQuery,
  impliesNoInflection,
  type WrittenFormEntry,
} from '@langplayer/utils';

export interface UseInflectedSearchTermsResult {
  /** All non-redundant search terms (head + variants + inflected forms) */
  allTerms: string[];
  /** The dictionary head form alone (for exact-mode search) */
  headTerm: string;
  /** Whether the inflection API is still loading */
  loading: boolean;
  /** How many distinct forms are being searched (for UI indicator). 0 before load. */
  formCount: number;
  /** Kana reading of the head form (Japanese only), or null. */
  kanaTerm: string | null;
  /** Actual conjugated/inflected forms from the inflection endpoint. */
  inflectedTerms: string[];
  /** Raw written forms, including terms omitted by query optimization. */
  writtenTerms: string[];
  discoveredTerms: string[];
  hanForms: SubsSearchHanForms;
}

// The inflection endpoint map lives in @langplayer/utils so web and mobile
// request exactly the same conjugations (SPEC-109).

/** Give up on /inflect-* after this long so `loading` always resolves. */
const INFLECTION_TIMEOUT_MS = 10_000;

// ── Corpus-discovered forms store (category "other") ──────────────────
// TokenizedText reports the surface form of every token that resolves to a
// dictionary entry (after the batch lookup). Keyed by `${l2Code}:${entryId}`,
// deduped per key; this hook subscribes and folds the forms for its own entry
// into the term list, so forms the inflector missed still get highlighted
// (and searched).

const extraFormsByEntry = new Map<string, Set<string>>();
const extraFormListeners = new Set<() => void>();

function extraKey(l2Code: string, entryId: string): string {
  return `${l2Code}:${entryId}`;
}

/** All corpus-discovered surface forms for an entry (insertion order). */
export function getExtraForms(l2Code: string, entryId: string): string[] {
  return Array.from(extraFormsByEntry.get(extraKey(l2Code, entryId)) ?? []);
}

/**
 * Record a corpus-discovered surface form for an entry. Returns true when
 * newly added; false when it already existed (no-op).
 */
export function addExtraForm(l2Code: string, entryId: string, form: string): boolean {
  const trimmed = form?.trim();
  if (!trimmed) return false;
  const k = extraKey(l2Code, entryId);
  let set = extraFormsByEntry.get(k);
  if (!set) {
    set = new Set();
    extraFormsByEntry.set(k, set);
  }
  if (set.has(trimmed)) return false;
  set.add(trimmed);
  for (const fn of extraFormListeners) fn();
  return true;
}

/** Subscribe to store changes; returns an unsubscribe function. */
export function subscribeExtraForms(fn: () => void): () => void {
  extraFormListeners.add(fn);
  return () => {
    extraFormListeners.delete(fn);
  };
}

/**
 * Given a dictionary entry, collect all searchable forms:
 * script variants + inflected/conjugated forms.
 *
 * The response from /inflect-* is an array of { table, field, form } objects.
 * We extract the `form` field from each and deduplicate with script variants.
 */
export function useInflectedSearchTerms(
  entry: WrittenFormEntry | null,
  l2Code: string,
): UseInflectedSearchTermsResult {
  const [allTerms, setAllTerms] = useState<string[]>([]);
  const [inflectedForms, setInflectedForms] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const base = baseCode(l2Code);

  const headTerm = entry?.head ?? '';
  const entryId = entry?.id ?? '';

  // Corpus-discovered forms (category "other") — see the store above. Live
  // subscription so newly reported forms re-render and join the term list.
  const [extraForms, setExtraForms] = useState<string[]>(() => getExtraForms(base, entryId));
  useEffect(() => {
    setExtraForms(getExtraForms(base, entryId));
    return subscribeExtraForms(() => setExtraForms(getExtraForms(base, entryId)));
  }, [base, entryId]);

  useEffect(() => {
    if (!entry) return;

    const e = entry; // capture non-null for the closure below
    let cancelled = false;

    async function expand() {
      setLoading(true);

      // 1. Written forms only (head, alternate script, ja kana, zh scripts).
      //    Never pronunciation/phonetic guides — IPA doesn't appear in subs.
      const variants = writtenFormVariants(e, base);

      // 2. Inflected forms from Python backend
      //    Bounded: `loading` gates the subs search (SPEC-109), so a request
      //    that never answers would leave the Examples tab on its skeleton
      //    forever. On timeout we fall back to the written variants.
      let inflected: string[] = [];
      const endpoint = inflectionEndpoint(base);
      // Pattern's grid is verb-only; a noun entry would search fabricated
      // forms (Haus → hausen). Known non-verbs skip the request entirely.
      if (isInflectable(base) && endpoint && !impliesNoInflection(base, e.part_of_speech)) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), INFLECTION_TIMEOUT_MS);
        try {
          const res = await fetch(
            `${PYTHON_API_URL}${endpoint}?${inflectionQuery(e.head, base, e.part_of_speech)}`,
            { signal: controller.signal },
          );
          if (res.ok) {
            const data = await res.json();
            // Response shape: [{ table, field, form }, ...] or just string[].
            // Drop error rows (e.g. table === 'error' → "Unsupported language")
            // so backend failure modes never leak into the search terms.
            inflected = (Array.isArray(data) ? data : [])
              .filter((f: any) => {
                if (!f) return false;
                const form = typeof f === 'string' ? f : (f.form as string);
                if (typeof f !== 'string' && f.table === 'error') return false;
                return form !== 'Unsupported language';
              })
              .map((f: any) => (typeof f === 'string' ? f : (f.form as string)))
              .filter((f: string) => f && f.length > 1 && f !== e.head);
          }
        } catch {
          // Inflection unavailable — use variants only
        } finally {
          clearTimeout(timer);
        }
      }

      if (cancelled) return;

      // 3. Always search the exact head; drop forms the head already captures
      //    ("running" → "run") and keep the rest ("made" from "make",
      //    食べた from 食べる). Never search a partial like "ma" or 食.
      const all = reduceSearchTerms(e.head, { variants, inflected });

      setAllTerms(all);
      setInflectedForms(inflected);
      setLoading(false);
      // The resolved term set is what the subs search waits for (SPEC-109);
      // log it so a second/duplicate search can be traced to its cause.
      log('[subsSearch] forms resolved', {
        head: e.head,
        base,
        variants: variants.length,
        inflected: inflected.length,
        terms: all.length,
      });
    }

    expand();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry?.head, entry?.alternate, entry?.han_script, entry?.phonetic_detail?.kana, base]);

  // Merge corpus-discovered "other" forms (deduped) into the final list.
  const mergedTerms = useMemo(() => {
    const seen = new Set(allTerms);
    const out = [...allTerms];
    for (const f of extraForms) {
      if (!f || f.length <= 1 || seen.has(f) || f === headTerm) continue;
      seen.add(f);
      out.push(f);
    }
    return out;
  }, [allTerms, extraForms, headTerm]);

  // SPEC-109 form groups: the kana reading (Japanese only) and the
  // conjugated forms (endpoint output + corpus-discovered surface forms).
  const kanaTerm = useMemo(
    () => (entry ? entryKanaForm(entry, base) : null),
    [entry, base],
  );

  const writtenTerms = useMemo(() => entry ? writtenFormVariants(entry, base) : [], [entry, base]);
  const inflectedTerms = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const f of inflectedForms) {
      if (!f || f.length <= 1 || f === headTerm || f === kanaTerm || seen.has(f)) continue;
      seen.add(f);
      out.push(f);
    }
    return out;
  }, [inflectedForms, headTerm, kanaTerm]);

  return {
    allTerms: mergedTerms.length > 0 ? mergedTerms : headTerm ? [headTerm] : [],
    headTerm,
    kanaTerm,
    inflectedTerms,
    writtenTerms,
    discoveredTerms: extraForms,
    hanForms: entry ? subsSearchHanForms(entry, base) : {},
    loading,
    formCount: mergedTerms.length,
  };
}
