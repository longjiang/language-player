'use client';
import { useStudySurface } from '@/lib/study-time';
import {useDocumentVisible} from '@/hooks/use-document-visible';
import { useTranslationOwner } from '@/hooks/use-translation-owner';
import { getTranslationOwner } from '@/lib/auth-tokens';

import { SearchField } from '@/components/ui/search-field';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useLanguage } from '@/providers/language-provider';
import { useSettingsContext } from '@/providers/settings-provider';
import { ReaderChromeProvider, useReaderChrome } from '@/providers/reader-chrome-provider';
import { useT } from '@/hooks/use-t';
import { md5 } from '@langplayer/utils';
import { fetchReaderPage, readerPageMarkdown, readerErrorKey, ReaderResultChecks, type ReaderAvailability, extractTitle, PROMO_IDS, PLATFORM_LINKS, type ReaderNavigationItem } from '@langplayer/shared';
import { webPageContext } from '@/lib/saved-source-navigation';
import { ReaderPanel } from '@/components/reader/reader-panel';
import { VisitedSitesDialog, type VisitedSite } from '@/components/reader/visited-sites-dialog';
import type { ReaderImageTarget } from '@/components/reader/reader-markdown-image';
import type { ReaderLoc } from '@/components/reader/paginated-reader';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Header } from '@/components/layout/header';
import { getUrlPosition, saveUrlPosition } from '@/lib/reader-position';
import { CONTENT_CONTAINER_WIDTH, READER_DEFAULT_LEADING, readerLeadingPx } from '@/lib/reader-layout';
import { ChevronRight, Globe, Loader2, PanelTopOpen, Search, X } from 'lucide-react';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { readerInput, readerResultHelpParts, searchReader, visitedSitesKey, visitedSitesLanguageFromKey, READER_SEARCH_MAX_RESULTS, READER_SEARCH_BATCH_SIZE, type ReaderResult } from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { translateTextsKeyed } from '@/lib/translate';
import { parseMarkdown, type ReaderBlock } from '@/lib/parse-markdown';
import { PromoBanner } from '@/components/promo/promo-banner';
import { log, logerr } from '@/lib/logger';

const MAX_HISTORY = 50;
const MAX_RECENT_SEARCHES = 10;
const RECENT_SEARCHES_KEY_PREFIX = 'lp:web-reader:recent-searches:v1:';
const HEADER_HEIGHT = 57;
const TOP_CHROME_RESERVE = HEADER_HEIGHT + 55;
const BOTTOM_CHROME_RESERVE = 41 + 32;
const EMPTY_HISTORY: VisitedSite[] = [];

function hostnameOf(url: string): string {
  try { return new URL(url).hostname; } catch { return ''; }
}

/**
 * The site's own favicon, not Google's `s2/favicons` service: that service is
 * blocked in mainland China, so the suggestion cards showed no icons for the
 * learners who most need a hint about which site a link goes to (ADR-0046).
 * Sites without a root favicon render no icon, as before.
 */
function faviconUrl(url: string): string {
  const host = hostnameOf(url);
  return host ? `https://${host}/favicon.ico` : '';
}

function loadVisitedSites(key: string): VisitedSite[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s: any): s is VisitedSite => !!s && typeof s.url === 'string')
      .map((s: any) => ({
        url: s.url,
        title: typeof s.title === 'string' ? s.title : s.url,
        visitedAt: typeof s.visitedAt === 'number' ? s.visitedAt : 0,
      }));
  } catch {
    return [];
  }
}

function saveVisitedSites(key: string, sites: VisitedSite[]) {
  try { window.localStorage.setItem(key, JSON.stringify(sites)); } catch {}
}

function historyLanguageCount(): number {
  try {
    const languages = new Set<string>();
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      const language = visitedSitesLanguageFromKey(key);
      if (language && loadVisitedSites(key).length > 0) languages.add(language);
    }
    return languages.size;
  } catch {
    return 0;
  }
}

function recentSearchesKey(l2: string): string {
  return `${RECENT_SEARCHES_KEY_PREFIX}${l2.toLowerCase()}`;
}

function loadRecentSearches(key: string): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((value: unknown): value is string => typeof value === 'string' && value.trim().length > 0)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

function saveRecentSearches(key: string, searches: string[]): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(searches.slice(0, MAX_RECENT_SEARCHES)));
  } catch { /* storage unavailable */ }
}

function rememberRecentSearch(key: string, query: string): string[] {
  const clean = query.trim();
  if (!clean) return loadRecentSearches(key);
  const next = [clean, ...loadRecentSearches(key).filter(value => value !== clean)]
    .slice(0, MAX_RECENT_SEARCHES);
  saveRecentSearches(key, next);
  return next;
}

function formatVisitDate(ts: number, locale: string): string {
  try {
    return new Date(ts).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return new Date(ts).toLocaleDateString();
  }
}

// HTML→Markdown conversion and the reader fetch live in @langplayer/shared
// (readerPageMarkdown, readerErrorKey, extractTitle, fetchReaderPage) so web
// and mobile share one pipeline (SPEC-083 / SPEC-087 §2, ADR-0052).

export default function WebReaderPage() {
  const pathname = usePathname();
  const router = useRouter();
  const { l1, l2 } = useLanguage();
  const { tokenizedText, getL2 } = useSettingsContext();
  const { setImmersed, registerCloseReader } = useReaderChrome();
  const t = useT();

  // `queryText` is the home search/URL field; `url` is the article currently
  // open in the immersive reader. Keeping them separate preserves the search
  // (query + results) when the reader returns home.
  const [queryText, setQueryText] = useState('');
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null);

  const [blocks, setBlocks] = useState<ReaderBlock[] | null>(null);
  const [navigation, setNavigation] = useState<ReaderNavigationItem[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLanguageTotal, setHistoryLanguageTotal] = useState(0);
  const historyKey = visitedSitesKey(l2.code);
  const [history, setHistory] = useState<{ key: string; sites: VisitedSite[] } | null>(null);
  const visitedSites = history?.key === historyKey ? history.sites : EMPTY_HISTORY;
  const recentKey = recentSearchesKey(l2.code);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [chromeVisible, setChromeVisible] = useState(false);
  const [windowWidth, setWindowWidth] = useState<number | null>(null);
  const [imageAction, setImageAction] = useState<ReaderImageTarget | null>(null);
  // Enter the reading interface as soon as a page load starts (not only when
  // text has arrived), so its Close button can cancel a slow fetch.
  const readerActive = Boolean(text) || loading;
  useStudySurface('reading',l2.code,!!text&&!loading);
  const translationOwner=useTranslationOwner();
  const documentVisible=useDocumentVisible();
  const showTranslation = !!translationOwner&&getL2(l2.code).display.translation;
  const [rawTitleTranslations, setTitleTranslations] = useState<Record<string, string>>({});
  const [titleOwner,setTitleOwner]=useState(translationOwner);
  const titleTranslations=translationOwner&&translationOwner===titleOwner?rawTitleTranslations:{};
  const requestedTitleTranslationsRef = useRef(new Set<string>());
  const mountedRef = useRef(true);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const initialQueryHandledRef = useRef(false);
  const submitRef = useRef<(rawValue?: string) => Promise<void>>(async () => {});
  // Saved reading position (block index) restored per loaded URL, so a refresh
  // or a history navigation returns to the same spot in the text.
  const [initialLocation, setInitialLocation] = useState<ReaderLoc | null>(null);
  const loadedUrlRef = useRef<string | null>(null);
  const readerActiveRef = useRef(readerActive);
  readerActiveRef.current = readerActive;
  const loadSeqRef = useRef(0);
  const pageCacheRef = useRef(new Map<string, {
    text: string;
    title: string;
    blocks: ReaderBlock[] | null;
    navigation: ReaderNavigationItem[];
  }>());

  useEffect(() => {
    setHistory({ key: historyKey, sites: loadVisitedSites(historyKey) });
    setHistoryLanguageTotal(historyLanguageCount());
  }, [historyKey]);

  useEffect(() => {
    setRecentSearches(loadRecentSearches(recentKey));
  }, [recentKey]);

  useEffect(() => {
    setImmersed(readerActive);
    return () => setImmersed(false);
  }, [readerActive, setImmersed]);

  useEffect(() => {
    if (!readerActive) setChromeVisible(false);
  }, [readerActive]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    setTitleOwner(translationOwner);
    setTitleTranslations({});
    requestedTitleTranslationsRef.current.clear();
  }, [l1.code, l2.code,translationOwner]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const update = () => setWindowWidth(window.innerWidth);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const updateHistory = useCallback((edit: (sites: VisitedSite[]) => VisitedSite[]) => {
    const sites = edit(loadVisitedSites(historyKey));
    saveVisitedSites(historyKey, sites);
    setHistory({ key: historyKey, sites });
    setHistoryLanguageTotal(historyLanguageCount());
  }, [historyKey]);

  const [results, setResults] = useState<ReaderResult[] | null>(null);
  const [visibleCount, setVisibleCount] = useState(READER_SEARCH_BATCH_SIZE);
  const visibleResults = useMemo(() => results?.slice(0, visibleCount) ?? [], [results, visibleCount]);
  const hasMoreResults = !!results && visibleCount < results.length;
  const moreResultsButton = useRef<HTMLButtonElement>(null);
  const showMoreResults = useCallback(() => {
    setVisibleCount(count => Math.min(results?.length ?? count, count + READER_SEARCH_BATCH_SIZE));
  }, [results]);
  useEffect(() => {
    if (!hasMoreResults || readerActive || !moreResultsButton.current || typeof IntersectionObserver === 'undefined') return;
    let active = true;
    const observer = new IntersectionObserver(entries => {
      if (active && entries.some(entry => entry.isIntersecting)) {
        // One batch per observation. Reobserve the new end of the list.
        active = false;
        showMoreResults();
      }
    }, { rootMargin: '0px 0px 160px 0px' });
    observer.observe(moreResultsButton.current);
    return () => { active = false; observer.disconnect(); };
  }, [hasMoreResults, readerActive, visibleCount, showMoreResults]);
  const [availability, setAvailability] = useState<ReadonlyMap<string, ReaderAvailability>>(() => new Map());
  const [resultChecks] = useState(() => new ReaderResultChecks(PYTHON_API_URL, setAvailability));
  useEffect(() => () => resultChecks.reset(false), [resultChecks]);
  const resultList = useRef<HTMLUListElement>(null);
  const [viewportResultUrls, setViewportResultUrls] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    if (!results || readerActive || !resultList.current || typeof IntersectionObserver === 'undefined') return;
    const visible = new Set<string>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const url = (entry.target as HTMLElement).dataset.resultUrl;
        if (!url) continue;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.25) visible.add(url);
        else visible.delete(url);
      }
      resultChecks.viewport([...visible]);
      setViewportResultUrls(new Set(visible));
    }, { threshold: 0.25 });
    resultList.current.querySelectorAll('[data-result-url]').forEach(node => observer.observe(node));
    return () => {
      observer.disconnect();
      resultChecks.viewport([]);
    };
  }, [readerActive, visibleResults, results, resultChecks]);
  const [searching, setSearching] = useState(false);
  const input = readerInput(queryText);
  const homeHistoryList=useRef<HTMLUListElement|null>(null);
  const [homeHistoryUrls,setHomeHistoryUrls]=useState<ReadonlySet<string>>(new Set());
  const [dialogHistoryUrls,setDialogHistoryUrls]=useState<ReadonlySet<string>>(new Set());
  const onHistoryVisible=useCallback((urls:string[])=>setDialogHistoryUrls(new Set(urls)),[]);
  useEffect(()=>{
    const list=homeHistoryList.current;
    if(readerActive||historyOpen||results||!list)return;
    if(typeof IntersectionObserver==='undefined'){setHomeHistoryUrls(new Set(visitedSites.slice(0,5).map(s=>s.url)));return;}
    const visible=new Set<string>();
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        const url=(entry.target as HTMLElement).dataset.visitedUrl;
        if(url){if(entry.isIntersecting)visible.add(url);else visible.delete(url);}
      }
      setHomeHistoryUrls(new Set(visible));
    },{rootMargin:'100px 0px'});
    list.querySelectorAll('[data-visited-url]').forEach(row=>observer.observe(row));
    return()=>{observer.disconnect();setHomeHistoryUrls(new Set());};
  },[readerActive,historyOpen,results,visitedSites]);
  const titleTexts=useMemo(()=>{
    const titles=new Set<string>();
    const visibleUrls=historyOpen?dialogHistoryUrls:!readerActive&&!results?homeHistoryUrls:new Set<string>();
    for(const site of visitedSites)if(site.title&&visibleUrls.has(site.url))titles.add(site.title);
    if(!readerActive&&!historyOpen)for(const item of visibleResults){
      if(item.title&&viewportResultUrls.has(item.url))titles.add(item.title);
    }
    return [...titles];
  },[visitedSites,visibleResults,viewportResultUrls,historyOpen,readerActive,results,homeHistoryUrls,dialogHistoryUrls]);

  useEffect(()=>{
    if(!documentVisible||!translationOwner||titleOwner!==translationOwner||!showTranslation||l1.code===l2.code)return;
    const controller=new AbortController();
    let inFlight:string[]=[];
    // One flight, bounded row targets; stale viewport requests are canceled.
    const run=async()=>{
      while(!controller.signal.aborted){
        const missing=titleTexts.filter(text=>text.trim()&&!requestedTitleTranslationsRef.current.has(text)).slice(0,10);
        if(!missing.length)return;
        inFlight=missing;
        missing.forEach(text=>requestedTitleTranslationsRef.current.add(text));
        try{
          const {byKey}=await translateTextsKeyed(missing,l1.code,l2.code,translationOwner,controller.signal,'ui-label');
          if(controller.signal.aborted||!mountedRef.current||getTranslationOwner()!==translationOwner)return;
          inFlight=[];
          setTitleTranslations(prev=>{
            const next={...prev};
            for(const text of missing){const translated=byKey[md5(text)]?.trim();if(translated&&translated!==text)next[text]=translated;}
            return next;
          });
        }catch{
          inFlight=[];
          return;
        }
      }
    };
    void Promise.resolve().then(run);
    return()=>{controller.abort();inFlight.forEach(text=>requestedTitleTranslationsRef.current.delete(text));};
  },[showTranslation,l1.code,l2.code,titleTexts,translationOwner,titleOwner,documentVisible]);

  const showHome = useCallback(() => {
    loadSeqRef.current++;
    loadedUrlRef.current = null;
    setChromeVisible(false);
    setText('');
    setTitle('');
    setBlocks(null);
    setNavigation([]);
    setError(null);
    setLoading(false);
    setUrl('');
    setInitialLocation(null);
    document.title = t('title.web_reader');
    // Do not touch queryText/results: returning from an article must preserve
    // the search state the user left behind.
  }, [t]);

  const showHomeRef = useRef(showHome);
  showHomeRef.current = showHome;

  const loadPage = useCallback(async (
    targetUrl: string,
    pushHistory: boolean,
    fromHome?: boolean,
  ) => {
    if (!targetUrl.trim()) return;
    if (pushHistory) {
      const state = {
        ...(window.history.state || {}),
        lpWebReader: {
          url: targetUrl,
          fromHome: fromHome ?? !readerActiveRef.current,
        },
      };
      window.history.pushState(state, '', `${pathname}?url=${encodeURIComponent(targetUrl)}`);
    }
    const seq = ++loadSeqRef.current;
    loadedUrlRef.current = targetUrl;
    resultChecks.viewport([]);
    setUrl(targetUrl);
    setBlockedUrl(null);
    setSearching(false);
    setChromeVisible(false);
    setLoading(true);
    setError(null);

    const cached = pageCacheRef.current.get(targetUrl);
    if (cached) {
      setText(cached.text);
      setTitle(cached.title);
      setBlocks(cached.blocks);
      setNavigation(cached.navigation);
      setLoading(false);
      document.title = cached.title;
      const saved = getUrlPosition(targetUrl);
      setInitialLocation(saved != null ? { blockIndex: saved } : null);
      return;
    }

    if (!pushHistory) {
      // Back/forward to a different uncached page: don't leave the previous
      // page's text visible while the new entry loads (or if it fails).
      setText('');
      setTitle('');
      setBlocks(null);
      setNavigation([]);
      setInitialLocation(null);
    }

    try {
      // Fetch + convert through the shared reader pipeline (same as mobile).
      // The backend returns cleaned markdown (Trafilatura, or a hosted reader
      // fallback); an unreadable page throws instead of rendering a blank
      // reader (ADR-0052, ADR-0066).
      const page = resultChecks.page(targetUrl) ?? await fetchReaderPage(targetUrl, PYTHON_API_URL);
      if (seq !== loadSeqRef.current) return;
      const md = readerPageMarkdown(page, targetUrl);
      if (seq !== loadSeqRef.current) return;
      setNavigation(page.navigation ?? []);
      // DIAGNOSTIC (images not loading): log the fetched→markdown output so the
      // conversion result can be inspected. Verbose level — run setLogLevel(3)
      // in the devtools console (or NEXT_PUBLIC_LOG_LEVEL=3) to see it.
      log('WebReader: markdown generated', {
        url: targetUrl,
        format: page.format,
        mdLength: md.length,
        imageCount: (md.match(/!\[/g) || []).length,
      });
      log('WebReader: markdown output', md);
      const titleMatch = md.match(/^#\s+(.+)$/m);
      const pageTitle = (page.format === 'html' ? extractTitle(page.text) : null)
        || titleMatch?.[1]?.trim()
        || targetUrl;
      let parsed: ReaderBlock[] | null = null;
      try {
        parsed = parseMarkdown(md);
        log('WebReader: parsed blocks', { blockCount: parsed.length });
      } catch {
        parsed = null;
      }
      if (seq !== loadSeqRef.current) return;
      pageCacheRef.current.set(targetUrl, {
        text: md,
        title: pageTitle,
        blocks: parsed,
        navigation: page.navigation ?? [],
      });
      setTitle(pageTitle);
      document.title = pageTitle;
      setText(md);
      setBlocks(parsed);
      setNavigation(page.navigation ?? []);
      const saved = getUrlPosition(targetUrl);
      setInitialLocation(saved != null ? { blockIndex: saved } : null);
      updateHistory(prev => {
        const next = [
          { url: targetUrl, title: pageTitle, visitedAt: Date.now() },
          ...prev.filter(s => s.url !== targetUrl),
        ].slice(0, MAX_HISTORY);
        return next;
      });
    } catch (e: any) {
      if (seq !== loadSeqRef.current) return;
      logerr('WebReader: load failed', {
        url: targetUrl,
        reason: e?.reason,
        status: e?.status,
        error: e,
      }); // non-info-level: caught load failure — stack trace needed
      const key = readerErrorKey(e);
      if (key === 'msg.site_blocks_reading') {
        setBlockedUrl(/^https?:\/\//i.test(targetUrl) ? targetUrl : null);
        setText('');
        setBlocks(null);
        setNavigation([]);
        setTitle('');
      }
      setError(t(key));
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [pathname, t, updateHistory, resultChecks]);

  const loadPageRef = useRef(loadPage);
  loadPageRef.current = loadPage;

  const handleLoad = useCallback((loadUrl?: string) => {
    const targetUrl = loadUrl || queryText;
    if (!targetUrl.trim()) return;
    return loadPage(targetUrl, true);
  }, [loadPage, queryText]);

  const handleLoadRef = useRef(handleLoad);
  handleLoadRef.current = handleLoad;

  // Browser back/forward are SPA state changes: no page reload, and the home
  // entry remains the same mounted component so search state survives.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const initialParam = params.get('url');
    const initialQuery = params.get('q');
    const shouldFocus = params.get('focus') === '1';
    if (initialParam) {
      window.history.replaceState({
        ...(window.history.state || {}),
        lpWebReader: { url: initialParam, fromHome: false },
      }, '', window.location.href);
      void loadPageRef.current(initialParam, false, false);
    } else {
      window.history.replaceState({
        ...(window.history.state || {}),
        lpWebReader: { url: null, fromHome: true },
      }, '', window.location.href);
      if (shouldFocus) {
        // The dashboard's "Enter a URL or search" empty action opens the home
        // screen with the field ready (SPEC-146).
        searchInputRef.current?.focus();
      }
      if (initialQuery && initialQuery.trim() && !initialQueryHandledRef.current) {
        // A dashboard recent-search chip runs its saved search on arrival.
        initialQueryHandledRef.current = true;
        setQueryText(initialQuery);
        void submitRef.current(initialQuery);
      }
    }
    const onPopState = () => {
      const state = window.history.state?.lpWebReader;
      const param = new URLSearchParams(window.location.search).get('url');
      const target = typeof state?.url === 'string' ? state.url : param;
      if (target) void loadPageRef.current(target, false, false);
      else showHomeRef.current();
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const closeReaderRef = useRef<() => void>(() => {});
  const handleCloseReader = useCallback(() => {
    const state = window.history.state?.lpWebReader;
    if (state?.fromHome) {
      window.history.back();
      return;
    }
    window.history.pushState({
      ...(window.history.state || {}),
      lpWebReader: { url: null, fromHome: true },
    }, '', pathname);
    showHome();
  }, [pathname, showHome]);
  closeReaderRef.current = handleCloseReader;
  useEffect(() => {
    registerCloseReader(() => closeReaderRef.current());
    return () => registerCloseReader(null);
  }, [registerCloseReader]);

  const toggleChrome = useCallback(() => setChromeVisible(v => !v), []);
  const closeRightMargin = Math.max(
    readerLeadingPx(tokenizedText.zoom, tokenizedText.leading ?? READER_DEFAULT_LEADING),
    ((windowWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 0)) - CONTENT_CONTAINER_WIDTH) / 2,
  );

  const previousLanguage = useRef(l2.code);
  useEffect(() => {
    if (previousLanguage.current === l2.code) return;
    previousLanguage.current = l2.code;
    resultChecks.reset();
    setResults(null);
    setVisibleCount(READER_SEARCH_BATCH_SIZE);
    setViewportResultUrls(new Set());
    setQueryText('');
    setSearching(false);
    loadSeqRef.current++;
    setLoading(false);
  }, [l2.code, resultChecks]);

  const handleClearRecentSearches = useCallback(() => {
    saveRecentSearches(recentKey, []);
    setRecentSearches([]);
  }, [recentKey]);

  const handleTokenize = useCallback(() => {
    if (!text.trim()) return;
    try {
      const parsed = parseMarkdown(text);
      setBlocks(parsed);
    } catch {
      setBlocks(null);
    }
  }, [text]);

  const handleLemmatize = useCallback(async (texts: string[]) => {
    const res = await fetch(`${PYTHON_API_URL}/lemmatize-normalized/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts, l2: l2.code }),
    });
    const data = res.ok ? await res.json() : null;
    return data?.results ?? [];
  }, [l2.code]);

  const handlePageTranslate = useCallback(async (texts: string[],signal?:AbortSignal) => {
    try {
      const { byKey } = await translateTextsKeyed(texts, l1.code, l2.code,translationOwner,signal);
      return byKey;
    } catch {
      return {};
    }
  }, [l1.code, l2.code,translationOwner]);

  // Persist the reading position (block index) whenever the visible page's
  // start block changes, so a refresh / navigation returns to the same spot.
  const handleReaderLocationChange = useCallback((loc: ReaderLoc) => {
    const u = loadedUrlRef.current;
    if (u && 'blockIndex' in loc) {
      saveUrlPosition(u, loc.blockIndex);
    }
  }, []);

  const handleRename = useCallback((siteUrl: string, nextTitle: string) => {
    updateHistory(prev => prev.map(s => s.url === siteUrl
      ? { ...s, title: nextTitle.trim() || s.url }
      : s));
  }, [updateHistory]);

  const handleDelete = useCallback((siteUrl: string) => {
    updateHistory(prev => prev.filter(s => s.url !== siteUrl));
  }, [updateHistory]);

  const handleClearLanguageHistory = useCallback(() => {
    saveVisitedSites(historyKey, []);
    setHistory({ key: historyKey, sites: [] });
    setHistoryLanguageTotal(historyLanguageCount());
  }, [historyKey]);

  const handleClearAllHistory = useCallback(() => {
    try {
      const keys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key && visitedSitesLanguageFromKey(key)) keys.push(key);
      }
      keys.forEach(key => window.localStorage.removeItem(key));
    } catch { /* storage unavailable */ }
    setHistory({ key: historyKey, sites: [] });
    setHistoryLanguageTotal(0);
  }, [historyKey]);

  function editInput(value: string) {
    setQueryText(value);
    if (searching) {
      resultChecks.reset();
      loadSeqRef.current++;
      setSearching(false);
    }
    if (!value.trim()) {
      resultChecks.reset();
      setResults(null);
      setVisibleCount(READER_SEARCH_BATCH_SIZE);
      setViewportResultUrls(new Set());
    }
    setError(null);
  }

  async function submit(rawValue?: string) {
    const value = rawValue ?? queryText;
    const parsed = readerInput(value);
    if (loading || searching || parsed.kind === 'empty') return;
    if (parsed.kind === 'url') return handleLoad(parsed.url);
    if (parsed.kind === 'invalid') {
      setError(t('msg.failed_to_load_url'));
      return;
    }
    const seq = ++loadSeqRef.current;
    resultChecks.reset();
    setSearching(true);
    setError(null);
    setResults(null);
    setVisibleCount(READER_SEARCH_BATCH_SIZE);
    setViewportResultUrls(new Set());
    setText('');
    setTitle('');
    setBlocks(null);
    setNavigation([]);
    document.title = t('title.web_reader');
    loadedUrlRef.current = null;
    if (window.location.search) {
      window.history.replaceState({
        ...(window.history.state || {}),
        lpWebReader: { url: null, fromHome: true },
      }, '', pathname);
    }
    const response = await searchReader(authenticatedFetch, PYTHON_API_URL, parsed.query, l2.code, READER_SEARCH_MAX_RESULTS);
    if (seq !== loadSeqRef.current) return;
    if (!('error' in response)) {
      await resultChecks.preflight(response.results.slice(0, READER_SEARCH_BATCH_SIZE).map(item => item.url));
      if (seq !== loadSeqRef.current) return;
    }
    setSearching(false);
    if ('error' in response) {
      setError(t(response.error));
    } else {
      setResults(response.results);
      setRecentSearches(rememberRecentSearch(recentKey, parsed.query));
    }
  }
  submitRef.current = submit;

  const ctx = webPageContext(url,title || 'Web Reader');
  const hasRecentSearches = recentSearches.length > 0;
  const hasVisitedSites = visitedSites.length > 0;
  const imageDialog = (
    <Dialog open={!!imageAction} onOpenChange={(open) => { if (!open) setImageAction(null); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('title.images')}</DialogTitle>
        </DialogHeader>
        {imageAction && (
          <div className="space-y-4">
            <div className="flex max-h-[50vh] items-center justify-center overflow-hidden rounded-lg border border-border bg-muted/30">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageAction.url}
                alt={imageAction.alt ?? ''}
                className="max-h-[50vh] w-full object-contain"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {imageAction.link && (
                <Button
                  type="button"
                  onClick={() => {
                    const link = imageAction.link;
                    setImageAction(null);
                    if (!link) return;
                    let target = link;
                    try {
                      target = new URL(link, url).href;
                    } catch { /* keep raw link */ }
                    if (/^https?:\/\//i.test(target)) void handleLoad(target);
                  }}
                >
                  {t('action.follow_link')}
                </Button>
              )}
              <Button
                type="button"
                variant={imageAction.link ? 'outline' : 'default'}
                onClick={() => {
                  const imageUrl = imageAction.url;
                  setImageAction(null);
                  router.push(`/${l1.code}/${l2.code}/image-reader?url=${encodeURIComponent(imageUrl)}`);
                }}
              >
                {t('action.open_in_image_reader')}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );

  if (readerActive) {
    return (
      <>
        <div className="relative flex h-screen w-full flex-col overflow-hidden">
          <div
            className={`absolute inset-x-0 top-0 z-30 transition-transform duration-300 motion-reduce:transition-none ${
              chromeVisible ? 'translate-y-0' : '-translate-y-full'
            }`}
            inert={!chromeVisible}
            style={{ pointerEvents: chromeVisible ? 'auto' : 'none' }}
          >
            <ReaderChromeProvider immersed={false}>
              <Header />
            </ReaderChromeProvider>
          </div>

          <div
            className="absolute z-40 flex items-center gap-2 transition-transform duration-300 motion-reduce:transition-none"
            style={{ top: (HEADER_HEIGHT - 36) / 2, right: closeRightMargin, transform: chromeVisible ? 'translateY(57px)' : undefined }}
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={toggleChrome}
              aria-expanded={chromeVisible}
              aria-label={t(chromeVisible ? 'action.hide_toolbars' : 'action.show_toolbars')}
              title={t(chromeVisible ? 'action.hide_toolbars' : 'action.show_toolbars')}
            >
              <PanelTopOpen className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{t(chromeVisible ? 'action.hide_toolbars' : 'action.show_toolbars')}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCloseReader}
              aria-label={t('action.close')}
              title={t('action.close')}
            >
              <X className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{t('action.close')}</span>
            </Button>
          </div>

          {loading && !text && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label={t('msg.loading')} />
            </div>
          )}

          {error && (
            <div className="absolute inset-x-0 top-16 z-40 mx-auto max-w-lg rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950">
              {error}
            </div>
          )}

          <div className="flex min-h-0 flex-1 flex-col">
            <ReaderPanel
              l2={l2} l1={l1}
              text={text}
              loading={loading}
              activeTab="read"
              translating={false}
              blocks={blocks}
              ctx={ctx}
              hideModeTabs
              onTextChange={() => {}}
              onTabChange={() => {}}
              onTokenize={handleTokenize}
              onFillSample={() => {}}
              initialLocation={initialLocation}
              onLocationChange={handleReaderLocationChange}
              askAiStorageKey={url ? `lp-ask-ai:web:${url}` : undefined}
              onLemmatize={handleLemmatize}
              onPageTranslate={handlePageTranslate}
              navigation={navigation}
              onOpenHistory={() => setHistoryOpen(true)}
              readerUrl={url}
              onImageClick={setImageAction}
              immersive
              immersiveReserve={{ top: TOP_CHROME_RESERVE, bottom: BOTTOM_CHROME_RESERVE }}
              chromeVisible={chromeVisible}
              onToggleChrome={toggleChrome}
              topOverlay={(
                <span className="max-w-[85%] truncate text-xs text-muted-foreground">
                  {title || t('title.web_reader')}
                </span>
              )}
              pageInfoOverlay={(page, total, isEstimate) => (
                <span className="text-xs text-muted-foreground">
                  {page}
                  {total > 0 ? ` / ${isEstimate ? '~' : ''}${total}` : ''}
                </span>
              )}
            />
          </div>
        </div>

        {imageDialog}
        <VisitedSitesDialog
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          sites={visitedSites}
          languageLabel={t(`lang.${l2.code}`)}
          dateLocale={l1.code}
          showTranslation={showTranslation}
          titleTranslations={titleTranslations}
          onVisibleUrls={onHistoryVisible}
          totalHistoryLanguages={historyLanguageTotal}
          onLoad={(siteUrl) => { void handleLoad(siteUrl); }}
          onRename={handleRename}
          onDelete={handleDelete}
          onClearLanguage={handleClearLanguageHistory}
          onClearAll={handleClearAllHistory}
        />
      </>
    );
  }

  return (
    <>
      <div className="mx-auto flex min-h-[calc(100vh-57px)] w-full max-w-7xl flex-col px-4 py-6">
        <h1 className="mb-6 text-center text-2xl font-bold text-foreground">{t('title.web_reader')}</h1>

        <form
          onSubmit={(e) => { e.preventDefault(); void submit(); }}
          className="mx-auto mb-6 flex w-full max-w-2xl flex-shrink-0 gap-2"
        >
          <SearchField
            onClear={() => editInput('')}
            clearLabel={t('action.clear')}
            wrapperClassName="flex-1"
            ref={searchInputRef}
            // A text input with the searchbox role avoids Chrome's native
            // search-cancel "×" (which duplicated our own clear control).
            type="text"
            role="searchbox"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            aria-label={t('title.web_reader')}
            value={queryText}
            onChange={(e) => editInput(e.target.value)}
            placeholder={t('placeholder.paste_url', { l2: t(`lang.${l2.code}`) })}
            className="w-full rounded-lg border border-border bg-background py-2 pl-3 pr-10 text-sm outline-none focus:border-primary focus:ring-1 focus:ring-primary"
          />
          <Button type="submit" disabled={!queryText.trim() || loading || searching}>
            {loading || searching ? <Loader2 className="h-4 w-4 animate-spin" /> : t(input.kind === 'url' ? 'action.load' : 'action.search')}
          </Button>
        </form>

        {error && (
          <div className="mx-auto mb-4 w-full max-w-2xl rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950">
            <span role="alert">{error}</span>
            {blockedUrl && error === t('msg.site_blocks_reading') && (
              <a className="ml-2 font-medium underline" href={blockedUrl} target="_blank" rel="noopener noreferrer">
                {t('action.open_in_browser')}
              </a>
            )}
          </div>
        )}

        <div className="mx-auto w-full max-w-2xl">
          <PromoBanner promo={PROMO_IDS.webReaderExtension} messageKey="promo.webreader_extension_cta" linkHref={PLATFORM_LINKS.chrome} />
        </div>

        {loading || searching ? (
          <div className="flex flex-1 items-center justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label={t('msg.loading')} />
          </div>
        ) : results !== null ? (
          <div className="mx-auto w-full max-w-4xl flex-1" aria-live="polite">
            {!results.length ? (
              <p className="py-8 text-center text-muted-foreground">{t('msg.no_results')}</p>
            ) : (
              <ul ref={resultList} className="space-y-3">
                {visibleResults.map(item => {
                  const alreadyVisited = visitedSites.some(site => site.url === item.url);
                  const state = availability.get(item.url);
                  const failed = state === 'unavailable';
                  const checking = state === 'checking';
                  const canRead = !failed && !checking;
                  return (
                    <li key={item.url} data-result-url={item.url} className={canRead ? undefined : 'rounded-xl border border-border bg-card'}>
                      <button
                        type="button"
                        disabled={!canRead}
                        onClick={() => { if (canRead) void handleLoad(item.url); }}
                        className={`flex w-full flex-col gap-2 rounded-xl p-4 text-start transition-colors focus-visible:ring-2 focus-visible:ring-primary ${canRead
                          ? 'cursor-pointer border border-border bg-card hover:border-primary/50 hover:bg-muted/50' : 'cursor-default'}`}
                      >
                      <span className="flex w-full items-center gap-4">
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 text-xs text-muted-foreground">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img alt="" loading="lazy" referrerPolicy="no-referrer" className="size-4 rounded-sm" src={item.icon || faviconUrl(item.url)} onError={e => { e.currentTarget.hidden = true; }} />
                          <span className="truncate">{item.site}</span>
                          {alreadyVisited && (
                            <span className="shrink-0 rounded border border-border px-1.5 py-0.5">{t('msg.reader_result_visited')}</span>
                          )}
                        </span>
                        <span dir="auto" className={`mt-1.5 block text-lg font-semibold leading-snug ${failed ? 'text-muted-foreground' : 'text-foreground'}`}>
                          <span className="line-clamp-2">{item.title}</span>
                          {showTranslation && titleTranslations[item.title] && (
                            <span className={`mt-0.5 line-clamp-2 text-sm font-normal leading-snug ${canRead ? 'text-primary/80 dark:text-highlight-foreground dark:opacity-80' : 'text-muted-foreground'}`}>
                              {titleTranslations[item.title]}
                            </span>
                          )}
                        </span>
                        {item.snippet && <span dir="auto" className="mt-1 line-clamp-3 text-sm leading-relaxed text-muted-foreground">{item.snippet}</span>}
                      </span>
                      {item.thumbnail && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img alt="" loading="lazy" referrerPolicy="no-referrer" src={item.thumbnail} onError={e => { e.currentTarget.hidden = true; }}
                          className={`size-20 shrink-0 rounded-lg object-cover sm:h-24 sm:w-32 ${failed ? 'opacity-60 grayscale' : ''}`} />
                      )}
                      </span>
                      {canRead && (
                        <span className="inline-flex min-h-6 items-center gap-1 self-end text-sm font-semibold text-primary dark:text-highlight-foreground">
                          {t('action.read')}
                          <ChevronRight aria-hidden="true" className="size-4 rtl:rotate-180" />
                        </span>
                      )}
                      </button>
                      {checking && (
                        <div className="px-4 pb-3 text-xs">
                          <span className="inline-flex items-center gap-2 rounded bg-muted px-2 py-1 text-muted-foreground">
                            <span aria-hidden="true" className="size-1.5 rounded-full bg-primary motion-safe:animate-pulse" />
                            {t('msg.reader_result_preparing')}
                          </span>
                        </div>
                      )}
                      {failed && (
                        <p className="px-4 pb-4 text-sm leading-relaxed text-muted-foreground">
                          {readerResultHelpParts(t('msg.reader_result_unavailable_help')).map((part, index) => part.kind === 'text'
                            ? part.text
                            : (
                                <a
                                  key={index}
                                  href={part.kind === 'browser' ? item.url : PLATFORM_LINKS.chrome}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="rounded-sm font-medium text-foreground underline underline-offset-2 hover:text-primary dark:hover:text-highlight-foreground focus-visible:ring-2 focus-visible:ring-primary"
                                >{part.text}</a>
                              ))}
                        </p>
                      )}
                    </li>
                  );
                })}
                {hasMoreResults && (
                  <li className="flex justify-center py-3">
                    <Button ref={moreResultsButton} type="button" variant="outline" onClick={showMoreResults}>
                      {t('action.load_more')}
                    </Button>
                  </li>
                )}
              </ul>
            )}
          </div>
        ) : (hasRecentSearches || hasVisitedSites) ? (
          <div className={hasRecentSearches && hasVisitedSites
            ? 'mx-auto grid w-full max-w-4xl grid-cols-1 items-start gap-6 md:grid-cols-2'
            : 'mx-auto flex w-full max-w-2xl flex-col gap-6'}
          >
            {hasRecentSearches && (
              <section className="min-w-0">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-foreground">{t('title.recent_searches')}</h2>
                  <button
                    type="button"
                    onClick={handleClearRecentSearches}
                    className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                    {t('action.clear_recent_searches')}
                  </button>
                </div>
                <ul className="flex flex-col gap-0.5">
                  {recentSearches.map(query => (
                    <li key={query}>
                      <button
                        type="button"
                        title={query}
                        onClick={() => { setQueryText(query); void submit(query); }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted"
                      >
                        <Search className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
                        <span className="truncate">{query}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {hasVisitedSites && (
              <section className="min-w-0">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-foreground">{t('title.visited_sites')}</h2>
                  <button
                    type="button"
                    onClick={handleClearLanguageHistory}
                    className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                    {t('action.clear')}
                  </button>
                </div>
                <ul ref={homeHistoryList} className="flex max-h-96 flex-col gap-0.5 overflow-y-auto">
                  {visitedSites.map(site => (
                    <li key={site.url} data-visited-url={site.url}>
                      <button
                        type="button"
                        title={site.url}
                        onClick={() => void handleLoad(site.url)}
                        className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted"
                      >
                        <span className="relative mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center">
                          <Globe className="h-4 w-4 text-muted-foreground/60" />
                          {faviconUrl(site.url) && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={faviconUrl(site.url)}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="absolute inset-0 h-4 w-4 rounded-sm"
                              onError={e => { e.currentTarget.style.display = 'none'; }}
                            />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-foreground">{site.title}</span>
                          {showTranslation && titleTranslations[site.title] && (
                            <span className="block truncate text-xs text-primary/80 dark:text-highlight-foreground dark:opacity-80">
                              {titleTranslations[site.title]}
                            </span>
                          )}
                          {site.visitedAt > 0 && (
                            <span className="block truncate text-xs text-muted-foreground">
                              {formatVisitDate(site.visitedAt, l1.code)}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        ) : null}
      </div>

      {imageDialog}
      <VisitedSitesDialog
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        sites={visitedSites}
        languageLabel={t(`lang.${l2.code}`)}
        dateLocale={l1.code}
        showTranslation={showTranslation}
        titleTranslations={titleTranslations}
          onVisibleUrls={onHistoryVisible}
        totalHistoryLanguages={historyLanguageTotal}
        onLoad={(siteUrl) => { void handleLoad(siteUrl); }}
        onRename={handleRename}
        onDelete={handleDelete}
        onClearLanguage={handleClearLanguageHistory}
        onClearAll={handleClearAllHistory}
      />
    </>
  );
}
