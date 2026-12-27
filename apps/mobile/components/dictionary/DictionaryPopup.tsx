import {useTranslationDemandActive} from '@/hooks/use-translation-demand-active';
import { useTranslationAccess } from '@/hooks/use-translation-access';
import { reanchorSavedWordContext } from '@langplayer/shared';
import { makeMobileSnippet, enqueueSavedContextDetail } from '@/lib/saved-source-navigation';
import { ExplanationLookupContext } from './ExplanationLookupContext';
import { boundedPopupContext, popupDictionaryCacheEntries, popupGeneratedExplanation, hasConfirmedDictionaryMiss,coalescedPopupRequest,popupDemandKey,uniquePopupPhrases,resolvePopupPhraseEntries,popupLookupKey, contextLemmaKey, readContextLemma, storeContextLemma, readPopupResult, storePopupResult, cachedPopupTranslation, relevantPopupFallback, popupLookupTexts } from '@langplayer/utils';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, Animated, useWindowDimensions, Linking } from 'react-native';
import { TranslationDemandEnabled, DemandKeyboardScrollView as KeyboardAwareScrollView } from '@/components/TranslationDemandViewport';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, buttonTextClass } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import * as DialogPrimitive from '@rn-primitives/dialog';
import { useDictionary } from '@langplayer/api-client';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { DictionaryEntryCard, SavedEntrySrsDot } from '@/components/dictionary/DictionaryEntryCard';
import { DictionaryEntryCardSkeleton } from '@/components/dictionary/DictionaryEntryCardSkeleton';
import { SaveButton } from '@/components/dictionary/SaveButton';
import { DictionaryEntryTabs } from './DictionaryEntryTabs';
import { SpeakButton } from './SpeakButton';
import { SearchBar } from './SearchBar';
import {
  getCachedEntries,
  setCachedEntries,
  setCachedEntryById,
  getL1CachedEntries,
  setL1CachedEntry,
  bulkLookupWords,
} from '@/lib/dictionary-cache';
import { PYTHON_API_URL } from '@/lib/api-url';
import { autocompleteOffline, lookupOfflineByL2, lookupOfflineManyByL2, getOfflineEntryById } from '@/lib/dictionary-db';
import { fillPopupGroups } from '@/lib/popup-fallback';
import { localizedError } from '@/lib/errors';
import { popupLogger } from '@/lib/logger';
import { suppressReaderTap } from '@/lib/reader-tap-guard';
import { ErrorNotice } from '@/components/ui/error-notice';
import { TOKENIZER_CONFIG, semanticColorsForMobile, decomposeWordId, isSameEntryId, type DictionaryEntry } from '@langplayer/shared';
import { useColorScheme } from 'nativewind';
import { baseCode, formatPronunciation, formatPopupPronunciation, popupChoices, prioritizeSavedPopupEntries, usePopupSavedEntries, type PopupSavedWord, popupContextFocus, popupLemmas, mergePopupEntryGroups, isExactPopupHead } from '@langplayer/utils';
import { useRouter } from 'expo-router';
import { useDictionaryContext } from '@/contexts/DictionaryContext';
import { useEffectiveOffline } from '@/contexts/SyncStatusContext';
import { useT } from '@/hooks/use-t';
import { useSavedWords } from '@/hooks/use-saved-words';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { popupContextTranslationState } from '@/lib/popup-context-translation';
import { useGlyphLang } from '@/hooks/use-glyph-lang';
import { useResponsive } from '@/hooks/use-responsive';
import { ExternalLink, Copy, Check, Search, ArrowLeft, X } from 'lucide-react-native';
import { ICON_MUTED } from '@/lib/theme-colors';
import { TokenizedText } from '@/components/TokenizedText';
import { TextActionMenu } from '@/components/TextActionMenu';
import { PopupContextPreview } from './PopupContextPreview';

const { log } = popupLogger;
type ContextRange = { start: number; end: number };

// The source remains interactive; only translate when Context is open and enabled.
function ContextSentenceSection({ context, surface, highlightRange, l2Code, l1Code, offline = false, readerTranslation, onWordLookup, onSelectionLookup }: {
  context: string;
  highlightRange?: ContextRange | null;
  readerTranslation?: string | null;
  onWordLookup: (word: string, lemmas: string[], pronunciation: string | null, range?: ContextRange | null) => void;
  onSelectionLookup: (selection: string, range?: ContextRange | null) => void;
  surface: string;
  l2Code: string;
  l1Code: string;
  offline?: boolean;
}) {
  const t = useT();
  const { getL2, loaded } = useSettingsContext();
  const { ownerId, fetcher } = useTranslationAccess('dictionary-context');
  const focused=useTranslationDemandActive();
  const enabled = focused && !!ownerId && getL2(baseCode(l2Code)).display.translation;
  const [translation, setTranslation] = useState<string | null | undefined>(undefined);
  useLayoutEffect(() => { setTranslation(undefined); }, [ownerId, context, l1Code, l2Code]);
  const translationState = popupContextTranslationState({enabled,settingsLoaded:loaded,l1Code,l2Code,offline,readerTranslation,translation});
  useEffect(() => {
    if (!translationState.fetch) return;
    let active = true;
    void cachedPopupTranslation(context,l1Code,l2Code,ownerId,()=>fetcher(`${PYTHON_API_URL}/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: context, l1: l1Code, l2: l2Code }),
      }).then(res => res.ok ? res.json() : null).then(data => data?.translated_text ?? data?.translation ?? data?.text)).then(tr => {
      if (active) setTranslation(tr);
    }).catch(() => { if (active) setTranslation(null); });
    return () => { active = false; };
  }, [translationState.fetch, context, l1Code, l2Code, ownerId, fetcher]);
  const focus = popupContextFocus(context,surface,highlightRange);
  const line = readerTranslation ?? (readerTranslation === null || translation === undefined
    ? t('msg.loading') : translation || t('error.loading_failed'));
  return (
    <View className="pt-3">
      <PopupContextPreview source={context} surface={surface} target={focus} l2Code={l2Code}
        translation={translationState.show ? line : undefined}
        wrapSource={content => <TextActionMenu text={context} l2Code={l2Code} l1Code={l1Code}>{content}</TextActionMenu>}
        >
        {(excerpt, start, collapsed, onRenderedLineCount) => {
          const absoluteRange = (range?: ContextRange | null) => range && { start: range.start + start, end: range.end + start };
          const visibleRange = focus && focus.end > start && focus.start < start + excerpt.length
            ? { start: Math.max(0, focus.start - start), end: Math.min(excerpt.length, focus.end - start) } : undefined;
          return <TokenizedText key={excerpt} text={excerpt} l2Code={l2Code} textScale={1}
            onLineGrid={onRenderedLineCount ? grid => onRenderedLineCount(grid.length) : undefined}
            highlightSourceRange={visibleRange}
            onWordLookup={(word, lemmas, pron, range) => onWordLookup(word, lemmas, pron, absoluteRange(range))}
            selectionDictionary onSelectionLookup={(selection, range) => onSelectionLookup(selection, absoluteRange(range))}
            {...(collapsed ? { showDefinition: false, phonetics: false, quickGloss: false, byeonggi: false } : {})} />;
        }}
      </PopupContextPreview>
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
  contextHighlightRange?: ContextRange;
  /** Verified original form position relative to the sentence/portable anchor. */
  sourceAnchorRange?: ContextRange;
  readerTranslation?: string | null;
  /** Source attribution context (book/chapter/webpage/image title, or a
   *  video's `starttime`/`youtube_id`/`videoTitle`), threaded from the reader
   *  and video surfaces → TokenizedText. When set, saved words carry it
   *  (web parity — apps/web passes `context` through the same chain) so the
   *  saved-word source line can name the video/book (SPEC-066 §Card front)
   *  and replay the scene at `starttime`; when absent the save context has no
   *  title. */
  ctx?: Partial<import('@langplayer/shared').SavedWordContext>;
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
  sources:{text:string;ids:string[]}[],
  l2:string,l1:string,
  lookup:(text:string)=>Promise<{results?:DictionaryEntry[]}>,
  cancelled:()=>boolean,
): Promise<DictionaryEntry[]> {
  if (l1 === 'en' || entries.length === 0) return entries;

  const ids = entries.map((e) => e.id).filter(Boolean);
  const cached = getL1CachedEntries(l2, l1, ids);
  const byId = new Map<string, DictionaryEntry>();
  for (const e of cached) if (e.id) byId.set(e.id, e);

  // Merge translations from every text in the batch (lemma + surface form)
  // so ALL entry cards get L1 definitions, not just the first lookup's hits.
  for(const {text,ids} of sources){
    if(cancelled())break;
    if(!ids.some(id=>!byId.has(id)))continue;
    const res=await lookup(text);
    if(cancelled())break;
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
  word: originalWord,
  lemma: originalLemma,
  lemmas: originalLemmas,
  tokenPron: originalPron,
  context: originalContext,
  contextHighlightRange,
  sourceAnchorRange,
  readerTranslation,
  ctx,
  linkUrl,
  onOpenLink,
  extractPhrases: originalExtractPhrases = false,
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
  const { savedWords } = useSavedWords();
  const t = useT();
  const effectiveOffline = useEffectiveOffline();
  const lookupFocused=useTranslationDemandActive();
  // `useDictionary()` and `useT()` return fresh objects/functions on every
  // render. Holding them in refs keeps the lookup effect stable so state
  // changes don't cancel and restart the dictionary fetch on every render.
  const dictRef = useRef(dict);
  dictRef.current = dict;
  const richLookup=useCallback((text:string,l1:string,signal:AbortSignal,surface?:string,sourceContext?:string)=>
    coalescedPopupRequest(popupDemandKey('lookup',l2,text,l1,surface,sourceContext),signal,
      sharedSignal=>dictRef.current.lookup(text,l2,l1,false,surface,sharedSignal,sourceContext)),[l2]);
  const { colorScheme } = useColorScheme();
  const popupIconColor = semanticColorsForMobile(colorScheme === 'dark' ? 'dark' : 'light').foreground;
  const tRef = useRef(t);
  tRef.current = t;
  const router = useRouter();
  const { user } = useAuth();
  const { setDetailHead, setSidebarSource, setCameFromSearch } = useDictionaryContext();
  const { height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { isMd } = useResponsive();
  const [contextLookup, setContextLookup] = useState<{ word: string; lemmas: string[]; pronunciation: string | null; phrase: boolean; snippet?: string } | null>(null);
  const context = contextLookup?.snippet ?? originalContext;
  const word = contextLookup?.word ?? originalWord;
  const lemma = contextLookup ? contextLookup.lemmas[0] : originalLemma;
  const lemmas = contextLookup?.lemmas ?? originalLemmas;
  const tokenPron = contextLookup ? contextLookup.pronunciation : originalPron;
  const extractPhrases = contextLookup?.phrase ?? originalExtractPhrases;
  const [inPlaceHighlight, setInPlaceHighlight] = useState<{ context: string | undefined; range: ContextRange | null } | null>(null);
  useEffect(() => { setContextLookup(null); setInPlaceHighlight(null); },
    [visible, originalWord, originalContext, contextHighlightRange?.start, contextHighlightRange?.end]);
  const [recovered, setRecovered] = useState<string[] | null>(null);
  const [results, setResults] = useState<DictionaryEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [activeKey, setActiveKey] = useState('');
  // Brief "copied" feedback for the surface-form copy button.
  const [copied, setCopied] = useState(false);
  const [scrollContentHeight, setScrollContentHeight] = useState(0);
  const [headerHeight, setHeaderHeight] = useState(0);
  const popupLookupStartRef = useRef<number | null>(null);
  const popupShownLoggedRef = useRef(false);
  const popupRenderStartLoggedRef = useRef(false);

  const contextualLookupRef = useRef('');
  contextualLookupRef.current = JSON.stringify([word, context, l2, l1Lang.code]);
  const addContextLemma = useCallback(async (head: string, pos?: string) => {
    const identity = contextualLookupRef.current;
    const key = contextLemmaKey(l2,l1Lang.code,word,context ?? '');
    const local = await lookupOfflineManyByL2(l2,[head]);
    const localEntries = (local.get(head) ?? []).filter(e=>isExactPopupHead(head,e.head,l2));
    if (!localEntries.length) await bulkLookupWords([{text: head,l2Code:l2}],PYTHON_API_URL);
    const exact = localEntries.length ? localEntries : (getCachedEntries(l2,head) ?? []).filter(e=>isExactPopupHead(head,e.head,l2));
    exact.sort((a,b)=>Number(b.part_of_speech===pos)-Number(a.part_of_speech===pos));
    storeContextLemma(key,{lemma:head,pos,entries:exact});
    if (identity !== contextualLookupRef.current) return;
    setRecovered(previous => [...new Set([head,...(previous ?? lemmas ?? (lemma ? [lemma] : []))])]);
    if (exact.length) setResults(previous => mergePopupEntryGroups([exact,previous]));
  },[l2,lemmas,lemma,word,context,l1Lang.code]);

  // ── Phrase extraction (selection popup — SPEC-084 Task 5) ──
  // Ask the LLM for the canonical forms of the main words/phrases in the
  // selected snippet, then look each phrase up through the standard dictionary
  // pipeline and render entry cards for whatever comes back (web
  // dictionary-popup.tsx parity).
  const [phraseCards, setPhraseCards] = useState<DictionaryEntry[]>([]);
  const [phraseLoading, setPhraseLoading] = useState(false);
  const [phrasePronunciation, setPhrasePronunciation] = useState<string | null>(null);

  const replaceContextLookup = useCallback((nextWord: string, nextLemmas: string[], pronunciation: string | null, phrase: boolean, range?: ContextRange | null, snippet?: string) => {
    if (range || contextHighlightRange) setInPlaceHighlight({ context, range: range ?? null });
    else setInPlaceHighlight(null);
    if (word === nextWord && phrase === extractPhrases && snippet === contextLookup?.snippet) return;
    setContextLookup({ word: nextWord, lemmas: nextLemmas, pronunciation, phrase, snippet:snippet ?? contextLookup?.snippet });
    setResults(null);
    setPhraseCards([]);
    setPhraseLoading(false);
    setError(null);
    setRecovered(null);
    setActiveKey('');
    setCopied(false);
    setLoading(true);
  }, [word, tokenPron, lemmas, lemma, extractPhrases, context, contextHighlightRange, contextLookup?.snippet]);
  const lookupContextWord = useCallback((word: string, lemmas: string[], pronunciation: string | null, range?: ContextRange | null) =>
    replaceContextLookup(word, lemmas, pronunciation, false, range), [replaceContextLookup]);
  const lookupContextSelection = useCallback((text: string, range?: ContextRange | null) =>
    replaceContextLookup(text, [], null, true, range), [replaceContextLookup]);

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
    if (!visible || !word||!lookupFocused) return;
    let cancelled = false;
    const controller=new AbortController();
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
    const textBatch = popupLookupTexts(l2,word,lemmaTexts);
    // The clicked surface form gets its own group when the primary analysis
    // is a lemma (SPEC-125).
    const alsoLookupSurface = primaryText !== word;

    // Check cache first — show instantly if all texts are cached
    const popupKey = popupLookupKey(l2,l1,word,lemmaTexts,context);
    const prior = readPopupResult(popupKey);
    const contextualKey = contextLemmaKey(l2,l1,word,context ?? "");
    const withContext = (entries:DictionaryEntry[]) => mergePopupEntryGroups([readContextLemma(contextualKey)?.entries,entries]);
    const withLemma = (heads:string[]|null) => {
      const current = readContextLemma(contextualKey);
      return current ? [...new Set([current.lemma,...(heads ?? lemmaTexts)])] : heads;
    };
    let recoveredLemmas: string[] | null = null;
    let generatedExplanation: import("@langplayer/shared").GeneratedCardExplanation | undefined;
    if (prior) { setResults(withContext(prior.entries)); setRecovered(withLemma(prior.recovered)); return; }
    const readCache = (text:string) => popupDictionaryCacheEntries(getCachedEntries(l2,text));
    const allCached = !!readCache(primaryText)?.length
      && textBatch.every((t) => readCache(t) !== undefined);

    // Render English/batch results immediately, then upgrade to L1-translated
    // definitions in the background. Translation must never block the cards.
    const rich = new Set<number>();
    let didRecover = false;
    const translateInBackground=async(merged:DictionaryEntry[],sources:{text:string;ids:string[]}[])=> {
      if (cancelled || l1 === 'en' || merged.length === 0) return;
      try {
        // Rich responses already contain L1 definitions. Only translate
        // actual batch hits, since a miss would start generation again.
        const translated = await applyL1Translations(merged,sources,l2,l1,text=>richLookup(text,l1,controller.signal),()=>cancelled);
        if (!cancelled) { setResults(withContext(translated)); storePopupResult(popupKey, { entries: translated, recovered: recoveredLemmas, generatedExplanation }); }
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
      const merged = relevantPopupFallback(mergePopupEntryGroups(groups),l2);
      for (const e of merged) if (e.id) setCachedEntryById(l2, e);
      if (!cancelled) {
        const describe = (g: DictionaryEntry[] | undefined) =>
          (g ?? []).map((e) => ({ id: e.id, head: e.head }));
        log(`🎙 POPUP-LOOKUP word=${JSON.stringify(word)} lemma=${JSON.stringify(primaryText)} lemmas=${JSON.stringify(lemmaTexts)} pron=${JSON.stringify(tokenPron ?? null)} entries=${JSON.stringify(describe(merged))} groups=${JSON.stringify(textBatch.map((text, i) => ({ text, entries: describe(groups[i]) })))} primary=${JSON.stringify(describe(groups[0]))} surface=${JSON.stringify(describe(groups[textBatch.length - 1]))} (${source})`);
        if (popupLookupStartRef.current !== null) {
          log(`[DictionaryPopup] ⏱ LOOKUP-READY ${source} latency=${Date.now() - popupLookupStartRef.current}ms entries=${merged.length}`);
        }
        setResults(withContext(merged)); setRecovered(withLemma(recoveredLemmas));
        storePopupResult(popupKey, { entries: merged, recovered: recoveredLemmas, generatedExplanation });
      }
      const sources=textBatch.flatMap((text,i)=>groups[i]?.length&&!rich.has(i)?[{text,ids:groups[i]!.map(entry=>entry.id).filter(Boolean)}]:[]);
      void translateInBackground(merged, sources);
    };

    const run = async () => {
      if (allCached) {
        publishResults(textBatch.map((t) => readCache(t) ?? []), 'cache');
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

        const groups = textBatch.map((t) => readCache(t) ?? []);

        // Batch lookup is exact-match SQL only. When the PRIMARY analysis
        // misses (inflected forms, proper nouns, or words that need the LLM
        // fallback), call the single-word endpoint so the popup still shows
        // entry cards. Secondary analyses stay exact-only — running the rich
        // chain for each of them would add LLM cards (and calls) for readings
        // the learner did not ask about.
        const indices = groups.some(group=>group.length) ? [] : alsoLookupSurface ? [0, textBatch.indexOf(word)] : [0];
        await fillPopupGroups(groups, indices, async index => {
          if (didRecover) return [];
          const term = textBatch[index]!;
          const response = await richLookup(term,l1,controller.signal,index===0?word:term,boundedPopupContext(context,word));
          if (cancelled) return [];
          rich.add(index);
          if (response.recovery) {
            didRecover = true;
            recoveredLemmas = popupLemmas(lemmaTexts, response.recovery);
            setRecovered(recoveredLemmas);
          }
          const entries = relevantPopupFallback(response.results ?? [],l2);
          if (response.generatedExplanation) { generatedExplanation = response.generatedExplanation; didRecover = true; }
          const realEntries = popupDictionaryCacheEntries(entries) ?? [];
          if (!didRecover && realEntries.length) setCachedEntries(l2, term, realEntries);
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
    return () => { cancelled = true;controller.abort(); };
  }, [visible,lookupFocused,word,lemma,lemmas,l2Lang.code,l1Lang.code,richLookup,context]);

  useEffect(() => {
    if (!visible) popupLookupStartRef.current = null;
  }, [visible]);

  // ── Phrase extraction (selection popup — SPEC-084 Task 5) ──
  // POST /extract-phrases, look up each canonical phrase through the same
  // cache → offline → bulk → single-lookup chain as the main lookup, and
  // dedupe against both themselves and the standard results. Failure never
  // blocks the standard cards (web parity).
  useEffect(() => {
    if (!visible||!lookupFocused||effectiveOffline||!extractPhrases||!word.trim()){setPhraseLoading(false);setPhraseCards([]);setPhrasePronunciation(null);return;}
    let cancelled = false;
    const controller = new AbortController();
    setPhraseLoading(true);
    setPhraseCards([]);
    setPhrasePronunciation(null);

    const run = async () => {
      try {
        const data=await coalescedPopupRequest(popupDemandKey('phrases',l2,word),controller.signal,async signal=>{
          const response=await fetch(`${PYTHON_API_URL}/extract-phrases`,{
            method:'POST',headers:{'Content-Type':'application/json','X-LP-Surface':'dictionary-context','X-LP-Demand':'manual'},body:JSON.stringify({text:word,lang:l2}),signal,
          });
          if(!response.ok)throw new Error(`HTTP ${response.status}`);
          return await response.json();
        });
        if(cancelled)return;
        const phrases=uniquePopupPhrases(data?.phrases);
        if(typeof data?.pronunciation==='string'&&data.pronunciation.trim())setPhrasePronunciation(data.pronunciation);
        if(!phrases.length)return;
        const found=await resolvePopupPhraseEntries(phrases,{
          signal:controller.signal,read:phrase=>getCachedEntries(l2,phrase)??(hasConfirmedDictionaryMiss(l2,phrase)?[]:undefined),
          primeExact:async missing=>{
            const offline=await lookupOfflineManyByL2(l2,missing);
            if(cancelled)return;
            for(const phrase of missing){const entries=offline.get(phrase)??[];if(entries.length)setCachedEntries(l2,phrase,entries);}
            const missingSql=missing.filter(phrase=>getCachedEntries(l2,phrase)===undefined&&!hasConfirmedDictionaryMiss(l2,phrase));
            if(missingSql.length&&!cancelled)await bulkLookupWords(missingSql.map(text=>({text,l2Code:l2})),PYTHON_API_URL);
          },
          localizeExact:async entries=>{
            const l1=l1Lang.code;if(l1==='en')return entries;
            const localized=new Map(getL1CachedEntries(l2,l1,entries.map(e=>e.id).filter(Boolean)).map(e=>[e.id,e]));
            for(const entry of entries){
              if(cancelled)break;
              if(!entry.id||localized.has(entry.id))continue;
              const ref=decomposeWordId(entry.id,l2);if(!ref)continue;
              try{
                const result=await coalescedPopupRequest(popupDemandKey('entry',l2,entry.id,l1),controller.signal,
                   signal=>dictRef.current.getEntry(l2,ref.dict,ref.id,l1,signal));
                if(result.entry&&isSameEntryId(entry.id,result.entry.id,l2)){
                  setL1CachedEntry(l2,l1,result.entry);localized.set(entry.id,result.entry);
                }
              }catch{if(cancelled)break;}
            }
            return entries.map(entry=>localized.get(entry.id)??entry);
          },
          lookupMissing:async phrase=>{
            const rich=await richLookup(phrase,l1Lang.code,controller.signal);
            const entries=(rich.results??[]).filter(entry=>isExactPopupHead(phrase,entry.head,l2));
            if(!cancelled&&entries.length)setCachedEntries(l2,phrase,entries);
            return entries;
          },
        });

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
          log('[DictionaryPopup] phrase extraction failed');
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
  }, [visible,lookupFocused,effectiveOffline,extractPhrases,word,l2,l1Lang.code,richLookup]);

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

  useEffect(() => {
    setSearching(false);
    setActiveKey('');
  }, [visible, word]);

  const handleClose = useCallback(() => {
    suppressReaderTap();
    onClose();
  }, [onClose]);

  const shouldRender = visible || wasVisible;
  const fetchSavedEntry = useCallback(async (saved: PopupSavedWord, signal: AbortSignal) => {
    const ref = decomposeWordId(saved.id, l2);
    if (!ref) return undefined;
    try {
      const offline = await getOfflineEntryById(l2, ref.id);
      if (offline && isSameEntryId(saved.id, offline.id, l2) && (effectiveOffline || l1Lang.code === 'en')) return offline;
    } catch { /* try online when available */ }
    if (signal.aborted || effectiveOffline) return undefined;
    const { entry } = await dictRef.current.getEntry(l2, ref.dict, ref.id, l1Lang.code);
    if (entry && isSameEntryId(saved.id, entry.id, l2)) setL1CachedEntry(l2, l1Lang.code, entry);
    return entry ?? undefined;
  }, [l2, l1Lang.code, effectiveOffline]);
  const normalEntries = mergePopupEntryGroups([phraseCards, results]);
  const { entries: resolvedSavedEntries } = usePopupSavedEntries(savedWords[l2Lang.code] ?? [], word, l2, l1Lang.code,
    normalEntries, visible && !loading && !phraseLoading, fetchSavedEntry);
  const choices = shouldRender ? popupChoices(prioritizeSavedPopupEntries(mergePopupEntryGroups([resolvedSavedEntries, normalEntries]), savedWords[l2Lang.code] ?? [], word, l2, extractPhrases), t) : [];
  const active = choices.find(item => item.key === activeKey) ?? choices[0];
  const activeEntryKey = active?.key;
  const entryStrip = useRef<ScrollView>(null);
  const entryStripViewport = useRef(0);
  const entryStripOffset = useRef(0);
  const entryChipPositions = useRef(new Map<string, { x: number; width: number }>());
  const revealEntryChip = useCallback(() => {
    const chip = activeEntryKey && entryChipPositions.current.get(activeEntryKey);
    const width = entryStripViewport.current;
    const offset = entryStripOffset.current;
    if (!chip || width <= 0) return;
    const next = chip.x < offset ? chip.x : Math.max(offset, chip.x + chip.width - width);
    if (next !== offset) entryStrip.current?.scrollTo({ x: next, animated: false });
  }, [activeEntryKey]);
  useLayoutEffect(revealEntryChip, [revealEntryChip, choices.length]);

  // The reader keeps this component mounted while hidden. Keep this guard
  // below every hook so the first word tap runs the same hooks as before it.
  if (!shouldRender) return null;

  const popupHeight = isMd ? Math.min(screenHeight * 0.75, 640) : screenHeight * 0.75;
  // pt-4 (16) + header spacing (12) + tablet/phone bottom padding.
  const FIXED_VERTICAL_SPACE = 28 + (isMd ? 16 : 32);
  const maxScrollHeight = Math.max(0, popupHeight - headerHeight - FIXED_VERTICAL_SPACE);
  // A lemma's pronunciation can differ from what the learner actually tapped.
  const exact = choices.find(item => isExactPopupHead(word, item.entry.head, l2))?.entry;
  const mergeHeader = !!active && choices.length === 1 && exact === active.entry;
  // Some native selection lookups only provide the tapped form. Preserve the
  // known reader source and use that exact form as the minimum quote anchor.
  const savedQuote=context?.trim()?context:ctx&&word?.trim()?word:undefined;
  const entrySaveContext = savedQuote ? (contextLookup && !contextLookup.snippet && originalContext?.trim()
    ? reanchorSavedWordContext({...(ctx??{source:makeMobileSnippet('unknown')}),form:originalWord,text:originalContext},word,sourceAnchorRange,inPlaceHighlight?.context===originalContext?inPlaceHighlight.range??undefined:undefined)
    : { ...(contextLookup?.snippet ? {source:makeMobileSnippet('generated')} : ctx ?? {source:makeMobileSnippet('unknown')}), form: word, text: savedQuote }) : undefined;
  const surfacePron = tokenPron || (extractPhrases && phrasePronunciation) ||
    (exact && formatPronunciation(exact, l2));
  const sentence = context ? (
    <ContextSentenceSection key={JSON.stringify([context, l1Lang.code, l2Lang.code])} context={context} surface={word}
      highlightRange={inPlaceHighlight && inPlaceHighlight.context === context ? inPlaceHighlight.range : contextHighlightRange}
      l2Code={l2Lang.code} l1Code={l1Lang.code} offline={effectiveOffline} readerTranslation={readerTranslation} onWordLookup={lookupContextWord} onSelectionLookup={lookupContextSelection} />
  ) : undefined;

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
    const capture=user?.id&&entrySaveContext?enqueueSavedContextDetail(user.id,l2Lang.code,entry.id,entrySaveContext):undefined;
    router.push(capture?{pathname:`/word/${safeId}`,params:{savedContext:capture}} as any:`/word/${safeId}` as any);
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
            <View className={isMd ? 'px-4 pt-4 pb-4' : 'px-4 pt-4 pb-8'}>
              {/* Header — surface form as headline, lemma below when different.
                  The gap to the first block below is the header margin PLUS that
                  block's own top margin (AiExplanation's explain button carries
                  mt-4), so this stays tight: 4px here + 16px there. */}
              <View
                className="mb-1"
                onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
              >
                <View className="flex-row items-start justify-between" testID="dictionary-popup-control-row">
                  <View className="mr-2 min-h-11 flex-1 flex-row flex-wrap items-center content-center gap-x-1" testID="dictionary-popup-leading-controls">
                    <Text className="max-w-full shrink text-xl font-bold leading-7 text-foreground" numberOfLines={3} testID="dictionary-popup-word"
                      onPress={mergeHeader && active && !searching ? () => handleCardPress(active.entry, [active.entry]) : undefined}
                      accessibilityRole={mergeHeader && !searching ? 'link' : undefined}>
                      {word}
                    </Text>
                    {/* Adjacent non-overlapping 44pt targets. Remove the
                        inter-group gutter (4pt) and inset the glyphs within
                        their own targets to keep the word and both icons close. */}
                    <View className="flex-row shrink-0 items-center" style={{marginStart:-4}} testID="dictionary-popup-speak-copy">
                      <SpeakButton text={word} l2Code={l2} touchTarget={44} touchTargetAlign="start" accessibilityLabel={t('action.speak')} />
                      <Pressable
                        onPress={() => void copyWord()}
                        className="h-11 w-11 shrink-0 items-start justify-center"
                        accessibilityRole="button"
                        accessibilityLabel={t('action.copy')}
                      >
                        {copied
                          ? <Check size={14} color={ICON_MUTED} />
                          : <Copy size={14} color={ICON_MUTED} />}
                      </Pressable>
                    </View>
                  </View>
                <View className="min-h-11 shrink-0 flex-row items-center" testID="dictionary-popup-trailing-controls">
                  {mergeHeader && active && !searching && (
                      <>
                        <SavedEntrySrsDot l2Code={l2Lang.code} entryId={active.entry.id} />
                        <SaveButton key={active.key} entry={active.entry} context={entrySaveContext} popupIcon />
                      </>
                    )}
                  <Button variant="ghost" size="icon" onPress={() => setSearching(!searching)}
                    className="h-11 w-11"
                    accessibilityLabel={t(searching ? 'action.back' : 'action.search')}>
                    {searching ? <ArrowLeft size={20} color={popupIconColor} /> : <Search size={20} color={popupIconColor} />}
                  </Button>
                  <Button
                    onPress={handleClose}
                    variant="ghost"
                    size="icon"
                    className="h-11 w-11"
                    accessibilityRole="button"
                    accessibilityLabel={t('action.close')}
                    testID="dictionary-popup-close"
                  >
                    <X size={20} color={popupIconColor} />
                  </Button>
                </View>
                </View>
                {surfacePron && (!mergeHeader || searching || !formatPronunciation(active.entry, l2)) ? (
                  <Text className="mt-1 text-sm leading-snug text-muted-foreground font-ipa"
                    lang={glyphLang} testID="dictionary-popup-surface-pronunciation">{formatPopupPronunciation(surfacePron)}</Text>
                ) : null}
                {lemmaForm && !isExactPopupHead(word, lemmaForm, l2) && (
                  <View pointerEvents="none" className="mt-1 mb-2">
                    <Text className="text-xs leading-snug text-muted-foreground" testID="dictionary-popup-lemma">
                      {t('label.lemma')}: {lemmaForm}
                    </Text>
                  </View>
                )}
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
                {searching && <PopupSearch l2={l2} l1={l1Lang.code} offline={effectiveOffline} />}
                <TranslationDemandEnabled value={!searching}><View style={searching ? { display: 'none' } : undefined}>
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

                {error && <ErrorNotice message={error} className="mb-3" />}
                {(loading || phraseLoading) && !active && <DictionaryEntryCardSkeleton />}
                {active ? (
                  <>
                    {choices.length > 1 && (
                      <ScrollView ref={entryStrip} horizontal nestedScrollEnabled showsHorizontalScrollIndicator
                        testID="dictionary-entry-strip" className="mb-2 max-w-full" contentContainerClassName="gap-1 pb-1"
                        onLayout={({ nativeEvent }) => { entryStripViewport.current = nativeEvent.layout.width; revealEntryChip(); }}
                        scrollEventThrottle={32}
                        onScroll={({ nativeEvent }) => { entryStripOffset.current = nativeEvent.contentOffset.x; }}>
                        {choices.map(({ key, label }) => (
                          <Pressable key={key} accessibilityRole="tab" accessibilityLabel={label}
                            accessibilityState={{ selected: key === active.key }}
                            onLayout={({ nativeEvent }) => {
                              entryChipPositions.current.set(key, nativeEvent.layout);
                              if (key === active.key) revealEntryChip();
                            }}
                            onPress={() => setActiveKey(key)}
                            className={key === active.key ? 'max-w-[240px] shrink-0 rounded-lg bg-highlight px-3 py-2' : 'max-w-[240px] shrink-0 rounded-lg bg-muted px-3 py-2'}>
                            <Text numberOfLines={1} className={key === active.key ? 'text-sm font-medium text-highlight-foreground' : 'text-sm text-muted-foreground'}>{label}</Text>
                          </Pressable>
                        ))}
                      </ScrollView>
                    )}
                    <DictionaryEntryCard popup key={active.key} entry={active.entry} headOnlyLink mergedPopupHeader={mergeHeader}
                      onPress={(entry) => handleCardPress(entry, choices.map(item => item.entry))}
                      l2Code={l2} saveButton={<SaveButton entry={active.entry} context={entrySaveContext} popupIcon />} />
                  </>
                ) : null}
                {!active && !loading && !phraseLoading && !error && <Text className="py-3 text-muted-foreground">{t('msg.no_results')}</Text>}
                {(sentence || (!effectiveOffline && (active || (!loading && !phraseLoading)))) && (
                  <View className="mt-3">
                    <ExplanationLookupContext.Provider value={(word, lemmas, pronunciation, snippet) => replaceContextLookup(word,lemmas,pronunciation,false,undefined,snippet || word)}>
              <DictionaryEntryTabs entry={effectiveOffline ? undefined : active?.entry} embedded keyboardAwareParent
                      initialExplanation={popupGeneratedExplanation(popupLookupKey(l2,l1Lang.code,word,(lemmas?.length ? lemmas : lemma ? [lemma] : []).filter((t,i,a)=>t&&a.indexOf(t)===i),context),active?.entry.id)}
                      fallbackTerm={!active && !loading && !phraseLoading && !effectiveOffline ? word : undefined}
                      l2Code={l2} l1Code={l1Lang.code} contextPanel={sentence}
                      contextText={context} contextForm={word} selection={word} onContextLemma={(head,pos) => { void addContextLemma(head,pos).catch(() => {}); }} />
            </ExplanationLookupContext.Provider>
                  </View>
                )}
                </View>
              </TranslationDemandEnabled></KeyboardAwareScrollView>
            </View>
          </View>
        </Animated.View>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function PopupSearch({ l2, l1, offline = false }: { l2: string; l1: string; offline?: boolean }) {
  const t = useT();
  const dictionary = useDictionary();
  const api = useRef(dictionary);
  useEffect(() => { api.current = dictionary; });
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState(0);
  const [rows, setRows] = useState<DictionaryEntry[]>([]);
  const [selected, select] = useState<DictionaryEntry | null>(null);
  // Autocomplete only carries English glosses. Resolve the chosen ID in
  // the learner's interface language without changing the source result list.
  const [localized, setLocalized] = useState<DictionaryEntry | null>(null);
  useEffect(() => {
    const id = selected?.id;
    const dictId = selected?.dictionary?.id;
    if (offline || submitted || !id || !dictId || l1 === 'en') return;
    let cancelled = false;
    api.current.getEntry(l2, dictId, id, l1).then(({ entry }) => {
      if (!cancelled && entry?.id === id) setLocalized(entry);
    }).catch(() => { /* Keep the original suggestion on a translation failure. */ });
    return () => { cancelled = true; };
  }, [selected, submitted, l2, l1, offline]);
  const result = selected && localized && localized.id === selected.id ? localized : selected;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const text = query.trim();

  useEffect(() => {
    if (!text) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const results = offline ? (submitted ? (await lookupOfflineByL2(l2, text, true)) ?? [] : await autocompleteOffline(l2, text, 10)) :
          submitted ? (await api.current.lookup(text, l2, l1, true)).results
            : (await api.current.autocomplete(text, l2, true)).results;
        if (!cancelled) setRows(results);
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setBusy(false);
      }
    }, submitted ? 0 : 220);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [text, submitted, l2, l1, offline]);

  function change(value: string, submit = false) {
    setQuery(value);
    select(null);
    if (!submit && value.trim() === text) return;
    setSubmitted(n => submit ? n + 1 : 0);
    setRows([]);
    setFailed(false);
    setBusy(Boolean(value.trim()));
  }
  const message = failed ? t('error.loading_failed') : text && !busy && !rows.length ? t('msg.no_results') : '';
  return (
    <View className="gap-3">
      <SearchBar value={query} onChangeText={change} onSubmit={() => change(query, true)}
        loading={busy} inputProps={{ autoFocus: true }} />
      {!!message && <Text className="text-muted-foreground">{message}</Text>}
      {result ? <>
        <Pressable onPress={() => select(null)}><Text className="text-primary">{t('action.all_results')}</Text></Pressable>
        <DictionaryEntryCard popup entry={result} l2Code={l2} saveButton={<SaveButton entry={result} popupIcon />} />
        {!offline && <DictionaryEntryTabs embedded keyboardAwareParent entry={result} l2Code={l2} l1Code={l1} />}
      </> : rows.map((entry, i) => (
        <Pressable key={i} className="py-2" onPress={() => select(entry)}>
          <Text className="font-semibold text-foreground">{entry.head}</Text>
          <Text className="text-muted-foreground">{entry.part_of_speech} {entry.definitions?.[0]}</Text>
        </Pressable>
      ))}
    </View>
  );
}
