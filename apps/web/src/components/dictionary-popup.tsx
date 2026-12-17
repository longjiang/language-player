'use client';

import { useEffect, useState, useCallback, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { LemmatizedToken, DictionaryEntry, DictionaryLookupResponse, SavedWordContext } from '@langplayer/shared';
import { normalizeInstances } from '@/hooks/use-saved-words';
import { Loader2, X, AlertCircle, AlertTriangle, ExternalLink, Globe, ChevronDown, ChevronUp, Quote, Copy, Check } from 'lucide-react';
import { DictionaryEntryCard } from './dictionary-entry-card';
import { AiExplanation } from './ai-explanation';
import { TokenizedText } from '@/components/tokenized-text';
import { TextActionMenu } from '@/components/text-action-menu';
import { translateText } from '@/lib/translate';
import { useT } from '@/hooks/use-t';
import { useGlyphLang } from '@/hooks/use-glyph-lang';
import { useSavedWordsContext } from '@/providers/saved-words-provider';
import { removeCardFromStorage } from '@/hooks/use-srs';
import { baseCode } from '@/lib/language-data';
import { formatPronunciation, DEFAULT_AI_FOLLOW_UPS, popupLemmas, mergePopupEntryGroups, isLatinPhonetic } from '@langplayer/utils';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log, logwarn } from '@/lib/logger';
import { suppressReaderTap } from '@/lib/reader-tap-guard';
import { getCachedEntries, setCachedEntries, subscribeToCache, getL1CachedEntries, setL1CachedEntry, bulkLookupWords } from '@/lib/dictionary-cache';
import { lookupL1Text } from '@/lib/l1-lookup';
import { WordList } from '@/components/dictionary/word-list';
import { ExternalSearch } from '@/components/dictionary/external-search';
import { DictionaryEntryCardSkeleton } from '@/components/dictionary/dictionary-entry-card-skeleton';
import { buildEntryRoute } from '@/lib/entry-route';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface DictionaryPopupProps {
  token: LemmatizedToken;
  l1Code: string;
  l2Code: string;
  /** Viewport rect of the token that opened the popup — the dialog's enter
   *  animation originates from this span. */
  position?: { x: number; y: number; width?: number; height?: number };
  /** Context for word saving (subtitle line, video title, etc.) */
  context?: SavedWordContext;
  /** Optional link from the block this token belongs to — offered as the first
   *  action in the popup so users can open the source page in the web reader. */
  linkUrl?: string;
  /** Custom handler for the link action (e.g. navigate inside an EPUB).
   *  Defaults to opening the URL in the web reader. */
  onOpenLink?: (href: string) => void;
  /** When true (text-selection popup), also call /extract-phrases on the token
   *  text and render canonical dictionary cards for each extracted phrase,
   *  alongside whatever the standard lookup returns. */
  extractPhrases?: boolean;
  onClose: () => void;
}

/** Fixed distance of the popup's top edge from the viewport top. The popup is
 *  anchored here and grows downward only — its top never moves, so loading
 *  content (skeleton cards) never shifts the whole dialog. */
const POPUP_TOP = 96;

/**
 * Collapsible "context sentence" card: the L2 sentence the tapped word came
 * from, rendered as tokenized text wrapped in the text action menu (copy /
 * speak / AI explain / translate), plus its L1 translation (fetched once on
 * first expand). Hidden behind a toggle button so the popup stays compact.
 */
/**
 * Context-sentence section: the "Context Sentence" toggle and the trailing
 * button (the External Search toggle) share one row; the expanded sentence
 * block breaks out as its own full-width row beneath (never squeezed beside
 * the trailing button). The trailing button is injected so this component
 * owns only the expand state.
 */
function ContextSentenceSection({
  context,
  l2Code,
  l1Code,
  trailingButton,
}: {
  context: string;
  l2Code: string;
  l1Code: string;
  trailingButton: ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [translation, setTranslation] = useState<string | null>(null);
  const [translating, setTranslating] = useState(false);
  const fetchedRef = useRef(false);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !fetchedRef.current) {
      fetchedRef.current = true;
      setTranslating(true);
      translateText(context, l1Code, l2Code)
        .then((tr) => setTranslation(tr && tr !== context ? tr : null))
        .finally(() => setTranslating(false));
    }
  };

  return (
    <>
      <div className="mb-2 flex gap-2">
        <button
          type="button"
          onClick={toggle}
          className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'relative min-w-0 flex-1 pr-9')}
          aria-expanded={open}
        >
          <span className="flex items-center gap-2">
            <Quote className="h-4 w-4 shrink-0" />
            <span className="text-sm font-medium">{t('label.context_sentence')}</span>
          </span>
          {open
            ? <ChevronUp className="absolute right-3 h-3.5 w-3.5" />
            : <ChevronDown className="absolute right-3 h-3.5 w-3.5" />}
        </button>
        {trailingButton}
      </div>
      {open && (
        <div className="mb-2 w-full rounded-lg border border-border bg-muted/30 px-3 py-2">
          <TextActionMenu text={context} l2Code={l2Code} l1Code={l1Code}>
            {/* Tokens open their own stacked dictionary popup — the same
                behavior as tokens inside a "Let DeepSeek explain" response
                (MarkdownExplanation renders TokenizedText without
                disablePopup). Do NOT restore disablePopup here. */}
            <TokenizedText text={context} l2Code={l2Code} textScale={1} />
          </TextActionMenu>
          {translating ? (
            <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" /> {t('msg.loading')}
            </p>
          ) : translation ? (
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{translation}</p>
          ) : null}
        </div>
      )}
    </>
  );
}

/** Fetches dictionary entries for a token and displays them in a popover. */
export function DictionaryPopup({
  token,
  l1Code,
  l2Code,
  position,
  context,
  linkUrl,
  onOpenLink,
  extractPhrases = false,
  onClose,
}: DictionaryPopupProps) {
  const router = useRouter();
  const t = useT();
  // SPEC-080 Rule 10: glyph-safe tag for the phonetic readings rendered here.
  const glyphLang = useGlyphLang(l2Code);
  const [recovered, setRecovered] = useState<string[] | null>(null);
  const displayedLemmas = recovered ?? token.lemmas.map(l => l.lemma);
  const [entries, setEntries] = useState<DictionaryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const { savedWords, removeSavedWord } = useSavedWordsContext();
  const [dialogOpen, setDialogOpen] = useState(true);
  // Whether the "External Search" panel is expanded below the toggle button.
  const [externalOpen, setExternalOpen] = useState(false);
  // Brief "copied" feedback for the surface-form copy button.
  const [copied, setCopied] = useState(false);

  const copySurface = async () => {
    try {
      await navigator.clipboard.writeText(token.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // Clipboard may be unavailable (e.g. insecure context); no-op.
    }
  };

  // Re-resolve saved words from the dictionary cache whenever it populates
  // (e.g. the review page pre-fetches the saved entry for the current card).
  const [cacheVersion, setCacheVersion] = useState(0);
  useEffect(() => subscribeToCache(() => setCacheVersion((v) => v + 1)), []);

  // Diagnostic: log the inputs whenever a dictionary popup opens, so lookup /
  // saved-word ID mismatches can be traced from the console.
  useEffect(() => {
    log('Dictionary popup opened', { text: token.text, token, context, l2Code });
    // Mount-only: the popup's inputs are fixed for its lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fixed-top anchoring + spawn-point animation: the dialog is horizontally
  // centered but pinned POPUP_TOP px from the viewport top, so it grows
  // downward only (its top edge never shifts as entries load). The enter
  // transform starts at the clicked token's center (spawn) and settles at the
  // anchored position; the exit is a plain fade/scale (the shared
  // DialogContent's -50%/-50% exit translate is neutralized inline).
  const anchoredStyle = useMemo<CSSProperties>(() => {
    // CSS custom properties (--tw-enter/exit-*) drive the shared dialog's
    // enter/exit keyframes; they aren't members of CSSProperties, so the
    // object is built loosely and cast (same pattern as the old spawn style).
    const base: Record<string, string | number> = {
      top: POPUP_TOP,
      transform: 'translateX(-50%)',
      '--tw-exit-translate-x': '-50%',
      '--tw-exit-translate-y': '0px',
    };
    if (position && typeof window !== 'undefined') {
      const cx = position.x + (position.width ?? 0) / 2;
      const cy = position.y + (position.height ?? 0) / 2;
      base['--tw-enter-translate-x'] = `${cx - window.innerWidth / 2}px`;
      base['--tw-enter-translate-y'] = `${cy - POPUP_TOP}px`;
      base['--tw-enter-scale'] = '0.9';
      base.animationDuration = '200ms';
    } else {
      base['--tw-enter-translate-y'] = '0px';
    }
    return base as CSSProperties;
  }, [position]);

  const lookupWord = useCallback(async (text: string, signal: AbortSignal, surface?: string) => {
    try {
      const res = await fetch(`${PYTHON_API_URL}/dictionary/lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, surface, l2: baseCode(l2Code), l1: l1Code }),
        signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return data as DictionaryLookupResponse;
    } catch {
      return undefined;
    }
  }, [l1Code, l2Code]);

  // ── Phrase extraction (selection popup) ──
  // Ask the LLM for the canonical forms of the main words/phrases in the
  // selected snippet, then look each phrase up through the standard dictionary
  // lookup and render entry cards for whatever comes back.
  const [phraseCards, setPhraseCards] = useState<DictionaryEntry[]>([]);
  const [phraseLoading, setPhraseLoading] = useState(false);
  const [phrasePronunciation, setPhrasePronunciation] = useState<string | null>(null);

  useEffect(() => {
    if (!extractPhrases || !token.text.trim()) return;
    let cancelled = false;
    const controller = new AbortController();
    setPhraseLoading(true);

    const run = async () => {
      try {
        const res = await fetch(`${PYTHON_API_URL}/extract-phrases`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: token.text, lang: baseCode(l2Code) }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;

        const phrases = Array.isArray(data?.phrases)
          ? (data.phrases as unknown[]).filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
          : [];
        if (typeof data?.pronunciation === 'string' && data.pronunciation.trim()) {
          setPhrasePronunciation(data.pronunciation);
        }
        if (phrases.length === 0) return;

        const results: DictionaryEntry[] = [];
        for (const phrase of phrases) {
          if (cancelled) break;
          const cached = getCachedEntries(l2Code, phrase);
          if (cached && cached.length > 0) {
            results.push(...cached);
            continue;
          }
          const found = (await lookupWord(phrase, controller.signal))?.results ?? [];
          if (cancelled) break;
          if (found.length > 0) {
            setCachedEntries(l2Code, phrase, found);
            results.push(...found);
          }
        }

        if (!cancelled) {
          const seen = new Set<string>();
          setPhraseCards(
            results.filter((e) => {
              if (seen.has(e.id)) return false;
              seen.add(e.id);
              return true;
            }),
          );
        }
      } catch (err: any) {
        if (!cancelled && err?.name !== 'AbortError') {
          logwarn('Phrase extraction failed', { text: token.text.slice(0, 80), error: err?.message ?? String(err) });
        }
      } finally {
        if (!cancelled) setPhraseLoading(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [extractPhrases, token.text, l2Code, lookupWord]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setError(null);

    setRecovered(null);
    const search = async () => {
      // Look up EVERY lemma analysis, then the clicked surface form (SPEC-132,
      // extending SPEC-125's surface lookup). A token's lemmas are different
      // words, not a tag list: French "fréquente" reports "fréquent"
      // (adjective) and "fréquenter" (verb). The popup used to stop at the
      // first text that produced entries, so only the first analysis ever
      // appeared — the second lemma's sense was never looked up.
      const lemmaTexts = token.lemmas
        .map((l) => l.lemma)
        .filter((t, i, a) => t && a.indexOf(t) === i);
      // Lemma order is the tokenizer's ranking (lemma[0] is the primary
      // analysis), so it is also the card order. The surface form comes last.
      const texts = [...lemmaTexts, token.text].filter((t, i, a) => a.indexOf(t) === i);

      const base = baseCode(l2Code);
      // The batch cache is keyed by the base L2 code (TokenizedText enqueues
      // baseCode(l2Code)); the mounted code is checked too so a regional code
      // such as "zh-Hans" still reads what the batch wrote.
      const readCache = (text: string) =>
        getCachedEntries(l2Code, text) ?? getCachedEntries(base, text);

      // One group per lookup text, filled from the cache or the exact batch.
      const groups = new Map<string, DictionaryEntry[]>();
      // Texts resolved by the rich single-word lookup, which already sent l1 —
      // their definitions must not be translated a second time.
      const fromRich = new Set<string>();

      // ── Cache first: every text, no short-circuit ──
      for (const text of texts) {
        const cached = readCache(text);
        if (!cached || cached.length === 0) continue;
        for (const e of cached) {
          if (!e.match_type) e.match_type = text === token.text ? 'exact' : 'lemma';
        }
        groups.set(text, [...cached]);
      }

      // ── Remaining texts: one exact batch, never the fuzzy/LLM chain ──
      // bulkLookupWords posts to /dictionary/lookup-batch, which is SQL-exact,
      // so an ordinary inflected form (whose surface is no head of its own)
      // adds nothing instead of generating a card. TokenizedText has normally
      // already queued every lemma and the surface, so this is usually a cache
      // read; a confirmed miss is negative-cached and re-queues as a no-op.
      const missing = texts.filter((t) => !groups.has(t));
      if (missing.length > 0) {
        setLoading(true);
        const uncached = missing.filter((t) => readCache(t) === undefined);
        if (uncached.length > 0) {
          await bulkLookupWords(uncached.map((text) => ({ text, l2Code: base })), PYTHON_API_URL);
        }
        if (cancelled) return;
        for (const text of missing) {
          const entries = readCache(text) ?? [];
          if (entries.length === 0) continue;
          for (const e of entries) {
            if (!e.match_type) e.match_type = text === token.text ? 'exact' : 'lemma';
          }
          groups.set(text, [...entries]);
        }
      }

      // ── Rich fallback for the primary analysis only ──
      // The popup has always run the exact → lemma → fuzzy → LLM chain on the
      // first lemma, so a word missing from the dictionary still gets a
      // generated card. Secondary analyses stay exact-only: running the chain
      // for each of them would add LLM cards (and calls) for readings the
      // learner did not ask about.
      const primaryText = lemmaTexts[0] ?? token.text;
      if (!groups.has(primaryText)) {
        setLoading(true);
        const response = await lookupWord(primaryText, controller.signal, token.text);
        const results = response?.results ?? [];
        if (cancelled) return;
        if (results.length > 0) {
          for (const e of results) {
            if (!e.match_type) e.match_type = primaryText === token.text ? 'exact' : 'lemma';
          }
          if (response?.recovery) setRecovered(popupLemmas(lemmaTexts, response.recovery));
          else setCachedEntries(l2Code, primaryText, results);
          // lookupWord always sends l1 — when non-English, the results are
          // already L1-translated; index them by id so the review back side
          // reuses the exact same translation.
          if (l1Code !== 'en') {
            for (const e of results) setL1CachedEntry(base, l1Code, e);
          }
          groups.set(primaryText, results);
          fromRich.add(primaryText);
        }
      }

      const surfaceEntries = groups.get(token.text) ?? [];

      if (!cancelled) {
        const merged = mergePopupEntryGroups(texts.map((t) => groups.get(t) ?? []));
        setEntries(merged);
        setLoading(false);
        log(`🎙 POPUP-LOOKUP word=${JSON.stringify(token.text)} lemma=${JSON.stringify(token.lemmas[0]?.lemma ?? null)} lemmas=${JSON.stringify(lemmaTexts)} pron=${JSON.stringify(token.pronunciation ?? null)} primary=${JSON.stringify(primaryText)} groups=${JSON.stringify(texts.map((t) => ({ text: t, heads: (groups.get(t) ?? []).map((e) => e.head), ids: (groups.get(t) ?? []).map((e) => e.id) })))} entries=${JSON.stringify(merged.map((e) => ({ id: e.id, head: e.head })))} surface=${JSON.stringify(surfaceEntries.map((e) => ({ id: e.id, head: e.head })))}`);

        // ── Non-English L1: fetch translated definitions in background ──
        // Batch lookups return English-only definitions for speed, and the
        // appended surface entries always come from the batch cache. When the
        // user's L1 is not English, fetch translated definitions and replace
        // the displayed entries once they arrive. Translation must never block
        // the cards.
        //
        // Every group that produced cards and did not already come back
        // translated from the rich lookup (i.e. cache/batch text) is a source
        // to translate — each lemma analysis as well as the surface form.
        const translatedSources = texts.filter(
          (text) => (groups.get(text)?.length ?? 0) > 0 && !fromRich.has(text),
        );
        if (l1Code !== 'en' && translatedSources.length > 0) {
          // Reuse L1-translated entries already fetched (e.g. by the review
          // back side) — keyed by entry id, so the same entry's definitions
          // are translated only once instead of on every lookup.
          const l2 = baseCode(l2Code);
          const byId = new Map<string, DictionaryEntry>();
          for (const e of getL1CachedEntries(l2, l1Code, merged.map((x) => x.id).filter(Boolean))) {
            if (e.id) byId.set(e.id, e);
          }
          if (merged.some((e) => e.id && !byId.has(e.id))) {
            // lookupL1Text dedupes concurrent fetches (the review back side
            // shares this path) and caches every result by entry id.
            for (const text of translatedSources) {
              if (cancelled) break;
              const results = await lookupL1Text(text, l2Code, l1Code);
              for (const e of results) if (e?.id) byId.set(e.id, e);
            }
          }
          // Swap in L1-translated versions of the displayed entries; keep any
          // entry the lookup didn't translate.
          if (!cancelled && byId.size > 0) {
            setEntries(merged.map((e) => byId.get(e.id) ?? e));
          }
        }
      }
    };

    search().catch((err) => {
      if (!cancelled && err.name !== 'AbortError') {
        setError(err?.message ?? 'Lookup failed');
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [token, lookupWord, l2Code, l1Code]);

  // IDs loaded for this token: the standard lookup results plus any phrase
  // cards. A word saved from the /extract-phrases "Phrases" section carries the
  // ID of its canonical phrase entry, which only appears in phraseCards — not
  // in the standard lookup results for the selected surface form. Without it,
  // freshly saved phrase words would be flagged as unrecognized legacy data.
  const entryIds = useMemo(
    () => new Set([...entries, ...phraseCards].map((e) => e.id)),
    [entries, phraseCards],
  );

  // Saved words whose forms include the token text but whose ID isn't among
  // the loaded entries — the pool that could be flagged as unrecognized.
  const formMatchingSavedWords = useMemo(() => {
    const langWords = savedWords[l2Code] ?? [];
    return langWords.filter((sw) => {
      const formMatch = sw.forms.some(
        (f) => f.toLowerCase() === token.text.toLowerCase()
      );
      return formMatch && !entryIds.has(sw.id);
    });
  }, [savedWords, l2Code, entryIds, token.text]);

  // A form-matching saved word is often missed by the standard lookup when the
  // clicked surface is an ambiguous reading (e.g. kana しのぎ vs the saved kanji
  // entry 鎬). Resolve the saved word's own entry from the dictionary cache —
  // callers like the review page pre-fetch the saved entry — so it's shown in
  // the popup and NOT flagged as unrecognized legacy data.
  const resolvedSavedEntries = useMemo(() => {
    if (formMatchingSavedWords.length === 0) return [];
    const base = baseCode(l2Code);
    const out: DictionaryEntry[] = [];
    const resolved = new Set<string>();
    for (const sw of formMatchingSavedWords) {
      if (resolved.has(sw.id)) continue;
      const forms = new Set([token.text, ...token.lemmas.map((l) => l.lemma), ...sw.forms]);
      for (const form of forms) {
        if (!form.trim()) continue;
        const cached = getCachedEntries(base, form);
        const entry = cached?.find((e) => e.id === sw.id);
        if (entry) {
          resolved.add(sw.id);
          out.push(entry);
          break;
        }
      }
    }
    return out;
  }, [formMatchingSavedWords, token.text, token.lemmas, l2Code, cacheVersion]);

  // Find saved words for this token whose IDs don't match any loaded entry —
  // only words that couldn't be resolved via the cache are truly unrecognized.
  const unmatchedSavedWords = useMemo(() => {
    if (loading || error) return [];
    const resolvedIds = new Set(resolvedSavedEntries.map((e) => e.id));
    return formMatchingSavedWords.filter((sw) => !resolvedIds.has(sw.id));
  }, [loading, error, formMatchingSavedWords, resolvedSavedEntries]);

  // Diagnostic: when a saved word is flagged as unrecognized, log the ID sets
  // involved so an ID-scheme mismatch can be traced (saved id vs. the ids the
  // standard lookup and phrase extraction loaded for this token).
  useEffect(() => {
    if (unmatchedSavedWords.length === 0) return;
    logwarn('Unmatched saved word vs loaded entries', {
      tokenText: token.text,
      saved: unmatchedSavedWords.map((sw) => ({
        id: sw.id,
        forms: sw.forms,
        formMatch: sw.forms.some((f) => f.toLowerCase() === token.text.toLowerCase()),
      })),
      standardEntryIds: entries.map((e) => e.id),
      phraseCardIds: phraseCards.map((e) => e.id),
    });
  }, [unmatchedSavedWords, token.text, entries, phraseCards]);

  // Traditional-script form of the surface term, when the resolved entry
  // carries one (used by CJK-friendly sources like Moedict in the External
  // Search panel). Falls back to the surface form inside the builder.
  const traditionalForm = useMemo(() => {
    for (const e of [...entries, ...phraseCards]) {
      const tr = e.han_script?.traditional ?? e.alternate;
      if (tr && tr.trim()) return tr;
    }
    return undefined;
  }, [entries, phraseCards]);

  // Phrase cards that aren't duplicates of the standard lookup results.
  const mainEntryIds = useMemo(() => new Set(entries.map((e) => e.id)), [entries]);
  const visiblePhraseCards = useMemo(
    () => phraseCards.filter((e) => !mainEntryIds.has(e.id)),
    [phraseCards, mainEntryIds],
  );

  const handleEntryClick = (entry: DictionaryEntry) => {
    router.push(buildEntryRoute(l1Code, l2Code, entry.dictionary?.id ?? 'llm', entry.id));
  };

  return (
    <Dialog open={dialogOpen} onOpenChange={(o) => { if (!o) { suppressReaderTap(); setDialogOpen(false); setTimeout(onClose, 200); } }}>
      <DialogContent
        showCloseButton={false}
        className="w-[28rem] max-w-[90vw] sm:max-w-[28rem] p-4 gap-1"
        style={anchoredStyle}
      >
        <DialogTitle className="sr-only">{t('title.dictionary')}</DialogTitle>
        {/* Header */}
        <div className="mb-1 flex items-center justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5">
              <span className="text-xl font-bold">{token.text}</span>
              <button
                type="button"
                onClick={copySurface}
                className="rounded p-0.5 text-muted-foreground/60 transition-colors hover:text-foreground"
                aria-label={t('action.copy')}
                title={t('action.copy')}
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </span>
            {/* SPEC-080 Rule 10: tag the phonetic reading as L2 content, or it
                inherits the L1 UI family and its combining marks misplace. */}
            {token.pronunciation && (
              <span className={`ml-2 text-sm text-muted-foreground ${isLatinPhonetic(token.pronunciation) ? 'font-ipa' : 'font-ipa-tail'}`} lang={glyphLang} dir="ltr">
                [{token.pronunciation}]
              </span>
            )}
            {!token.pronunciation && phrasePronunciation && (
              <span className={`ml-2 text-sm text-muted-foreground ${isLatinPhonetic(phrasePronunciation) ? 'font-ipa' : 'font-ipa-tail'}`} lang={glyphLang} dir="ltr">
                [{phrasePronunciation}]
              </span>
            )}
            {displayedLemmas.some(l => l !== token.text) && (
              <div className="text-xs text-muted-foreground">
                {t('label.lemma')}: {displayedLemmas.join(', ')}
              </div>
            )}
          </div>
          <button
            onClick={() => { suppressReaderTap(); onClose(); }}
            className="rounded-full p-1 hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="max-h-[50vh] overflow-y-auto space-y-3">
          {linkUrl && (
            <button
              type="button"
              onClick={() => {
                if (onOpenLink) onOpenLink(linkUrl);
                else router.push(`/${l1Code}/${l2Code}/web-reader?url=${encodeURIComponent(linkUrl)}`);
              }}
              className={cn(
                buttonVariants({ variant: 'outline', size: 'sm' }),
                'w-full justify-center px-3',
              )}
            >
              <ExternalLink className="h-4 w-4" />
              {t('action.open_in_reader')}
            </button>
          )}

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertCircle className="h-4 w-4" />
              {error}
            </div>
          )}

          {!loading && !error && !phraseLoading && entries.length === 0 && visiblePhraseCards.length === 0 && (
            <div className="py-8 text-center text-sm text-muted-foreground">
              <p>{t('msg.no_dictionary_entry', { word: token.text })}</p>
              {displayedLemmas.length > 0 && (
                <p className="mt-1 text-xs">
                  {t('msg.tried_lemmas')}: {displayedLemmas.join(', ')}
                </p>
              )}
            </div>
          )}

          {/* AI Explanation — the popup's primary action, matching Classic */}
          <AiExplanation
            word={token.text}
            contextText={context?.text}
            entryFound={entries.length > 0}
            // Keep the historical one-tap preset follow-up buttons alongside
            // the new free-form input.
            followUpPresets={DEFAULT_AI_FOLLOW_UPS}
          />

          {/* Context sentence + External Search: the two buttons share one
              row; the expanded context block and the external-search panel
              each break out as their own full-width row beneath the row. */}
          {context?.text ? (
            <>
              <ContextSentenceSection
                context={context.text}
                l2Code={l2Code}
                l1Code={l1Code}
                trailingButton={
                  <button
                    type="button"
                    onClick={() => setExternalOpen((o) => !o)}
                    className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'relative flex-1 min-w-0 pr-9')}
                    aria-expanded={externalOpen}
                  >
                    <span className="flex items-center gap-2">
                      <Globe className="h-4 w-4 shrink-0" />
                      <span className="text-sm font-medium">{t('action.external_search')}</span>
                    </span>
                    {externalOpen
                      ? <ChevronUp className="absolute right-3 h-3.5 w-3.5" />
                      : <ChevronDown className="absolute right-3 h-3.5 w-3.5" />}
                  </button>
                }
              />
              {externalOpen && (
                <div className="mb-2 w-full rounded-lg border border-border bg-muted/30 px-3 py-2">
                  <ExternalSearch term={token.text} l1Code={l1Code} l2Code={l2Code} traditional={traditionalForm} />
                </div>
              )}
            </>
          ) : (
            <>
              <div className="mb-3 flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setExternalOpen((o) => !o)}
                  className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'relative flex-1 min-w-0 pr-9')}
                  aria-expanded={externalOpen}
                >
                  <span className="flex items-center gap-2">
                    <Globe className="h-4 w-4 shrink-0" />
                    <span className="text-sm font-medium">{t('action.external_search')}</span>
                  </span>
                  {externalOpen
                    ? <ChevronUp className="absolute right-3 h-3.5 w-3.5" />
                    : <ChevronDown className="absolute right-3 h-3.5 w-3.5" />}
                </button>
              </div>
              {externalOpen && (
                <div className="mb-2 w-full rounded-lg border border-border bg-muted/30 px-3 py-2">
                  <ExternalSearch term={token.text} l1Code={l1Code} l2Code={l2Code} traditional={traditionalForm} />
                </div>
              )}
            </>
          )}

          {/* Entry cards are loading — show a stable card skeleton instead of
              a spinner so the popup's shape (and fixed top) doesn't shift. */}
          {loading && (
            <div className="space-y-3">
              <DictionaryEntryCardSkeleton />
              <DictionaryEntryCardSkeleton />
            </div>
          )}

          {/* Canonical phrase cards from /extract-phrases (selection popup) */}
          {extractPhrases && phraseLoading && <DictionaryEntryCardSkeleton />}
          {extractPhrases && !phraseLoading && visiblePhraseCards.length > 0 && (
            <div className="pt-1">
              <div className="mb-1 flex items-center justify-between">
                <span className="text-xs font-semibold text-muted-foreground">{t('label.phrases')}</span>
              </div>
              <WordList>
                {visiblePhraseCards.map((entry) => (
                  <DictionaryEntryCard
                    key={entry.id}
                    entry={entry}
                    onClick={handleEntryClick}
                    headOnlyLink
                    saveContext={context}
                    saveButtonSize="xs"
                    pronunciation={formatPronunciation(entry, l2Code)}
                    l2Code={l2Code}
                  />
                ))}
              </WordList>
            </div>
          )}

          {/* Unrecognized saved words (Tier 2 — legacy data) */}
          {!loading && unmatchedSavedWords.length > 0 && unmatchedSavedWords.map((sw) => (
            <div
              key={sw.id}
              className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-600 dark:text-amber-400" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-amber-800 dark:text-amber-200">
                    {t('msg.unrecognized_saved_word')}
                  </p>
                  <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-300">
                    <strong>{sw.forms.join(', ')}</strong>
                    {(() => {
                      const insts = normalizeInstances(sw);
                      const ctx = insts[insts.length - 1]?.context;
                      return ctx?.text ? (
                        <> — {t('msg.saved_from_context')} &ldquo;{ctx.text.slice(0, 80)}{ctx.text.length > 80 ? '…' : ''}&rdquo;</>
                      ) : null;
                    })()}
                  </p>
                  <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                    {t('msg.unrecognized_saved_word_desc', { id: sw.id })}
                  </p>
                  <div className="mt-2">
                    <button
                      onClick={() => {
                        removeSavedWord(l2Code, sw.id);
                        removeCardFromStorage(l2Code, sw.id);
                      }}
                      className="inline-flex items-center gap-1 rounded bg-amber-200 px-2 py-1 text-xs font-medium text-amber-800 hover:bg-amber-300 dark:bg-amber-800 dark:text-amber-200 dark:hover:bg-amber-700 transition-colors"
                    >
                      {t('action.remove_and_resave')}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}

          <WordList className="space-y-3">
            {/* Saved words resolved from cache for an ambiguous surface reading
                (e.g. kana しのぎ → saved kanji 鎬) come first. */}
            {resolvedSavedEntries.map((entry) => (
              <DictionaryEntryCard
                key={entry.id}
                entry={entry}
                onClick={handleEntryClick}
                headOnlyLink
                saveContext={context}
                saveButtonSize="xs"
                pronunciation={formatPronunciation(entry, l2Code)}
                l2Code={l2Code}
              />
            ))}
            {entries.map((entry) => (
              <DictionaryEntryCard
                key={entry.id}
                entry={entry}
                onClick={handleEntryClick}
                headOnlyLink
                saveContext={context}
                saveButtonSize="xs"
                pronunciation={formatPronunciation(entry, l2Code)}
                l2Code={l2Code}
              />
            ))}
          </WordList>
        </div>
      </DialogContent>
    </Dialog>
  );
}
