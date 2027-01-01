'use client';
import { useReviewPanel } from '@/lib/review-bridge';
import { ContextHelp } from '@/components/docs/context-help';
import { useTranslationOwner } from '@/hooks/use-translation-owner';
import { snippetContext } from '@/lib/saved-source-navigation';
import { ExplanationLookupContext } from '@/components/explanation-lookup-context';
import { boundedPopupContext, popupDictionaryCacheEntries, popupGeneratedExplanation, hasConfirmedDictionaryMiss,coalescedPopupRequest,popupDemandKey,uniquePopupPhrases,resolvePopupPhraseEntries,popupLookupKey, contextLemmaKey, readContextLemma, storeContextLemma, readPopupResult, storePopupResult, cachedPopupTranslation, relevantPopupFallback, popupLookupTexts } from '@langplayer/utils';

import { useEffect, useLayoutEffect, useState, useCallback, useMemo, useRef, type CSSProperties } from 'react';
import { useRouter } from 'next/navigation';
import { reanchorSavedWordContext, decomposeWordId, isSameEntryId, type LemmatizedToken, type DictionaryEntry, type DictionaryLookupResponse, type SavedWordContext } from '@langplayer/shared';
import { normalizeInstances } from '@/hooks/use-saved-words';
import { X, AlertCircle, AlertTriangle, ExternalLink, Search, ArrowLeft, Copy, Check } from 'lucide-react';
import { DictionaryEntryCard, SavedEntrySrsDot } from './dictionary-entry-card';
import { TokenizedText } from '@/components/tokenized-text';
import { TextActionMenu } from '@/components/text-action-menu';
import { PopupContextPreview } from '@/components/popup-context-preview';
import type { PopupContextRange } from '@langplayer/utils';
import { translateText } from '@/lib/translate';
import { useT } from '@/hooks/use-t';
import { useNetworkOnline } from '@/hooks/use-network-online';
import { useSettingsContext } from '@/providers/settings-provider';
import { useGlyphLang } from '@/hooks/use-glyph-lang';
import { useSavedWordsContext } from '@/providers/saved-words-provider';
import { removeCardFromStorage } from '@/hooks/use-srs';
import { baseCode, languageName } from '@/lib/language-data';
import { formatPronunciation, formatPopupPronunciation, popupChoices, prioritizeSavedPopupEntries, matchingPopupSavedWords, usePopupSavedEntries, type PopupSavedWord, popupLemmas, mergePopupEntryGroups, isExactPopupHead, isLatinPhonetic } from '@langplayer/utils';
import { PYTHON_API_URL } from '@/lib/api-url';
import { log, logwarn } from '@/lib/logger';
import { suppressReaderTap } from '@/lib/reader-tap-guard';
import { getCachedEntries, setCachedEntries, subscribeToCache, getL1CachedEntries, setL1CachedEntry, bulkLookupWords } from '@/lib/dictionary-cache';
import { lookupL1Text } from '@/lib/l1-lookup';
import { useDictionary } from '@langplayer/api-client';
import { DictionaryEntryTabs } from './dictionary-entry-tabs';
import { SpeakButton } from './speak-button';
import { SaveButton } from './save-button';
import { SearchField } from '@/components/ui/search-field';
import { DictionaryEntryCardSkeleton } from '@/components/dictionary/dictionary-entry-card-skeleton';
import { buildEntryRoute } from '@/lib/entry-route';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface DictionaryPopupProps {
  reviewSentence?: boolean;
  token: LemmatizedToken;
  l1Code: string;
  l2Code: string;
  /** Viewport rect of the token that opened the popup — the dialog's enter
   *  animation originates from this span. */
  position?: { x: number; y: number; width?: number; height?: number };
  /** Context for word saving (subtitle line, video title, etc.) */
  context?: SavedWordContext;
  /** Verified UTF-16 offset of the selected form within context.text. */
  contextHighlightRange?: PopupContextRange;
  /** Trusted exact range tied to the saved locator. Null means visual-only. */
  contextAnchorRange?: PopupContextRange|null;
  readerTranslation?: string | null;
  loadReaderTranslation?: () => Promise<string | undefined>;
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

// The source remains interactive; only translate when Context is open and enabled.
function ContextSentenceSection({ context, surface, highlightRange, l2Code, l1Code, readerTranslation, loadReaderTranslation, onWordLookup, onSelectionLookup }: {
  context: string;
  readerTranslation?: string | null;
  loadReaderTranslation?: () => Promise<string | undefined>;
  highlightRange?: PopupContextRange;
  onWordLookup: (token: LemmatizedToken, range?: PopupContextRange) => void;
  onSelectionLookup: (selection: string, range?: PopupContextRange) => void;
  surface: string;
  l2Code: string;
  l1Code: string;
}) {
  const t = useT();
  const { getL2, loaded } = useSettingsContext();
  const ownerId=useTranslationOwner();
  const shown = !!ownerId && loaded && getL2(l2Code).display.translation;
  const [resultOwner,setResultOwner]=useState(ownerId);
  const [translation, setTranslation] = useState<string | null | undefined>(undefined);
  useEffect(()=>{setResultOwner(ownerId);setTranslation(undefined);},[ownerId]);
  const online = useNetworkOnline();
  const canTranslate = l1Code !== l2Code && (online || readerTranslation !== undefined);
  useEffect(() => {
    if (resultOwner!==ownerId || !shown || !canTranslate || !online || readerTranslation !== undefined || translation !== undefined) return;
    let active = true;
    const request = cachedPopupTranslation(context,l1Code,l2Code,ownerId,()=>loadReaderTranslation?.() ?? translateText(context,l1Code,l2Code,ownerId,'dictionary-context'));
    void request.then(tr => {
      if (active) setTranslation(!tr || tr === context ? null : tr);
    }).catch(() => { if (active) setTranslation(null); });
    return () => { active = false; };
  }, [shown, canTranslate, online, readerTranslation, loadReaderTranslation, context, l1Code, l2Code, translation,ownerId,resultOwner]);
  const line = readerTranslation ?? (readerTranslation === null || translation === undefined
    ? t('msg.loading') : translation || t('error.loading_failed'));
  return (
    <PopupContextPreview source={context} surface={surface} target={highlightRange} l2Code={l2Code}
      translation={shown && canTranslate && resultOwner===ownerId ? line : undefined}
      wrapSource={content => <TextActionMenu text={context} l2Code={l2Code} l1Code={l1Code} noMargin>{content}</TextActionMenu>}
      >
      {(excerpt, start, collapsed, focus) => {
        const toSource = (range?: PopupContextRange) => range && { start: range.start + start, end: range.end + start };
        const visibleRange = focus && focus.end > start && focus.start < start + excerpt.length
          ? { start: Math.max(0, focus.start - start), end: Math.min(excerpt.length, focus.end - start) } : undefined;
        return <TokenizedText text={excerpt} l2Code={l2Code} textScale={1}
          highlightSourceRange={visibleRange}
          onWordLookup={(word, range) => onWordLookup(word, toSource(range))}
          selectionDictionary onSelectionLookup={(selection, range) => onSelectionLookup(selection, toSource(range))}
          {...(collapsed ? { showDefinition: false, phonetics: false, quickGloss: false, byeonggi: false } : {})} />;
      }}
    </PopupContextPreview>
  );
}

/** Fetches dictionary entries for a token and displays them in a popover. */
export function DictionaryPopup({
  reviewSentence = false,
  token: originalToken,
  l1Code,
  l2Code,
  position,
  context: originalContext,
  contextHighlightRange,
  contextAnchorRange,
  readerTranslation: originalReaderTranslation,
  loadReaderTranslation: originalLoadReaderTranslation,
  linkUrl:originalLinkUrl,
  onOpenLink,
  extractPhrases: originalExtractPhrases = false,
  onClose,
}: DictionaryPopupProps) {
  const router = useRouter();
  const t = useT();
  // SPEC-080 Rule 10: glyph-safe tag for the phonetic readings rendered here.
  const glyphLang = useGlyphLang(l2Code);
  const [contextLookup, setContextLookup] = useState<{ token: LemmatizedToken; phrase: boolean; range?: PopupContextRange; context?: SavedWordContext } | null>(null);
  const token = contextLookup?.token ?? originalToken;
  const context = contextLookup?.context ?? originalContext;
  const readerTranslation = contextLookup?.context ? undefined : originalReaderTranslation;
  const loadReaderTranslation = contextLookup?.context ? undefined : originalLoadReaderTranslation;
  const linkUrl = contextLookup?.context ? undefined : originalLinkUrl;
  const extractPhrases = contextLookup?.phrase ?? originalExtractPhrases;
  const [recovered, setRecovered] = useState<string[] | null>(null);
  const displayedLemmas = recovered ?? token.lemmas.map(l => l.lemma);
  const [entries, setEntries] = useState<DictionaryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const { savedWords, removeSavedWord } = useSavedWordsContext();
  const [dialogOpen, setDialogOpen] = useState(true);
  const [lookupForeground,setLookupForeground]=useState(()=>typeof document==='undefined'||!document.hidden);
  useEffect(()=>{
    const sync=()=>setLookupForeground(!document.hidden);
    document.addEventListener('visibilitychange',sync);sync();
    return()=>document.removeEventListener('visibilitychange',sync);
  },[]);
  const [searching, setSearching] = useState(false);
  const [activeKey, setActiveKey] = useState('');
  // Brief "copied" feedback for the surface-form copy button.
  const [copied, setCopied] = useState(false);

  const replaceContextLookup = useCallback((next: LemmatizedToken, phrase: boolean, range?: PopupContextRange, override?:SavedWordContext) => {
    if (!override && phrase === extractPhrases && (next === token || (next.text === token.text))) {
      if (range) setContextLookup(previous => ({ ...previous, token: previous?.token ?? next, phrase, range }));
      return;
    }
    setContextLookup(previous=>({ token: next, phrase, range, context:override??previous?.context }));
    setEntries([]);
    setPhraseCards([]);
    setPhraseLoading(false);
    setError(null);
    setRecovered(null);
    setActiveKey('');
    setCopied(false);
    setLoading(true);
  }, [token, extractPhrases]);
  const lookupContextToken = useCallback((next: LemmatizedToken, range?: PopupContextRange) =>
    replaceContextLookup(next, false, range), [replaceContextLookup]);
  const lookupGeneratedToken = useCallback((next:LemmatizedToken,snippet:string)=>
    replaceContextLookup(next,false,undefined,{form:next.text,text:snippet,...snippetContext('generated','AI generated')}),[replaceContextLookup]);
  const lookupContextSelection = useCallback((text: string, range?: PopupContextRange) =>
    replaceContextLookup({ text, lemmas: [] }, true, range), [replaceContextLookup]);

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

  const lookupWord=useCallback(async(text:string,signal:AbortSignal,surface?:string,sourceContext?:string)=>{
    try {
      const l2=baseCode(l2Code);
      return await coalescedPopupRequest(popupDemandKey('lookup',l2,text,l1Code,surface,sourceContext),signal,async sharedSignal=>{
        const res=await fetch(`${PYTHON_API_URL}/dictionary/lookup`,{
          method:'POST',headers:{'Content-Type':'application/json','X-LP-Surface':'dictionary-context','X-LP-Demand':'visible'},
          body:JSON.stringify({text,surface,context:sourceContext,l2,l1:l1Code}),signal:sharedSignal,
        });
        if(!res.ok)throw new Error(`HTTP ${res.status}`);
        return await res.json() as DictionaryLookupResponse;
      });
    }catch{return undefined;}
  },[l1Code,l2Code]);

  const contextualLookupRef = useRef('');
  contextualLookupRef.current = JSON.stringify([token.text, context?.text, l2Code,l1Code]);
  const addContextLemma = useCallback(async (head: string, pos?: string) => {
    const identity = contextualLookupRef.current;
    const base = baseCode(l2Code);
    const key = contextLemmaKey(base,l1Code,token.text,context?.text ?? "");
    await bulkLookupWords([{text:head,l2Code:base}],PYTHON_API_URL);
    const exact = (getCachedEntries(base,head) ?? []).filter(e=>isExactPopupHead(head,e.head,base));
    exact.sort((a,b)=>Number(b.part_of_speech===pos)-Number(a.part_of_speech===pos));
    storeContextLemma(key,{lemma:head,pos,entries:exact});
    if (identity !== contextualLookupRef.current) return;
    setRecovered(previous=>[...new Set([head,...(previous ?? token.lemmas.map(l=>l.lemma))])]);
    if (exact.length) setEntries(previous=>mergePopupEntryGroups([exact,previous]));
  },[l2Code,l1Code,token.text,token.lemmas,context?.text]);

  // ── Phrase extraction (selection popup) ──
  // Ask the LLM for the canonical forms of the main words/phrases in the
  // selected snippet, then look each phrase up through the standard dictionary
  // lookup and render entry cards for whatever comes back.
  const [phraseCards, setPhraseCards] = useState<DictionaryEntry[]>([]);
  const [phraseLoading, setPhraseLoading] = useState(false);
  const [phrasePronunciation, setPhrasePronunciation] = useState<string | null>(null);

  useEffect(() => {
    if(!dialogOpen||!lookupForeground||!extractPhrases||!token.text.trim()){setPhraseLoading(false);setPhraseCards([]);setPhrasePronunciation(null);return;}
    let cancelled = false;
    const controller = new AbortController();
    setPhraseLoading(true);setPhraseCards([]);setPhrasePronunciation(null);

    const run = async () => {
      try {
        const base=baseCode(l2Code);
        const data=await coalescedPopupRequest(popupDemandKey('phrases',base,token.text),controller.signal,async signal=>{
          const response=await fetch(`${PYTHON_API_URL}/extract-phrases`,{
            method:'POST',headers:{'Content-Type':'application/json','X-LP-Surface':'dictionary-context','X-LP-Demand':'manual'},
            body:JSON.stringify({text:token.text,lang:base}),signal,
          });
          if(!response.ok)throw new Error(`HTTP ${response.status}`);
          return await response.json();
        });
        if(cancelled)return;
        const phrases=uniquePopupPhrases(data?.phrases);
        if(typeof data?.pronunciation==='string'&&data.pronunciation.trim())setPhrasePronunciation(data.pronunciation);
        if(!phrases.length)return;
        const readCache=(phrase:string)=>getCachedEntries(l2Code,phrase)??getCachedEntries(base,phrase)??(hasConfirmedDictionaryMiss(base,phrase)?[]:undefined);
        const results=await resolvePopupPhraseEntries(phrases,{
          signal:controller.signal,read:readCache,
          primeExact:async missing=>{
            const uncached=missing.filter(phrase=>readCache(phrase)===undefined);
            if(uncached.length)await bulkLookupWords(uncached.map(text=>({text,l2Code:base})),PYTHON_API_URL);
          },
          localizeExact:async entries=>{
            if(l1Code==='en')return entries;
            const localized=new Map(getL1CachedEntries(base,l1Code,entries.map(e=>e.id).filter(Boolean)).map(e=>[e.id,e]));
            for(const entry of entries){
              if(controller.signal.aborted)break;
              if(!entry.id||localized.has(entry.id))continue;
              const ref=decomposeWordId(entry.id,base);if(!ref)continue;
              try{
                const translated=await coalescedPopupRequest(popupDemandKey('entry',base,entry.id,l1Code),controller.signal,async signal=>{
                  const params=new URLSearchParams({l2:base,dict:ref.dict,id:ref.id,l1:l1Code});
                  const response=await fetch(`${PYTHON_API_URL}/dictionary/entry?${params}`,{signal,headers:{'X-LP-Surface':'dictionary-context','X-LP-Demand':'visible'}});
                  if(!response.ok)throw new Error(`HTTP ${response.status}`);
                  return (await response.json() as {entry?:DictionaryEntry}).entry;
                });
                if(translated&&isSameEntryId(entry.id,translated.id,base)){
                  setL1CachedEntry(base,l1Code,translated);localized.set(entry.id,translated);
                }
              }catch{if(controller.signal.aborted)break;}
            }
            return entries.map(entry=>localized.get(entry.id)??entry);
          },
          lookupMissing:async phrase=>{
            const found=((await lookupWord(phrase,controller.signal))?.results??[]).filter(entry=>isExactPopupHead(phrase,entry.head,l2Code));
            if(!controller.signal.aborted&&found.length)setCachedEntries(base,phrase,found);
            return found;
          },
        });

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
          logwarn('Phrase extraction failed');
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
  }, [dialogOpen,lookupForeground,extractPhrases,token.text,l2Code,l1Code,lookupWord]);

  useEffect(() => {
    if(!dialogOpen||!lookupForeground)return;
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
      const texts = popupLookupTexts(l2Code,token.text,lemmaTexts);

      const base = baseCode(l2Code);
      const popupKey = popupLookupKey(base,l1Code,token.text,lemmaTexts,context?.text);
      const prior = readPopupResult(popupKey);
      const contextualKey = contextLemmaKey(base,l1Code,token.text,context?.text ?? "");
      const withContext = (entries:DictionaryEntry[]) => mergePopupEntryGroups([readContextLemma(contextualKey)?.entries,entries]);
      const withLemma = (heads:string[]|null) => {
        const current = readContextLemma(contextualKey);
        return current ? [...new Set([current.lemma,...(heads ?? lemmaTexts)])] : heads;
      };
      let recoveredLemmas: string[] | null = null;
      let generatedExplanation: DictionaryLookupResponse["generatedExplanation"];
      if (prior) { setEntries(withContext(prior.entries)); setRecovered(withLemma(prior.recovered)); setLoading(false); return; }
      // The batch cache is keyed by the base L2 code (TokenizedText enqueues
      // baseCode(l2Code)); the mounted code is checked too so a regional code
      // such as "zh-Hans" still reads what the batch wrote.
      const readCache = (text: string) =>
        popupDictionaryCacheEntries(getCachedEntries(l2Code, text) ?? getCachedEntries(base, text));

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
      if (!groups.size) {
        setLoading(true);
        const response = await lookupWord(primaryText, controller.signal, token.text, boundedPopupContext(context?.text,token.text));
        const results = relevantPopupFallback(response?.results ?? [],l2Code);
        if (cancelled) return;
        if (results.length > 0) {
          for (const e of results) {
            if (!e.match_type) e.match_type = primaryText === token.text ? 'exact' : 'lemma';
          }
          if (response?.recovery) { recoveredLemmas = popupLemmas(lemmaTexts, response.recovery); setRecovered(recoveredLemmas); }
          generatedExplanation = response?.generatedExplanation;
          const dictionaryEntries = popupDictionaryCacheEntries(results) ?? [];
          if (!response?.recovery && dictionaryEntries.length) setCachedEntries(l2Code, primaryText, dictionaryEntries);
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
        const merged = relevantPopupFallback(mergePopupEntryGroups(texts.map((t) => groups.get(t) ?? [])),l2Code);
        setEntries(withContext(merged)); setRecovered(withLemma(recoveredLemmas));
        storePopupResult(popupKey,{entries:merged,recovered: recoveredLemmas,generatedExplanation});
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
              if(!groups.get(text)?.some(entry=>entry.id&&!byId.has(entry.id)))continue;
              const results=await lookupL1Text(text,l2Code,l1Code);
              for (const e of results) if (e?.id) byId.set(e.id, e);
            }
          }
          // Swap in L1-translated versions of the displayed entries; keep any
          // entry the lookup didn't translate.
          if (!cancelled && byId.size > 0) {
            const translated = merged.map((e) => byId.get(e.id) ?? e);
            setEntries(withContext(translated));
            storePopupResult(popupKey,{entries: translated,recovered: recoveredLemmas,generatedExplanation});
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
  }, [dialogOpen,lookupForeground,token,lookupWord,l2Code,l1Code,context?.text]);

  // Independently resolve saved forms whose actual entry is absent from the
  // normal lookup. This also handles cold-cache and AI-only surface results.
  const online = useNetworkOnline();
  const fetchSavedEntry = useCallback(async (word: PopupSavedWord, signal: AbortSignal) => {
    if (!online) return undefined;
    const l2 = baseCode(l2Code);
    const ref = decomposeWordId(word.id, l2);
    if (!ref) return undefined;
    const params = new URLSearchParams({ l2, dict: ref.dict, id: ref.id, l1: l1Code });
    const res = await fetch(`${PYTHON_API_URL}/dictionary/entry?${params}`, { signal });
    if (!res.ok) return undefined;
    const { entry } = await res.json() as { entry?: DictionaryEntry };
    if (entry && isSameEntryId(word.id, entry.id, l2)) setL1CachedEntry(l2, l1Code, entry);
    return entry;
  }, [online, l2Code, l1Code]);
  const normalEntries = mergePopupEntryGroups([entries, phraseCards]);
  const formMatchingSavedWords = matchingPopupSavedWords(savedWords[l2Code] ?? [], token.text, l2Code)
    .filter(word => !normalEntries.some(entry => isSameEntryId(word.id, entry.id, l2Code)));
  const { entries: resolvedSavedEntries, pending: recoveringSavedEntries } = usePopupSavedEntries(savedWords[l2Code] ?? [], token.text, baseCode(l2Code), l1Code,
    normalEntries, !loading && !phraseLoading, fetchSavedEntry);

  // Find saved words for this token whose IDs don't match any loaded entry —
  // only words that couldn't be resolved via the cache are truly unrecognized.
  const unmatchedSavedWords = useMemo(() => {
    if (loading || error || recoveringSavedEntries) return [];
    return formMatchingSavedWords.filter(sw => !resolvedSavedEntries.some(e => isSameEntryId(sw.id, e.id, l2Code)));
  }, [loading, error, recoveringSavedEntries, formMatchingSavedWords, resolvedSavedEntries, l2Code]);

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
        formMatch: sw.forms?.some(f => f.toLowerCase() === token.text.toLowerCase()),
      })),
      standardEntryIds: entries.map((e) => e.id),
      phraseCardIds: phraseCards.map((e) => e.id),
    });
  }, [unmatchedSavedWords, token.text, entries, phraseCards]);

  const choices = popupChoices(prioritizeSavedPopupEntries(mergePopupEntryGroups([resolvedSavedEntries, phraseCards, entries]), savedWords[l2Code] ?? [], token.text, l2Code, extractPhrases), t);
  const active = choices.find(item => item.key === activeKey) ?? choices[0];
  useReviewPanel('popup', reviewSentence ? {
    state: () => ({
      loading, surface: token.text,
      senses: choices.map(({key, label, entry}) => ({key, label, id: entry.id, lemma: entry.head})),
      selected: active ? {
        key: active.key, definitions: active.entry.definitions,
        pos: active.entry.part_of_speech, levels: active.entry.levels ?? null,
        levelBasis: active.entry.levelBasis ?? null,
        gender: active.entry.classifier?.filter(c => c.kind === 'gender') ?? null,
      } : null,
    }),
    act: action => {
      if (action.kind !== 'sense' || loading || !choices.some(item => item.key === action.key)) return false;
      setActiveKey(action.key);
      return true;
    },
  } : null);
  const entryStrip = useRef<HTMLDivElement>(null);
  const activeChip = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const strip = entryStrip.current;
    const chip = activeChip.current;
    if (!strip || !chip || typeof strip.scrollBy !== 'function') return;
    const outer = strip.getBoundingClientRect();
    const inner = chip.getBoundingClientRect();
    const delta = inner.left < outer.left ? inner.left - outer.left : Math.max(0, inner.right - outer.right);
    if (delta) strip.scrollBy({ left: delta, behavior: 'instant' });
  }, [active?.key, choices.length]);
  // A lemma's pronunciation can differ from what the learner actually tapped.
  const exact = choices.find(item => isExactPopupHead(token.text, item.entry.head, l2Code))?.entry;
  const mergeHeader = !!active && choices.length === 1 && exact === active.entry;
  const headerAction = 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring';
  const entrySaveContext = context ? reanchorSavedWordContext(context,token.text,contextLookup?.context||contextAnchorRange===null?undefined:contextAnchorRange??contextHighlightRange,contextLookup?.range) : { form: token.text, text: '', ...snippetContext('dictionary','Dictionary') };
  const surfacePron = token.pronunciation || (extractPhrases && phrasePronunciation) ||
    (exact && formatPronunciation(exact, l2Code));
  const sentence = context?.text ? (
    <ContextSentenceSection key={JSON.stringify([context.text, l1Code, l2Code])} context={context.text} surface={token.text} highlightRange={contextLookup ? contextLookup.range : contextHighlightRange} l2Code={l2Code} l1Code={l1Code} readerTranslation={readerTranslation} loadReaderTranslation={loadReaderTranslation} onWordLookup={lookupContextToken} onSelectionLookup={lookupContextSelection} />
  ) : undefined;

  const handleEntryClick = (entry: DictionaryEntry) => {
    router.push(buildEntryRoute(l1Code, l2Code, entry.dictionary?.id ?? 'llm', entry.id));
  };

  return (
    <Dialog open={dialogOpen} onOpenChange={(o) => { if (!o) { suppressReaderTap(); setDialogOpen(false); setTimeout(onClose, 200); } }}>
      <DialogContent
        showCloseButton={false}
        className="w-[32rem] max-w-[94vw] sm:max-w-[32rem] max-h-[calc(100dvh-7rem)] overflow-y-auto p-4 gap-1"
        style={anchoredStyle}
      >
        <DialogTitle className="sr-only">{t('title.dictionary')}</DialogTitle>
        {/* Header */}
        <div className="mb-1">
          <div className="flex items-start justify-between gap-1" data-testid="dictionary-popup-control-row">
          <div className="min-w-0 flex-1">
            <span className="inline-flex min-h-11 flex-wrap items-center gap-1.5">
              {mergeHeader && active && !searching ? (
                <button type="button" className="min-w-0 max-w-full break-words text-start text-xl font-bold hover:underline" onClick={() => handleEntryClick(active.entry)}>
                  {token.text}
                </button>
              ) : <span className="min-w-0 max-w-full break-words text-xl font-bold">{token.text}</span>}
              <SpeakButton text={token.text} l2Code={l2Code} />
              <button
                type="button"
                onClick={copySurface}
                className={mergeHeader ? 'rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground' : 'rounded p-0.5 text-muted-foreground/60 transition-colors hover:text-foreground'}
                aria-label={t('action.copy')}
                title={t('action.copy')}
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </span>
          </div>
          <div className="ms-auto flex shrink-0 items-center">
            {mergeHeader && active && !searching && (
                <>
                  <SavedEntrySrsDot l2Code={l2Code} entryId={active.entry.id} />
                  <SaveButton key={active.key} wordId={active.entry.id} entry={active.entry} head={active.entry.head}
                    partOfSpeech={active.entry.part_of_speech} context={entrySaveContext} size="popup-icon" />
                </>
              )}
            <button type="button" className={headerAction}
              aria-label={t(searching ? 'action.back' : 'action.search')} onClick={() => setSearching(!searching)}>
              {searching ? <ArrowLeft className="size-5" /> : <Search className="size-5" />}
            </button>
            <ContextHelp article="vocab/popup-dictionary" />
            <button type="button" aria-label={t('action.close')}
              onClick={() => { suppressReaderTap(); onClose(); }}
              className={headerAction}
            >
              <X className="size-5" />
            </button>
          </div>
        </div>
            {/* SPEC-080 Rule 10: tag the phonetic reading as L2 content, or it
                inherits the L1 UI family and its combining marks misplace. */}
            {surfacePron && (!mergeHeader || searching || !formatPronunciation(active.entry, l2Code)) && (
              <div data-testid="dictionary-popup-surface-pronunciation" className={`mt-1 break-words text-sm leading-snug text-muted-foreground ${isLatinPhonetic(surfacePron) ? 'font-ipa' : 'font-ipa-tail'}`} lang={glyphLang} dir="ltr">
                {formatPopupPronunciation(surfacePron)}
              </div>
            )}
            {displayedLemmas.some(l => !isExactPopupHead(token.text, l, l2Code)) && (
              <div data-testid="dictionary-popup-lemma" className="mt-1 mb-2 break-words text-xs leading-snug text-muted-foreground">
                {t('label.lemma')}: {displayedLemmas.join(', ')}
              </div>
            )}
        </div>

        {/* Body */}
        {searching && <PopupSearch l2={baseCode(l2Code)} l1={l1Code} />}
        <div hidden={searching} className="min-w-0 max-h-[62dvh] overflow-y-auto space-y-3">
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

          {!loading && !error && !phraseLoading && !active && (
            <div className="py-8 text-center text-sm text-muted-foreground">
              <p>{t('msg.no_dictionary_entry', { word: token.text })}</p>
              {displayedLemmas.length > 0 && (
                <p className="mt-1 text-xs">
                  {t('msg.tried_lemmas')}: {displayedLemmas.join(', ')}
                </p>
              )}
            </div>
          )}

          {(loading || phraseLoading) && !active && <DictionaryEntryCardSkeleton />}
          {active ? (
            <>
              {choices.length > 1 && (
                <div ref={entryStrip} data-testid="dictionary-entry-strip"
                  className="flex min-w-0 max-w-full flex-nowrap gap-1 overflow-x-auto overscroll-x-contain pb-1"
                  role="group" aria-label={t('title.dictionary')}>
                  {choices.map(({ key, label }) => (
                    <button type="button" key={key} ref={key === active.key ? activeChip : undefined}
                      aria-pressed={key === active.key} title={label}
                      className="max-w-full shrink-0 truncate whitespace-nowrap rounded-md border border-transparent bg-muted px-3 py-2 text-sm text-muted-foreground aria-pressed:border-highlight-foreground aria-pressed:bg-card aria-pressed:font-semibold aria-pressed:text-highlight-foreground focus-visible:outline-dashed focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-foreground"
                      onClick={() => setActiveKey(key)}>{label}</button>
                  ))}
                </div>
              )}
              <DictionaryEntryCard popup key={active.key} entry={active.entry} onClick={handleEntryClick}
                headOnlyLink mergedPopupHeader={mergeHeader} saveContext={entrySaveContext} l2Code={l2Code} />
            </>
          ) : null}
          {(active || sentence || (!loading && !phraseLoading)) && (
            <ExplanationLookupContext.Provider value={lookupGeneratedToken}>
              <DictionaryEntryTabs entry={active?.entry} embedded
              initialExplanation={popupGeneratedExplanation(popupLookupKey(baseCode(l2Code),l1Code,token.text,token.lemmas.map(l=>l.lemma).filter((t,i,a)=>t&&a.indexOf(t)===i),context?.text),active?.entry.id)}
              fallbackTerm={!active && !loading && !phraseLoading ? token.text : undefined}
              l2Code={l2Code} l1Code={l1Code} contextPanel={sentence}
              contextText={context?.text} contextForm={token.text} selection={token.text} onContextLemma={(head,pos) => { void addContextLemma(head,pos).catch(() => {}); }} />
            </ExplanationLookupContext.Provider>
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

        </div>
      </DialogContent>
    </Dialog>
  );
}

function PopupSearch({ l2, l1 }: { l2: string; l1: string }) {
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
    if (submitted || !id || !dictId || l1 === 'en') return;
    let cancelled = false;
    api.current.getEntry(l2, dictId, id, l1).then(({ entry }) => {
      if (!cancelled && entry?.id === id) setLocalized(entry);
    }).catch(() => { /* Keep the original suggestion on a translation failure. */ });
    return () => { cancelled = true; };
  }, [selected, submitted, l2, l1]);
  const result = selected && localized && localized.id === selected.id ? localized : selected;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const text = query.trim();

  useEffect(() => {
    if (!text) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const results = submitted ? (await api.current.lookup(text, l2, l1, true)).results
            : (await api.current.autocomplete(text, l2, true)).results;
        if (!cancelled) setRows(results);
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setBusy(false);
      }
    }, submitted ? 0 : 220);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [text, submitted, l2, l1]);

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
    <div className="space-y-3">
      <SearchField onClear={() => change('')} clearLabel={t('action.clear')} autoFocus type="search" value={query} aria-label={t('action.search')}
        placeholder={t('placeholder.dictionary_search', { language: languageName(l2, l1) })}
        onChange={e => change(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            change(query, true);
          }
        }} />
      <div role="status" className="text-sm text-muted-foreground">{busy ? t('msg.loading') : message}</div>
      {result ? <>
        <button className="text-sm text-primary" onClick={() => select(null)}>{t('action.all_results')}</button>
        <DictionaryEntryCard popup entry={result} l2Code={l2} saveContext={{ form: result.head, text: '', ...snippetContext('dictionary','Dictionary') }} />
        <DictionaryEntryTabs embedded entry={result} l2Code={l2} l1Code={l1} />
      </> : rows.map((entry, i) => (
        <button key={i} className="block w-full rounded-md p-2 text-start hover:bg-muted" onClick={() => select(entry)}>
          <strong>{entry.head}</strong> <span className="text-muted-foreground">{entry.part_of_speech} {entry.definitions?.[0]}</span>
        </button>
      ))}
    </div>
  );
}
