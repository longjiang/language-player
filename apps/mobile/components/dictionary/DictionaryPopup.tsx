import React, { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View, Text, ActivityIndicator, Animated, useWindowDimensions, Linking } from 'react-native';
import { KeyboardAwareScrollView } from '@/components/ui/keyboard-aware-scroll-view';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, buttonTextClass } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import * as DialogPrimitive from '@rn-primitives/dialog';
import { useDictionary } from '@langplayer/api-client';
import { useLanguage } from '@/contexts/LanguageContext';
import { DictionaryEntryCard } from '@/components/dictionary/DictionaryEntryCard';
import { DictionaryEntryCardSkeleton } from '@/components/dictionary/DictionaryEntryCardSkeleton';
import { SaveButton } from '@/components/dictionary/SaveButton';
import { AiExplanation } from '@/components/dictionary/AiExplanation';
import {
  getCachedEntries,
  setCachedEntries,
  setCachedEntryById,
  getL1CachedEntries,
  setL1CachedEntry,
  bulkLookupWords,
} from '@/lib/dictionary-cache';
import { PYTHON_API_URL } from '@/lib/api-url';
import { lookupOfflineByL2, lookupOfflineManyByL2 } from '@/lib/dictionary-db';
import { fillPopupGroups } from '@/lib/popup-fallback';
import { localizedError } from '@/lib/errors';
import { popupLogger } from '@/lib/logger';
import { suppressReaderTap } from '@/lib/reader-tap-guard';
import { ErrorNotice } from '@/components/ui/error-notice';
import { TOKENIZER_CONFIG, type DictionaryEntry } from '@langplayer/shared';
import { baseCode, DEFAULT_AI_FOLLOW_UPS, popupLemmas, mergePopupEntryGroups } from '@langplayer/utils';
import { useRouter } from 'expo-router';
import { useDictionaryContext } from '@/contexts/DictionaryContext';
import { useEffectiveOffline } from '@/contexts/SyncStatusContext';
import { useT } from '@/hooks/use-t';
import { useGlyphLang } from '@/hooks/use-glyph-lang';
import { useResponsive } from '@/hooks/use-responsive';
import { ExternalLink, Copy, Check, Globe, X, ChevronDown, ChevronUp, Quote } from 'lucide-react-native';
import { ICON_MUTED, ICON_PRIMARY } from '@/lib/theme-colors';
import { TokenizedText } from '@/components/TokenizedText';
import { TextActionMenu } from '@/components/TextActionMenu';
import { ExternalSearch } from '@/components/dictionary/ExternalSearch';

const { log } = popupLogger;

/**
 * Collapsible "context sentence" card for the popup dictionary: the L2
 * sentence the tapped word came from, rendered as tokenized text wrapped in
 * the text action menu (copy / speak / AI explain / translate), plus its L1
 * translation (fetched once on first expand). Hidden behind a toggle button
 * so the popup stays compact by default.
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
  const translationFetchedRef = useRef(false);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !translationFetchedRef.current) {
      translationFetchedRef.current = true;
      setTranslating(true);
      fetch(`${PYTHON_API_URL}/translate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: context, l1: l1Code, l2: l2Code }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          const tr = data?.translated_text ?? data?.translation ?? data?.text ?? null;
          setTranslation(typeof tr === 'string' ? tr : null);
        })
        .catch(() => setTranslation(null))
        .finally(() => setTranslating(false));
    }
  };

  return (
    <>
      <View className="mb-2 flex-row gap-2">
        <Button
          onPress={toggle}
          variant="outline"
          className="relative min-w-0 flex-1 pr-9"
          accessibilityRole="button"
          accessibilityLabel={t('label.context_sentence')}
        >
          <Quote size={16} color={ICON_PRIMARY} />
          <Text className={buttonTextClass('outline')} numberOfLines={1}>{t('label.context_sentence')}</Text>
          <View className="absolute right-3">
            {open
              ? <ChevronUp size={14} color={ICON_MUTED} />
              : <ChevronDown size={14} color={ICON_MUTED} />}
          </View>
        </Button>
        {trailingButton}
      </View>
      {open && (
        <View className="mb-2 w-full rounded-lg border border-border bg-muted/30 px-3 py-2">
          <TextActionMenu text={context} l2Code={l2Code} l1Code={l1Code}>
            {/* Tokens open their own stacked dictionary popup — the same
                behavior as tokens inside a "Let DeepSeek explain" response
                (MarkdownExplanation renders TokenizedText without
                disablePopup). Do NOT restore disablePopup here. */}
            <TokenizedText
              text={context}
              l2Code={l2Code}
              textScale={1}
            />
          </TextActionMenu>
          {translating ? (
            <View className="mt-2 flex-row items-center gap-2">
              <ActivityIndicator size="small" color={ICON_MUTED} />
              <Text className="text-xs text-muted-foreground">{t('msg.loading')}</Text>
            </View>
          ) : translation ? (
            <Text className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {translation}
            </Text>
          ) : null}
        </View>
      )}
    </>
  );
}

/** External Search toggle button (globe + label + chevron), shared by the
 *  context and no-context rows. Toggles the ExternalSearch panel. */
function ExternalSearchToggle({
  open,
  onToggle,
  t,
}: {
  open: boolean;
  onToggle: () => void;
  t: (key: string) => string;
}) {
  return (
    <Button
      onPress={onToggle}
      variant="outline"
      className="relative min-w-0 flex-1 pr-9"
      accessibilityRole="button"
      accessibilityLabel={t('action.external_search')}
    >
      <Globe size={16} color={ICON_PRIMARY} />
      <Text className={buttonTextClass('outline')} numberOfLines={1}>{t('action.external_search')}</Text>
      <View className="absolute right-3">
        {open
          ? <ChevronUp size={14} color={ICON_MUTED} />
          : <ChevronDown size={14} color={ICON_MUTED} />}
      </View>
    </Button>
  );
}

/** The expanded External Search panel (SPEC-094) in a bordered, muted box. */
function ExternalSearchPanel({
  term,
  l1LangCode,
  l2LangCode,
  l2Name,
}: {
  term: string;
  l1LangCode: string;
  l2LangCode: string;
  l2Name: string;
}) {
  return (
    <View className="mb-2 w-full rounded-lg border border-border bg-muted/30 px-3 py-2">
      <ExternalSearch term={term} l1Code={l1LangCode} l2Code={l2LangCode} l2Name={l2Name} />
    </View>
  );
}

interface DictionaryPopupProps {
  visible: boolean;
  word: string;
  /** Lemma (dictionary form) to prioritize in lookup. Falls back to `word` if not set. */
  lemma?: string;
  /** Every lemma analysis for the tapped token, in the tokenizer's order — the
   *  popup looks all of them up (SPEC-132: French "fréquente" is both
   *  "fréquent" (adj) and "fréquenter" (verb)). `lemma` stays supported for
   *  callers that only have the primary analysis. */
  lemmas?: string[];
  /** Pronunciation from the lemmatizer, shown in [brackets] next to the headword. */
  tokenPron?: string | null;
  context?: string;
  /** Source attribution context (book/chapter/webpage/image title, or a
   *  video's `starttime`/`youtube_id`/`videoTitle`), threaded from the reader
   *  and video surfaces → TokenizedText. When set, saved words carry it
   *  (web parity — apps/web passes `context` through the same chain) so the
   *  saved-word source line can name the video/book (SPEC-066 §Card front)
   *  and replay the scene at `starttime`; when absent the save context has no
   *  title. */
  ctx?: { starttime?: number; textTitle?: string; readerKind?: import('@langplayer/shared').SavedWordContext['readerKind']; youtube_id?: string; videoTitle?: string };
  /** Optional link attached to the tapped token — shows "Open in Reader". */
  linkUrl?: string | null;
  /** Custom handler for the link action (e.g. in-book EPUB navigation). */
  onOpenLink?: (href: string) => void;
  /** When true (text-selection popup, SPEC-084 Task 5), also call
   *  /extract-phrases on `word` and render canonical dictionary cards for
   *  each extracted phrase (web dictionary-popup.tsx parity). */
  extractPhrases?: boolean;
  onClose: () => void;
  onViewDetail?: (entry: DictionaryEntry, allResults: DictionaryEntry[]) => void;
}

/**
 * When the user's L1 is not English, swap the English batch-lookup results
 * for L1-translated entries (fetched once per entry and cached by id).
 */
async function applyL1Translations(
  entries: DictionaryEntry[],
  texts: string[],
  l2: string,
  l1: string,
  lookup: (text: string, l2: string, l1: string) => Promise<{ results?: DictionaryEntry[] }>,
): Promise<DictionaryEntry[]> {
  if (l1 === 'en' || entries.length === 0) return entries;

  const ids = entries.map((e) => e.id).filter(Boolean);
  const cached = getL1CachedEntries(l2, l1, ids);
  const byId = new Map<string, DictionaryEntry>();
  for (const e of cached) if (e.id) byId.set(e.id, e);

  // Merge translations from every text in the batch (lemma + surface form)
  // so ALL entry cards get L1 definitions, not just the first lookup's hits.
  for (const text of texts) {
    const res = await lookup(text, l2, l1);
    const translated = res.results ?? [];
    for (const e of translated) {
      if (!e?.id) continue;
      byId.set(e.id, e);
      setL1CachedEntry(l2, l1, e);
    }
  }

  return byId.size > 0 ? entries.map((e) => byId.get(e.id) ?? e) : entries;
}

export function DictionaryPopup({
  visible,
  word,
  lemma,
  lemmas,
  tokenPron,
  context,
  ctx,
  linkUrl,
  onOpenLink,
  extractPhrases = false,
  onClose,
  onViewDetail,
}: DictionaryPopupProps) {
  const { l1Lang, l2Lang } = useLanguage();
  // The shared dictionary cache and backend both key on the base L2 code
  // (e.g. "zh" not "zh-Hans"). Using the regional code here misses the cache
  // TokenizedText has already populated and can make the popup look empty.
  const l2 = baseCode(l2Lang.code);
  // SPEC-080 Rule 10 (mobile parity): the phonetic reading is L2 content and is
  // tagged like every other L2 run so the platform substitutes a face that can
  // position its combining marks.
  const glyphLang = useGlyphLang(l2Lang.code);
  const dict = useDictionary();
  const t = useT();
  const effectiveOffline = useEffectiveOffline();
  // `useDictionary()` and `useT()` return fresh objects/functions on every
  // render. Holding them in refs keeps the lookup effect stable so state
  // changes don't cancel and restart the dictionary fetch on every render.
  const dictRef = useRef(dict);
  dictRef.current = dict;
  const tRef = useRef(t);
  tRef.current = t;
  const router = useRouter();
  const { setDetailHead, setSidebarSource, setCameFromSearch } = useDictionaryContext();
  const { height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { isMd } = useResponsive();
  const [recovered, setRecovered] = useState<string[] | null>(null);
  const [results, setResults] = useState<DictionaryEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Whether the "External Search" panel is expanded below the toggle button.
  const [externalOpen, setExternalOpen] = useState(false);
  // Brief "copied" feedback for the surface-form copy button.
  const [copied, setCopied] = useState(false);
  const [scrollContentHeight, setScrollContentHeight] = useState(0);
  const [headerHeight, setHeaderHeight] = useState(0);
  const popupLookupStartRef = useRef<number | null>(null);
  const popupShownLoggedRef = useRef(false);
  const popupRenderStartLoggedRef = useRef(false);

  // ── Phrase extraction (selection popup — SPEC-084 Task 5) ──
  // Ask the LLM for the canonical forms of the main words/phrases in the
  // selected snippet, then look each phrase up through the standard dictionary
  // pipeline and render entry cards for whatever comes back (web
  // dictionary-popup.tsx parity).
  const [phraseCards, setPhraseCards] = useState<DictionaryEntry[]>([]);
  const [phraseLoading, setPhraseLoading] = useState(false);
  const [phrasePronunciation, setPhrasePronunciation] = useState<string | null>(null);

  // ── Slide-up animation ──
  const slideAnim = useRef(new Animated.Value(screenHeight)).current;
  const overlayOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        ...(isMd ? [] : [Animated.spring(slideAnim, {
          toValue: 0,
          useNativeDriver: true,
          damping: 30,
          stiffness: 300,
          mass: 0.8,
        })]),
        Animated.timing(overlayOpacity, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        ...(isMd ? [] : [Animated.timing(slideAnim, {
          toValue: screenHeight,
          duration: 200,
          useNativeDriver: true,
        })]),
        Animated.timing(overlayOpacity, {
          toValue: 0,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [visible, screenHeight, slideAnim, overlayOpacity, isMd]);

  // ── Popup shown timestamp (once per open) ──
  useEffect(() => {
    if (visible) {
      if (!popupShownLoggedRef.current) {
        popupShownLoggedRef.current = true;
        log(`[DictionaryPopup] ⏱ SHOWN t=${Date.now()} word="${word}"`);
      }
    } else {
      popupShownLoggedRef.current = false;
      popupRenderStartLoggedRef.current = false;
    }
  }, [visible, word]);

  // ── Look up the word when the popup opens (cache-first) ──
  useEffect(() => {
    if (!visible || !word) return;
    let cancelled = false;
    if (popupLookupStartRef.current === null) {
      popupLookupStartRef.current = Date.now();
      log(`[DictionaryPopup] ⏱ OPEN word="${word}" lemma="${lemma ?? ''}"`);
    }
    setError(null);
    setResults(null);
    setRecovered(null);
    // Every new lookup starts with the spinner off. A previous lookup that
    // was cancelled mid-flight (popup closed / word switched) may have left
    // `loading` stuck true; if this open hits the cache it would otherwise
    // show cached cards with a dead spinner below them.
    setLoading(false);

    const l1 = l1Lang.code;

    // Look up EVERY lemma analysis, then the clicked surface form (SPEC-132,
    // extending SPEC-125's surface lookup). A token's lemmas are different
    // words, not a tag list: French "fréquente" reports "fréquent" (adjective)
    // and "fréquenter" (verb). The popup used to resolve a single lookup text,
    // so only the first analysis ever appeared.
    //
    // Lemma order is the tokenizer's ranking (lemma[0] is the primary
    // analysis), so it is also the card order. The surface form comes last: a
    // homograph can be a dictionary head in its own right — French "liasse"
    // (noun: wad, bundle) lemmatizes to "lier" (verb: to link), and the noun is
    // the sense in the sentence.
    const lemmaTexts = (lemmas && lemmas.length > 0 ? lemmas : lemma ? [lemma] : [])
      .filter((t, i, a) => !!t && a.indexOf(t) === i);
    const primaryText = lemmaTexts[0] ?? word;
    const textBatch = [...lemmaTexts, word].filter((t, i, a) => a.indexOf(t) === i);
    // The clicked surface form gets its own group when the primary analysis
    // is a lemma (SPEC-125).
    const alsoLookupSurface = primaryText !== word;

    // Check cache first — show instantly if all texts are cached
    const allCached = !!getCachedEntries(l2, primaryText)?.length
      && textBatch.every((t) => getCachedEntries(l2, t) !== undefined);

    // Render English/batch results immediately, then upgrade to L1-translated
    // definitions in the background. Translation must never block the cards.
    const rich = new Set<number>();
    let didRecover = false;
    const translateInBackground = async (merged: DictionaryEntry[], sources: string[]) => {
      if (l1 === 'en' || merged.length === 0) return;
      try {
        // Rich responses already contain L1 definitions. Only translate
        // actual batch hits, since a miss would start generation again.
        const translated = await applyL1Translations(merged, sources, l2, l1, dictRef.current.lookup);
        if (!cancelled) setResults(translated);
      } catch {
        // Keep the English results.
      }
    };

    // Log what the popup resolved for a token (surface, every lemma,
    // pronunciation, and the entry ids/heads) so lookup mismatches are
    // traceable from Metro.
    //
    // `groups` is one entry list per lookup text — lemma[0], lemma[1], …,
    // surface — merged here in that order and deduped by entry id, so the
    // second lemma analysis (SPEC-132) and a homograph surface form
    // (SPEC-125) both appear below the primary card.
    const publishResults = (groups: DictionaryEntry[][], source: string) => {
      const merged = mergePopupEntryGroups(groups);
      for (const e of merged) if (e.id) setCachedEntryById(l2, e);
      if (!cancelled) {
        const describe = (g: DictionaryEntry[] | undefined) =>
          (g ?? []).map((e) => ({ id: e.id, head: e.head }));
        log(`🎙 POPUP-LOOKUP word=${JSON.stringify(word)} lemma=${JSON.stringify(primaryText)} lemmas=${JSON.stringify(lemmaTexts)} pron=${JSON.stringify(tokenPron ?? null)} entries=${JSON.stringify(describe(merged))} groups=${JSON.stringify(textBatch.map((text, i) => ({ text, entries: describe(groups[i]) })))} primary=${JSON.stringify(describe(groups[0]))} surface=${JSON.stringify(describe(groups[textBatch.length - 1]))} (${source})`);
        if (popupLookupStartRef.current !== null) {
          log(`[DictionaryPopup] ⏱ LOOKUP-READY ${source} latency=${Date.now() - popupLookupStartRef.current}ms entries=${merged.length}`);
        }
        setResults(merged);
      }
      const sources = textBatch.filter((_, i) => groups[i]?.length && !rich.has(i));
      void translateInBackground(merged, sources);
    };

    const run = async () => {
      if (allCached) {
        publishResults(textBatch.map((t) => getCachedEntries(l2, t) ?? []), 'cache');
        return;
      }

      // Cache miss — fetch from server
      setLoading(true);
      try {
        // Offline SQLite first (precompiled file or legacy central table).
        // Popup uses exact-only lookups so substring heads (но/ст inside
        // "остановиться") never pollute the cards — mirroring web's exact
        // short-circuit. The full fuzzy/substring chain only runs for
        // scriptio-continua languages (dict-segmentation), where a longer
        // surface legitimately contains dictionary heads (e.g. お寿司屋 → 寿司).
        // For space-separated languages it returns noise (σι inside Γκράτσια).
        // One exact-match query for both the lemma and surface form (same
        // semantics as lookupOfflineByL2 exactOnly, but a single SQLite
        // round-trip instead of two).
        const offlineMap = await lookupOfflineManyByL2(l2, textBatch);
        const offlineGroups = textBatch.map((t) => offlineMap.get(t) ?? []);
        if (offlineGroups.some((g) => g.length > 0)) {
          textBatch.forEach((t, i) => {
            if (offlineGroups[i].length > 0) setCachedEntries(l2, t, offlineGroups[i]);
          });
          publishResults(offlineGroups, 'offline-exact');
          return;
        }

        const allowSubstringFallback = TOKENIZER_CONFIG[l2]?.needsDictSegmentation === true;
        const offlineFuzzyGroups = allowSubstringFallback
          ? await Promise.all(textBatch.map((t) => lookupOfflineByL2(l2, t).then((r) => r ?? [])))
          : textBatch.map(() => [] as DictionaryEntry[]);
        if (offlineFuzzyGroups.some((g) => g.length > 0)) {
          textBatch.forEach((t, i) => {
            if (offlineFuzzyGroups[i].length > 0) setCachedEntries(l2, t, offlineFuzzyGroups[i]);
          });
          publishResults(offlineFuzzyGroups, 'offline');
          return;
        }

        // Use bulkLookupWords to populate cache, then read every group back
        await bulkLookupWords(
          textBatch.map((text) => ({ text, l2Code: l2 })),
          PYTHON_API_URL,
        );

        const groups = textBatch.map((t) => getCachedEntries(l2, t) ?? []);

        // Batch lookup is exact-match SQL only. When the PRIMARY analysis
        // misses (inflected forms, proper nouns, or words that need the LLM
        // fallback), call the single-word endpoint so the popup still shows
        // entry cards. Secondary analyses stay exact-only — running the rich
        // chain for each of them would add LLM cards (and calls) for readings
        // the learner did not ask about.
        const indices = alsoLookupSurface ? [0, textBatch.indexOf(word)] : [0];
        await fillPopupGroups(groups, indices, async index => {
          if (didRecover) return [];
          const term = textBatch[index]!;
          const response = await dictRef.current.lookup(term, l2, l1, false, index === 0 ? word : undefined);
          if (cancelled) return [];
          rich.add(index);
          if (response.recovery) {
            didRecover = true;
            setRecovered(popupLemmas(lemmaTexts, response.recovery));
          }
          const entries = response.results ?? [];
          if (!didRecover && (entries.length || index !== 0)) setCachedEntries(l2, term, entries);
          if (l1 !== 'en') {
            for (const entry of entries) setL1CachedEntry(l2, l1, entry);
          }
          return entries;
        }, () => cancelled);
        if (cancelled) return;
        publishResults(groups, 'online');
      } catch (e: any) {
        if (!cancelled) {
          setError(localizedError(tRef.current, e));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void run();
    return () => { cancelled = true; };
  }, [visible, word, lemma, lemmas, l2Lang.code, l1Lang.code]);

  useEffect(() => {
    if (!visible) popupLookupStartRef.current = null;
  }, [visible]);

  // ── Phrase extraction (selection popup — SPEC-084 Task 5) ──
  // POST /extract-phrases, look up each canonical phrase through the same
  // cache → offline → bulk → single-lookup chain as the main lookup, and
  // dedupe against both themselves and the standard results. Failure never
  // blocks the standard cards (web parity).
  useEffect(() => {
    if (!extractPhrases || !word.trim()) return;
    let cancelled = false;
    const controller = new AbortController();
    setPhraseLoading(true);
    setPhraseCards([]);
    setPhrasePronunciation(null);

    const run = async () => {
      try {
        const res = await fetch(`${PYTHON_API_URL}/extract-phrases`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: word, lang: l2 }),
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

        const found: DictionaryEntry[] = [];
        for (const phrase of phrases) {
          if (cancelled) break;
          const cached = getCachedEntries(l2, phrase);
          if (cached && cached.length > 0) {
            found.push(...cached);
            continue;
          }
          const offline = await lookupOfflineByL2(l2, phrase).then((r) => r ?? []);
          if (offline.length > 0) {
            setCachedEntries(l2, phrase, offline);
            found.push(...offline);
            continue;
          }
          await bulkLookupWords([{ text: phrase, l2Code: l2 }], PYTHON_API_URL);
          let entries = getCachedEntries(l2, phrase) ?? [];
          if (entries.length === 0) {
            const rich = await dictRef.current.lookup(phrase, l2, l1Lang.code);
            entries = rich.results ?? [];
            if (entries.length > 0) setCachedEntries(l2, phrase, entries);
          }
          found.push(...entries);
        }

        if (!cancelled) {
          const seen = new Set<string>();
          setPhraseCards(
            found.filter((e) => {
              if (!e.id || seen.has(e.id)) return false;
              seen.add(e.id);
              return true;
            }),
          );
        }
      } catch (err: any) {
        if (!cancelled && err?.name !== 'AbortError') {
          log(`[DictionaryPopup] ⚠️ phrase extraction failed word="${word.slice(0, 40)}" error=${err?.message ?? String(err)}`);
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
  }, [extractPhrases, word, l2, l1Lang.code, dictRef]);

  // Header "Lemma:" line — every analysis the tokenizer reported when any of
  // them differs from the surface form (web parity: joined with ", "). Two
  // analyses (e.g. "fréquent, fréquenter" for "fréquente") are why the popup
  // looks them all up (SPEC-132).
  const lemmaForms = recovered ?? (lemmas && lemmas.length > 0 ? lemmas : lemma ? [lemma] : [])
    .filter((l, i, a) => !!l && a.indexOf(l) === i);
  const lemmaForm = lemmaForms.length > 0 && lemmaForms.some((l) => l !== word)
    ? lemmaForms.join(', ')
    : null;

  // Google Images URL for the "Search images" button — same term the popup's
  // compact image strip used (first result head, else lemma, else surface form).
  const copyWord = useCallback(async () => {
    try {
      await Clipboard.setStringAsync(word);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // Clipboard may be unavailable (e.g. backgrounded); no-op.
    }
  }, [word]);

  // ── Popup render timing (phase 2) ──
  // When the popup subtree begins rendering on this open. Combined with the
  // SHOWN log above: SHOWN - RENDER-START = popup render + commit cost;
  // RENDER-START (popup) - RENDER-START (TokenizedText) = time spent
  // rendering the tapped block before reaching the popup in the tree.
  if (visible && !popupRenderStartLoggedRef.current) {
    popupRenderStartLoggedRef.current = true;
    log(`[DictionaryPopup] ⏱ POPUP-RENDER-START word="${word}" t=${Date.now()}`);
  }

  // ── Force-mount so exit slide-down animation plays ──
  const [wasVisible, setWasVisible] = useState(false);
  useEffect(() => { if (visible) setWasVisible(true); }, [visible]);

  // Phrases section cards dedupe against the standard lookup results (a phrase
  // that IS the selection's main entry shouldn't render twice — web parity).
  const mainEntryIds = useMemo(() => new Set((results ?? []).map((e) => e.id)), [results]);
  const visiblePhraseCards = useMemo(
    () => phraseCards.filter((e) => !mainEntryIds.has(e.id)),
    [phraseCards, mainEntryIds],
  );

  // ── Close handler (defined BEFORE the early return) ──
  // This is a hook (`useCallback`) and MUST appear above the
  // `if (!visible && !wasVisible) return null;` guard below. When the popup
  // transitions hidden → shown, the hidden render runs the hooks that precede
  // this return and then exits; if a hook were declared after it, the shown
  // render would call one more hook than the previous render and React would
  // throw "Rendered more hooks than during the previous render".
  const handleClose = useCallback(() => {
    suppressReaderTap();
    onClose();
  }, [onClose]);

  if (!visible && !wasVisible) return null;

  const popupHeight = isMd ? Math.min(screenHeight * 0.75, 640) : screenHeight * 0.75;
  // pt-4 (16) + header mb-3 (12) + pb-8 (32) around the scroll area.
  const FIXED_VERTICAL_SPACE = 60;
  const maxScrollHeight = Math.max(0, popupHeight - headerHeight - FIXED_VERTICAL_SPACE);

  // Entry-card press — shared by the standard results and the Phrases section.
  const handleCardPress = (entry: DictionaryEntry, allResults: DictionaryEntry[]) => {
    if (onViewDetail) {
      onViewDetail(entry, allResults);
      return;
    }
    const safeId = entry.id.replace(/,/g, '~');
    setDetailHead(entry.head);
    setSidebarSource({ kind: 'results', items: allResults });
    setCameFromSearch(true);
    onClose();
    router.push(`/word/${safeId}` as any);
  };

  return (
    // asChild: the only child is the portal, so the Root renders no placeholder
    // View. This lets TokenizedText be nested inside a parent Text (e.g. AI
    // explanation paragraphs) without embedding a View in the text layout tree.
    <DialogPrimitive.Root asChild open={visible} onOpenChange={(open) => { if (!open) { suppressReaderTap(); setTimeout(onClose, 250); } }}>
      <DialogPrimitive.Portal>
        {/* Overlay */}
        <Animated.View
          pointerEvents={visible ? 'auto' : 'none'}
          className="absolute inset-0"
          style={{ opacity: overlayOpacity }}
        >
          <DialogPrimitive.Overlay
            className="absolute inset-0 bg-black/40"
            onPress={handleClose}
          />
        </Animated.View>

        {/* Bottom sheet on narrow screens (unchanged — exempt from the
            fixed-top requirement); top-anchored dialog on md+: pinned a fixed
            distance below the top and growing downward only, so the popup's
            top edge never shifts as content loads. */}
        <Animated.View
          pointerEvents="box-none"
          className={isMd ? 'absolute inset-x-0 items-center px-4' : 'absolute inset-x-0 bottom-0'}
          style={{
            ...(isMd ? { paddingTop: insets.top + 64 } : {}),
            transform: isMd ? undefined : [{ translateY: slideAnim }],
          }}
        >
          <View
            testID="dictionary-popup"
            className={isMd ? 'w-full max-w-lg overflow-hidden rounded-xl border border-foreground/25 bg-background' : 'rounded-t-xl border-t border-x border-foreground/25 bg-background'}
            style={{
              maxHeight: popupHeight,
            }}
          >
            <View className="px-4 pt-4 pb-8">
              {/* Header — surface form as headline, lemma below when different.
                  The gap to the first block below is the header margin PLUS that
                  block's own top margin (AiExplanation's explain button carries
                  mt-4), so this stays tight: 4px here + 16px there. */}
              <View
                className="mb-1 flex-row items-center justify-between"
                onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
              >
                <View className="flex-1 mr-2">
                  <View className="flex-row items-center gap-1.5 flex-wrap">
                    <Text className="text-xl font-bold text-foreground" numberOfLines={1} testID="dictionary-popup-word">
                      {word}
                    </Text>
                    <Pressable
                      onPress={() => void copyWord()}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={t('action.copy')}
                    >
                      {copied
                        ? <Check size={14} color={ICON_MUTED} />
                        : <Copy size={14} color={ICON_MUTED} />}
                    </Pressable>
                    {tokenPron ? (
                      <Text className="text-sm text-muted-foreground font-ipa" lang={glyphLang}>[{tokenPron}]</Text>
                    ) : extractPhrases && phrasePronunciation ? (
                      /* Selection popup: the LLM pronunciation of the selected
                         phrase, next to the header (web parity). */
                      <Text className="text-sm text-muted-foreground font-ipa" lang={glyphLang}>[{phrasePronunciation}]</Text>
                    ) : null}
                  </View>
                  {lemmaForm && (
                    <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                      {t('label.lemma')}: {lemmaForm}
                    </Text>
                  )}
                </View>
                <Button
                  onPress={handleClose}
                  variant="ghost"
                  size="icon"
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={t('action.close')}
                  testID="dictionary-popup-close"
                >
                  <X size={16} color={ICON_MUTED} />
                </Button>
              </View>

              {/* The focused follow-up row is inline with the results, so
                  the scroll view, not the input itself, owns keyboard avoidance. */}
              <KeyboardAwareScrollView
                testID="dictionary-keyboard-scroll"
                bottomOffset={16}
                style={{
                  flexShrink: 1,
                  height: scrollContentHeight > 0 ? Math.min(scrollContentHeight, maxScrollHeight) : undefined,
                }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                onContentSizeChange={(_w, h) => setScrollContentHeight(h)}
              >
                {linkUrl ? (
                  <Button
                    onPress={() => {
                      onClose();
                      if (onOpenLink) {
                        onOpenLink(linkUrl);
                      } else {
                        Linking.openURL(linkUrl).catch(() => {});
                      }
                    }}
                    variant="outline"
                    size="sm"
                    className="mb-3"
                  >
                    <ExternalLink size={14} color={ICON_MUTED} />
                    <Text className={buttonTextClass('outline')}>{t('action.open_in_reader')}</Text>
                  </Button>
                ) : null}

                {/* AI + image sections need the network — hide while offline. */}
                {!effectiveOffline && (
                  <>
                    {/* AI Explanation — the popup's primary action, matching
                        web + Classic. */}
                    <AiExplanation
                      word={word}
                      contextText={context}
                      entryFound={(results?.length ?? 0) > 0}
                      keyboardAwareParent
                      // Keep the historical one-tap preset follow-up buttons
                      // alongside the new free-form input.
                      followUpPresets={DEFAULT_AI_FOLLOW_UPS}
                    />
                  </>
                )}

                {/* Context sentence + External Search: the two buttons share
                    one row; the expanded context block and the external-search
                    panel each break out as their own full-width row beneath
                    the row. */}
                {(context || !effectiveOffline) && (
                  context ? (
                    <>
                      <ContextSentenceSection
                        context={context}
                        l2Code={l2}
                        l1Code={baseCode(l1Lang.code)}
                        trailingButton={
                          !effectiveOffline ? (
                            <ExternalSearchToggle
                              open={externalOpen}
                              onToggle={() => setExternalOpen((o) => !o)}
                              t={t}
                            />
                          ) : null
                        }
                      />
                      {externalOpen && !effectiveOffline && (
                        <ExternalSearchPanel term={word} l1LangCode={l1Lang.code} l2LangCode={l2Lang.code} l2Name={l2Lang.name} />
                      )}
                    </>
                  ) : (
                    <>
                      <View className="mb-3 flex-row gap-2 justify-end">
                        <ExternalSearchToggle
                          open={externalOpen}
                          onToggle={() => setExternalOpen((o) => !o)}
                          t={t}
                        />
                      </View>
                      {externalOpen && !effectiveOffline && (
                        <ExternalSearchPanel term={word} l1LangCode={l1Lang.code} l2LangCode={l2Lang.code} l2Name={l2Lang.name} />
                      )}
                    </>
                  )
                )}

                {error && (
                  <ErrorNotice message={error} className="mb-3" />
                )}

                {results && results.length === 0 && !loading && !phraseLoading && visiblePhraseCards.length === 0 && (
                  <View className="items-center py-12">
                    <Text className="text-muted-foreground">
                      {t('msg.no_results')}
                    </Text>
                  </View>
                )}

                {results?.map((entry) => (
                  <View key={entry.id} className="mb-2">
                    <DictionaryEntryCard
                      entry={entry}
                      variant="compact"
                      headOnlyLink
                      onPress={(e) => handleCardPress(e, results ?? [])}
                      l2Code={l2}
                      saveButton={
                        <SaveButton
                          entry={entry}
                          context={context ? { form: word, text: context, starttime: ctx?.starttime, textTitle: ctx?.textTitle, readerKind: ctx?.readerKind, youtube_id: ctx?.youtube_id, videoTitle: ctx?.videoTitle } : undefined}
                        />
                      }
                    />
                  </View>
                ))}

                {/* Canonical phrase cards from /extract-phrases (selection
                    popup — SPEC-084 Task 5, web parity). */}
                {extractPhrases && !phraseLoading && visiblePhraseCards.length > 0 && (
                  <View className="mb-2">
                    <Text className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {t('label.phrases')}
                    </Text>
                    {visiblePhraseCards.map((entry) => (
                      <View key={entry.id} className="mb-2">
                        <DictionaryEntryCard
                          entry={entry}
                          variant="compact"
                          headOnlyLink
                          onPress={(e) => handleCardPress(e, phraseCards)}
                          l2Code={l2}
                          saveButton={
                            <SaveButton
                              entry={entry}
                              context={context ? { form: word, text: context, starttime: ctx?.starttime, textTitle: ctx?.textTitle, readerKind: ctx?.readerKind, youtube_id: ctx?.youtube_id, videoTitle: ctx?.videoTitle } : undefined}
                            />
                          }
                        />
                      </View>
                    ))}
                  </View>
                )}
                {extractPhrases && phraseLoading && (
                  <View className="mb-2">
                    <DictionaryEntryCardSkeleton />
                  </View>
                )}

                {/* Entry cards are loading — show a stable card skeleton
                    instead of a spinner so the popup doesn't shift. */}
                {loading && (
                  <View className="gap-2">
                    <DictionaryEntryCardSkeleton />
                    <DictionaryEntryCardSkeleton />
                  </View>
                )}
              </KeyboardAwareScrollView>
            </View>
          </View>
        </Animated.View>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
