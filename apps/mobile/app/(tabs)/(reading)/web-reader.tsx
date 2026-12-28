import { useStudySurface } from '@/lib/study-time';
import {useTranslationViewport,useMeasuredTranslationRows} from '@/components/TranslationDemandViewport';
import { useLayoutEffect } from 'react';
import { useTranslationAccess } from '@/hooks/use-translation-access';
import { makeMobileSource } from '@/lib/saved-source-navigation';
import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  View, Text, ScrollView, ActivityIndicator, Image, Linking, Animated, Modal, useWindowDimensions, TextInput, AccessibilityInfo, Easing, I18nManager,
} from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { Button, buttonTextClass } from '@/components/ui/button';
import { SearchBar } from '@/components/ui/search-bar';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { isOfflineModeError } from '@/lib/offline-mode';
import { useEpubPagination } from '@/hooks/use-epub-pagination';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { readerInput, readerResultHelpParts, searchReader, type ReaderResult } from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { extractTitle } from '@/lib/html-to-markdown';
import { fetchReaderPage, readerPageMarkdown, readerErrorKey, ReaderResultChecks, type ReaderAvailability, getAppsSrcUrl, type ReaderNavigationItem } from '@langplayer/shared';
import { PaginatedReader } from '@/components/reader/PaginatedReader';
import { ReaderAskAiSheet } from '@/components/reader/ReaderAskAiSheet';
import { READER_ASK_AI_TEXT_PRESETS, translateTexts, type ReaderAiContent } from '@langplayer/utils';
import { useReaderTocSearch, ReaderTocSearchOverlays } from '@/components/reader/reader-toc-search';
import { VisitedSitesDialog } from '@/components/reader/VisitedSitesDialog';
import { saveUrlAnchor, getUrlAnchor } from '@/lib/reader-storage';
import { log as appLog, logerr } from '@/lib/logger';import {
  clearAllVisitedSites,
  clearVisitedSites,
  languagesWithVisitedSites,
  loadVisitedSites,
  loadRecentReaderSearches,
  recordVisit,
  rememberReaderSearch,
  removeVisitedSite,
  renameVisitedSite,
  clearRecentReaderSearches,
  type VisitedSite,
} from '@/lib/reader-history';
import { ChevronRight, Globe, PanelTopOpen, Search, X } from 'lucide-react-native';
import { PageContainer } from '@/components/layout/PageContainer';
import { Header } from '@/components/layout/Header';
import { ReaderChromeProvider, useReaderChrome } from '@/contexts/ReaderChromeContext';
import { OfflineFeatureNotice } from '@/components/OfflineFeatureNotice';
import { ICON_MUTED } from '@/lib/theme-colors';
import { CONTENT_CONTAINER_WIDTH, READER_DEFAULT_LEADING, readerLeadingPx } from '@/lib/reader-layout';
import { isReaderTapSuppressed } from '@/lib/reader-tap-guard';
import { ReaderImageActionContext, type ReaderImageTarget } from '@/contexts/ReaderImageActionContext';

const log = appLog;

/**
 * The site's own favicon for a URL's host — mirrors the web reader suggestion
 * cards. Google's `s2/favicons` service is blocked in mainland China, so it
 * showed nothing there (ADR-0046); a site without a root favicon renders no
 * icon, as before.
 */
function faviconUrl(url: string): string {
  try {
    const host = new URL(url).hostname;
    return host ? `https://${host}/favicon.ico` : '';
  } catch {
    return '';
  }
}

export default function WebReaderScreen() {
  const { ownerId, fetcher } = useTranslationAccess('ui-label');
  const { l1Lang, l2Lang } = useLanguage();
  const { display, updateDisplay, tokenizedText, getL2, updateL2 } = useSettingsContext();
  const t = useT();
  // Translation lines are PER-L2 (`l2[code].display.translation`).
  const showTranslation = !!ownerId && getL2(l2Lang.code).display.translation;
  // SPEC-146: the dashboard's empty Web Reader widget and its search chips
  // deep-link here with `?q=<query>` (run the search) and `?focus=1` (put the
  // cursor in the URL/search field), mirroring the web reader page.
  const { url: urlParam, q: queryParam, focus: focusParam } = useLocalSearchParams<{
    url?: string;
    q?: string;
    focus?: string;
  }>();
  const searchInputRef = useRef<TextInput>(null);
  const initialQueryHandledRef = useRef(false);
  // Reader translation goes side-by-side from md (>=768px) — portrait iPads —
  // while the outer sidebar layout still switches at the wider breakpoint.
  const { isMd } = useResponsive();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { setImmersed } = useReaderChrome();

  const [loadedSourceUrl,setLoadedSourceUrl]=useState<string>('');
  const [url, setUrl] = useState(
    typeof urlParam === 'string' ? urlParam : '',
  );
  // Separate search/URL field text from the loaded article URL so returning
  // home after reading preserves the query and results (web parity).
  const [queryText, setQueryText] = useState(
    typeof urlParam === 'string' ? urlParam : '',
  );
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [navigation, setNavigation] = useState<ReaderNavigationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null);
  const [initialAnchor, setInitialAnchor] = useState<string | null>(null);
  const [chromeVisible, setChromeVisible] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [titleTranslations, setTitleTranslations] = useState<Record<string, string>>({});
  const [imageAction, setImageAction] = useState<ReaderImageTarget | null>(null);
  const requestedTitleTranslationsRef = useRef(new Set<string>());
  const [historyOpen, setHistoryOpen] = useState(false);
  const [visibleHistoryTitles,setVisibleHistoryTitles]=useState<string[]>([]);
  const reportHistoryTitles=useCallback((titles:string[])=>setVisibleHistoryTitles(prev=>JSON.stringify(prev)===JSON.stringify(titles)?prev:titles),[]);
  const [historyLanguageTotal, setHistoryLanguageTotal] = useState(0);
  /** Reader's current global block (for the TOC active-entry highlight). */
  const [currentBlockIndex, setCurrentBlockIndex] = useState<number | null>(null);
  /** Visited-sites history (SPEC-049 §10.3) — shown in the sidebar (web parity). */
  const language = l2Lang.code;
  const [history, setHistory] = useState<{ language: string; sites: VisitedSite[] } | null>(null);
  const visitedSites = history?.language === language ? history.sites : [];
  const historyRequest = useRef(0);
  const refreshHistoryLanguageTotal = useCallback(async () => {
    try {
      setHistoryLanguageTotal((await languagesWithVisitedSites()).length);
    } catch {
      setHistoryLanguageTotal(0);
    }
  }, []);
  const showHistory = useCallback(async (request: Promise<VisitedSite[]>) => {
    const version = ++historyRequest.current;
    const sites = await request;
    if (version === historyRequest.current) {
      setHistory({ language, sites });
      void refreshHistoryLanguageTotal();
    }
  }, [language, refreshHistoryLanguageTotal]);
  /** Reader "Ask AI" summary chat. */
  const [askAiOpen, setAskAiOpen] = useState(false);
  const [currentPageText, setCurrentPageText] = useState('');

  // Load visited-sites history on mount and when L2 changes.
  useEffect(() => {
    void showHistory(loadVisitedSites(language));
  }, [language, showHistory]);

  const handleAnchorChange = useCallback((anchor: string) => {
    saveUrlAnchor(url || title, anchor);
  }, [url, title]);

  const pagination = useEpubPagination({
    canonicalTranslation: true,
    text,
    l1Code: l1Lang.code,
    l2Code: l2Lang.code,
    showTranslation,
    translationSplit: display.translationSplit,
    resetKey: title || null,
    initialAnchor,
    onAnchorChange: handleAnchorChange,
    onBlockChange: setCurrentBlockIndex,
    // Lazy (estimated) pagination — the first page renders after measuring a
    // small window of blocks instead of the whole document (the old all-at-
    // once measure kept the spinner up for the entire page on long articles;
    // the EPUB reader already works this way). Page count becomes an estimate.
    estimate: true,
  });

  const tocSearch = useReaderTocSearch({
    blocks: pagination.blocks,
    navigation,
    goToBlock: pagination.goToBlock,
    currentBlockIndex,
  });

  const requestSeq = useRef(0);
  const readerActive = Boolean(text) || loading;
  useStudySurface('reading',l2Lang.code,!!text&&!loading);
  const [results, setResults] = useState<ReaderResult[] | null>(null);
  const [availability, setAvailability] = useState<ReadonlyMap<string, ReaderAvailability>>(() => new Map());
  const [resultChecks] = useState(() => new ReaderResultChecks(PYTHON_API_URL, setAvailability));
  const preparingVisible = !readerActive && (results?.some(item => availability.get(item.url) === 'checking') ?? false);
  const preparingOpacity = useRef(new Animated.Value(1)).current;
  const [reduceMotion, setReduceMotion] = useState(true);
  useEffect(() => {
    let active = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (active) setReduceMotion(value);
    }).catch(() => { /* keep motion off if preference is unavailable */ });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  useEffect(() => {
    if (!preparingVisible || reduceMotion) return;
    const tween = (toValue: number) => Animated.timing(preparingOpacity, {
      toValue, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: true,
      isInteraction: false,
    });
    const animation = Animated.loop(Animated.sequence([tween(0.58), tween(1)]));
    animation.start();
    return () => {
      animation.stop();
      preparingOpacity.setValue(1);
    };
  }, [preparingVisible, reduceMotion, preparingOpacity]);
  useEffect(() => () => resultChecks.reset(false), [resultChecks]);
  const resultLayouts = useRef(new Map<string, { y: number; height: number }>());
  const resultGroupY = useRef(0);
  const resultScroll = useRef({ y: 0, height: 0 });
  const reportVisibleResults = useCallback(() => {
    const { y, height } = resultScroll.current;
    const visible: string[] = [];
    if (height > 0) {
      for (const [url, layout] of resultLayouts.current) {
        const top = resultGroupY.current + layout.y;
        const overlap = Math.min(y + height, top + layout.height) - Math.max(y, top);
        if (layout.height > 0 && overlap >= layout.height * 0.25) visible.push(url);
      }
    }
    resultChecks.viewport(visible);
  }, [resultChecks]);
  const resetResultLayouts = useCallback(() => {
    resultLayouts.current.clear();
    resultGroupY.current = 0;
    resultScroll.current.y = 0;
  }, []);
  useEffect(() => {
    if (readerActive || results === null) {
      resetResultLayouts();
      resultChecks.viewport([]);
    }
  }, [readerActive, results, resetResultLayouts, resultChecks]);
  const [searching, setSearching] = useState(false);
  const input = readerInput(queryText);
  const titleViewport=useTranslationViewport();
  const titleScrollRef=useCallback((node:ScrollView|null)=>titleViewport.ref(node?.getNativeScrollRef()??null),[titleViewport.ref]);
  const visibleTitleRows=useMeasuredTranslationRows(showTranslation&&!readerActive&&!searching&&!historyOpen,titleViewport.viewport,80,10);
  const titleTexts=useMemo(()=>{
    if(historyOpen)return visibleHistoryTitles;
    if(readerActive||searching)return[];
    const visible=new Set(visibleTitleRows.visible);
    return Array.from(new Set([
      ...(results??[]).filter(item=>visible.has('result:'+item.url)).map(item=>item.title),
      ...visitedSites.filter(item=>visible.has('history:'+item.url)).map(item=>item.title),
    ].filter(Boolean)));
  },[historyOpen,visibleHistoryTitles,readerActive,searching,visibleTitleRows.visible,results,visitedSites]);

  // Immersive reader chrome (same pattern as the mobile EPUB/image readers).
  useFocusEffect(useCallback(() => {
    setImmersed(readerActive);
    return () => setImmersed(false);
  }, [readerActive, setImmersed]));
  useEffect(() => {
    if (!readerActive) setChromeVisible(false);
  }, [readerActive]);
  const topChromeTranslateY = useRef(new Animated.Value(-160)).current;
  useEffect(() => {
    Animated.timing(topChromeTranslateY, {
      toValue: chromeVisible ? 0 : -160,
      duration: 250,
      useNativeDriver: true,
    }).start();
  }, [chromeVisible, topChromeTranslateY]);
  const chromeActionShift = topChromeTranslateY.interpolate({ inputRange: [-160, 0], outputRange: [0, 57] });
  const toggleChrome = useCallback(() => {
    if (isReaderTapSuppressed()) return;
    setChromeVisible(v => !v);
  }, []);
  const closeRightMargin = useMemo(() => Math.max(
    readerLeadingPx(tokenizedText.zoom, tokenizedText.leading ?? READER_DEFAULT_LEADING),
    (windowWidth - CONTENT_CONTAINER_WIDTH) / 2,
  ), [tokenizedText.zoom, tokenizedText.leading, windowWidth]);

  // Recent searches are per L2 and kept in the same storage shape as web.
  useEffect(() => {
    let alive = true;
    void loadRecentReaderSearches(language).then(list => { if (alive) setRecentSearches(list); });
    return () => { alive = false; };
  }, [language]);

  // Lazy L1 translations for result / visited titles when translation is on.
  useLayoutEffect(() => {
    setTitleTranslations({});
    requestedTitleTranslationsRef.current.clear();
  }, [l1Lang.code, l2Lang.code, ownerId]);
  useEffect(() => {
    if (!ownerId || !showTranslation || l1Lang.code === l2Lang.code) return;
    const missing = titleTexts.filter(text => (
      text.trim().length > 0 && !requestedTitleTranslationsRef.current.has(text)
    ));
    if (missing.length === 0) return;
    missing.forEach(text => requestedTitleTranslationsRef.current.add(text));
    const controller = new AbortController();
    let finished = false;
    void translateTexts({
      texts: missing,
      l1: l1Lang.code,
      l2: l2Lang.code,
      apiBaseUrl: PYTHON_API_URL, ownerId, fetcher, signal: controller.signal,
    }).then(translations => {
      if (controller.signal.aborted) return;
      finished = true;
      if (!translations) {
        missing.forEach(text => requestedTitleTranslationsRef.current.delete(text));
        return;
      }
      setTitleTranslations(prev => {
        const next = { ...prev };
        missing.forEach((text, i) => {
          const translated = translations[i]?.trim();
          if (translated && translated !== text) next[text] = translated;
        });
        return next;
      });
    }).catch(() => {
      if (controller.signal.aborted) return;
      missing.forEach(text => requestedTitleTranslationsRef.current.delete(text));
    });
  return () => { controller.abort(); if (!finished) missing.forEach(text => requestedTitleTranslationsRef.current.delete(text)); };
  }, [showTranslation, l1Lang.code, l2Lang.code, titleTexts, ownerId, fetcher]);

  const previousLanguage = useRef(l2Lang.code);
  useEffect(() => {
    if (previousLanguage.current === l2Lang.code) return;
    previousLanguage.current = l2Lang.code;
    resultChecks.reset();
    setResults(null);
    setQueryText('');
    setSearching(false);
    setNavigation([]);
    requestSeq.current++;
    setLoading(false);
  }, [l2Lang.code, resultChecks]);

  const handleLoad = useCallback(async (loadUrl?: string) => {
    const targetUrl = loadUrl || url || queryText;
    if (!targetUrl.trim()) return;
    setSearching(false);
    const seq = ++requestSeq.current;

    // Per-phase timing so a slow load can be attributed: proxy fetch →
    // HTML→markdown → parse → first page (the reader logs its own phases).
    const t0 = Date.now();
    resultChecks.viewport([]);
    setUrl(targetUrl);
    setBlockedUrl(null);
    setChromeVisible(false);
    setLoading(true);
    setError(null);

    try {
      // Fetch + convert through the shared reader pipeline (same as web).
      // The backend returns cleaned markdown (Trafilatura or a hosted reader
      // fallback); an unreadable page throws instead of showing a blank reader
      // (ADR-0052, ADR-0066).
      const page = resultChecks.page(targetUrl) ?? await fetchReaderPage(targetUrl, PYTHON_API_URL);
      if (seq !== requestSeq.current) return;
      setNavigation(page.navigation ?? []);
      const tFetch = Date.now();
      log(`[WebReader] ⏱️ fetch ${tFetch - t0}ms bytes=${page.text.length} format=${page.format} url=${targetUrl}`);
      const md = readerPageMarkdown(page, targetUrl);
      const tConvert = Date.now();
      log(`[WebReader] ⏱️ markdown ${tConvert - tFetch}ms mdChars=${md.length}`);
      // Fall back to the first h1, then the raw URL (same as web). A markdown
      // fallback body has no HTML <title>, so its title comes from the H1.
      const titleMatch = md.match(/^#\s+(.+)$/m);
      const extractedTitle = (page.format === 'html' ? extractTitle(page.text) : null)
        || titleMatch?.[1]?.trim()
        || targetUrl;
      setTitle(extractedTitle);
      setText(md);
      setLoadedSourceUrl(targetUrl);
      setUrl(targetUrl);
      log(`[WebReader] ⏱️ state set ${Date.now() - tConvert}ms — total ${Date.now() - t0}ms (pagination + first render follow)`);
      // Load saved anchor for this URL
      const savedAnchor = await getUrlAnchor(targetUrl);
      if (seq !== requestSeq.current) return;
      setInitialAnchor(savedAnchor);
      // Track the visit (SPEC-049 §10.3)
      void showHistory(recordVisit(language, targetUrl, extractedTitle));
    } catch (e: any) {
      if (seq !== requestSeq.current) return;
      logerr(`WebReader: load failed after ${Date.now() - t0}ms`, {
        url: targetUrl,
        reason: e?.reason,
        status: e?.status,
        error: e,
      }); // non-info-level: caught load failure — stack trace needed
      const key = readerErrorKey(e);
      if (key === 'msg.site_blocks_reading') {
        setBlockedUrl(/^https?:\/\//i.test(targetUrl) ? targetUrl : null);
        setText('');
        setNavigation([]);
      }
      setError(
        isOfflineModeError(e)
          ? t('error.offline_mode_blocked')
          : t(key),
      );
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [url, t, language, showHistory, resultChecks]);

  // Deep links can pass ?url=... (SPEC-069) — load it on mount.
  useEffect(() => {
    if (typeof urlParam === 'string' && urlParam.trim()) {
      handleLoad(urlParam.trim());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Back to the reader home (clear the loaded article) — SPEC-049 §10.4. */
  const handleHome = useCallback(() => {
    requestSeq.current++;
    setUrl('');
    setLoading(false);
    setSearching(false);
    setText('');
    setTitle('');
    setInitialAnchor(null);
    setError(null);
    setChromeVisible(false);
    setImageAction(null);
  }, []);

  /** Open a visited site from the history dialog. */
  const handleLoadSite = useCallback((siteUrl: string) => {
    setHistoryOpen(false);
    void handleLoad(siteUrl);
  }, [handleLoad]);

  const handleRenameSite = useCallback(async (siteUrl: string, newTitle: string) => {
    await showHistory(renameVisitedSite(language, siteUrl, newTitle));
  }, [language, showHistory]);

  const handleDeleteSite = useCallback(async (siteUrl: string) => {
    await showHistory(removeVisitedSite(language, siteUrl));
  }, [language, showHistory]);

  const handleClearLanguageHistory = useCallback(async () => {
    await clearVisitedSites(language);
    setHistory({ language, sites: [] });
    void refreshHistoryLanguageTotal();
  }, [language, refreshHistoryLanguageTotal]);

  const handleClearAllHistory = useCallback(async () => {
    await clearAllVisitedSites();
    setHistory({ language, sites: [] });
    setHistoryLanguageTotal(0);
  }, [language]);

  /** Open a link (possibly relative) inside the web reader itself. */
  const handleOpenLinkInReader = useCallback((href: string) => {
    let resolved = href;
    try {
      resolved = new URL(href, url).href;
    } catch { /* keep raw href */ }
    void handleLoad(resolved);
  }, [handleLoad, url]);

  function editInput(value: string) {
    setQueryText(value);
    if (searching) {
      resultChecks.reset();
      requestSeq.current++;
      setSearching(false);
    }
    if (!value.trim()) {
      resultChecks.reset();
      setResults(null);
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
    const seq = ++requestSeq.current;
    resultChecks.reset();
    resetResultLayouts();
    setSearching(true);
    setError(null);
    setResults(null);
    setText('');
    setTitle('');
    setInitialAnchor(null);
    const response = await searchReader(authenticatedFetch, PYTHON_API_URL, parsed.query, l2Lang.code);
    if (seq !== requestSeq.current) return;
    if (!('error' in response)) {
      await resultChecks.preflight(response.results.map(item => item.url));
      if (seq !== requestSeq.current) return;
    }
    setSearching(false);
    if ('error' in response) {
      setError(t(response.error));
    } else {
      setResults(response.results);
      void rememberReaderSearch(language, parsed.query).then(setRecentSearches);
    }
  }

  // SPEC-146: a `?q=` deep link (dashboard recent-search chip or empty-state
  // suggestion) runs its saved search on arrival; `?focus=1` focuses the field.
  // Runs once per mounted screen so a re-render cannot replay the query.
  const initialParamsHandled = useRef(false);
  useEffect(() => {
    if (initialParamsHandled.current) return;
    if (loading) return;
    const hasUrl = typeof urlParam === 'string' && urlParam.trim().length > 0;
    const hasQuery = typeof queryParam === 'string' && queryParam.trim().length > 0;
    const wantsFocus = focusParam === '1';
    if (!hasUrl && !hasQuery && !wantsFocus) return;
    if (hasUrl) return; // the existing `?url=` effect owns loading the page
    initialParamsHandled.current = true;
    if (wantsFocus) {
      setTimeout(() => searchInputRef.current?.focus(), 150);
      void router.setParams({ focus: undefined } as any);
    }
    if (hasQuery && !initialQueryHandledRef.current) {
      initialQueryHandledRef.current = true;
      setQueryText(queryParam!);
      void submit(queryParam!);
      log(`[LP Mobile] web reader: dashboard query arrived — chars=${queryParam!.length}`);
    }
  }, [urlParam, queryParam, focusParam, loading]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleClearRecentSearches = useCallback(async () => {
    await clearRecentReaderSearches(language);
    setRecentSearches([]);
  }, [language]);

  const visitedDialog = (
    <VisitedSitesDialog
      open={historyOpen}
      onClose={() => setHistoryOpen(false)}
      sites={visitedSites}
      languageLabel={t(`lang.${language}`)}
      totalHistoryLanguages={historyLanguageTotal}
      showTranslation={showTranslation}
      titleTranslations={titleTranslations}
      onVisibleTitles={reportHistoryTitles}
      onLoad={handleLoadSite}
      onRename={handleRenameSite}
      onDelete={handleDeleteSite}
      onClearLanguage={handleClearLanguageHistory}
      onClearAll={handleClearAllHistory}
    />
  );
  const tocOverlays = (
    <ReaderTocSearchOverlays
      headings={tocSearch.headings}
      siteNavigation={tocSearch.navigation}
      onOpenExternal={handleOpenLinkInReader}
      tocOpen={tocSearch.tocOpen}
      onTocClose={() => tocSearch.setTocOpen(false)}
      onTocSelect={tocSearch.handleTocSelect}
      searchOpen={tocSearch.searchOpen}
      onSearchClose={() => tocSearch.setSearchOpen(false)}
      onSearchSelect={tocSearch.handleSearchSelect}
      blocks={pagination.blocks}
      activeIndex={currentBlockIndex}
      searchQuery={tocSearch.searchQuery}
      searchNonce={tocSearch.searchNonce}
    />
  );
  const askAiSheet = (
    <ReaderAskAiSheet
      open={askAiOpen}
      onClose={() => setAskAiOpen(false)}
      title={title || t('title.web_reader')}
      presets={READER_ASK_AI_TEXT_PRESETS}
      storageKey={url ? `lp-ask-ai:web:${url}` : undefined}
      content={{
        text,
        page: currentPageText,
        chapter: null,
        bookUpToChapter: null,
      } satisfies ReaderAiContent}
      onQuotePress={tocSearch.openSearchFor}
    />
  );
  const hasRecentSearches = recentSearches.length > 0;
  const hasVisitedSites = visitedSites.length > 0;
  const translationClass = 'text-primary/80 dark:text-highlight-foreground dark:opacity-80';

  if (readerActive) {
    return (
      <View className="flex-1 bg-background">
        <View className="flex-1">
          {text && pagination.blocks ? (
            <ReaderImageActionContext.Provider value={setImageAction}>
              <PaginatedReader
              blocks={pagination.blocks}
              visibleBlocks={pagination.visibleBlocks}
              nextPageFirstSentences={pagination.nextPageFirstSentences}
              page={pagination.page}
              totalPages={pagination.totalPages}
              hasMeasured={pagination.hasMeasured}
              loadingTokens={pagination.loadingTokens}
              tokenCache={pagination.tokenCache}
              blockTranslations={pagination.blockTranslations}
              isTranslating={pagination.isTranslating}
              prevPage={pagination.prevPage}
              nextPage={pagination.nextPage}
              goToPage={pagination.goToPage}
              handleMeasureBlock={pagination.handleMeasureBlock}
              onVisibleBlocksChange={pagination.onVisibleBlocksChange}
              contentWidth={pagination.contentWidth}
              onViewportLayout={pagination.handleViewportLayout}
              measuredWindow={pagination.measuredWindow}
              measureStart={pagination.measureStart}
              measureEnd={pagination.measureEnd}
              measureNonce={pagination.measureNonce}
              flipping={pagination.flipping}
              measuring={pagination.measuring}
              l2Code={l2Lang.code}
              l1Code={l1Lang.code}
              showTranslation={showTranslation}
              onToggleTranslation={() => updateL2(l2Lang.code, {
                display: { ...getL2(l2Lang.code).display, translation: !showTranslation },
              })}
              showTextActions
              translationSideBySide={isMd}
              selectionDictionary
              onOpenLink={handleOpenLinkInReader}
              onOpenToc={tocSearch.openToc}
              tocDisabled={!tocSearch.hasToc}
              onOpenSearch={tocSearch.openSearch}
              onOpenHistory={() => setHistoryOpen(true)}
              readerUrl={url}
              onOpenAskAi={() => setAskAiOpen(true)}
              onPageTextChange={setCurrentPageText}
              highlight={tocSearch.highlight}
              ctx={{ readerKind: 'web', textTitle: title || t('title.web_reader'), source:makeMobileSource(title || t('title.web_reader'),{kind:'web',url:loadedSourceUrl}) }}
              t={t}
              immersive
              immersiveReserve={{ top: insets.top + 112, bottom: 59 + insets.bottom }}
              chromeVisible={chromeVisible}
              onToggleChrome={toggleChrome}
              topOverlay={(
                <Text className="max-w-[85%] text-xs text-muted-foreground" numberOfLines={1}>
                  {title || t('title.web_reader')}
                </Text>
              )}
              pageInfoOverlay={(page, total) => (
                <Text className="text-xs text-muted-foreground">
                  {page}{total > 0 ? ` / ${total}` : ''}
                </Text>
              )}
              />
            </ReaderImageActionContext.Provider>
          ) : (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator size="large" color={ICON_MUTED} />
            </View>
          )}
        </View>

        <Animated.View
          pointerEvents={chromeVisible ? 'auto' : 'none'}
          accessibilityElementsHidden={!chromeVisible}
          importantForAccessibility={chromeVisible ? 'auto' : 'no-hide-descendants'}
          className="absolute inset-x-0 top-0 z-30"
          style={{ transform: [{ translateY: topChromeTranslateY }] }}
        >
          <ReaderChromeProvider immersed={false}>
            <Header />
          </ReaderChromeProvider>
        </Animated.View>

        <Animated.View
          className="absolute z-40 flex-row items-center gap-2"
          style={{ top: insets.top + (57 - 36) / 2, right: closeRightMargin, transform: [{ translateY: chromeActionShift }] }}
        >
          <Button
            onPress={toggleChrome}
            variant="outline"
            size="sm"
            accessibilityRole="button"
            accessibilityState={{ expanded: chromeVisible }}
            accessibilityLabel={t(chromeVisible ? 'action.hide_toolbars' : 'action.show_toolbars')}
          >
            <PanelTopOpen size={14} color={ICON_MUTED} />
            {isMd && <Text className={buttonTextClass('outline')}>{t(chromeVisible ? 'action.hide_toolbars' : 'action.show_toolbars')}</Text>}
          </Button>
          <Button
            onPress={handleHome}
            variant="outline"
            size="sm"
            accessibilityRole="button"
            accessibilityLabel={t('action.close')}
          >
            <X size={14} color={ICON_MUTED} />
            {isMd && <Text className={buttonTextClass('outline')}>{t('action.close')}</Text>}
          </Button>
        </Animated.View>

        {imageAction && (
          <Modal
            visible
            transparent
            animationType="fade"
            onRequestClose={() => setImageAction(null)}
          >
            <View className="flex-1 items-center justify-center bg-black/40 px-6">
              <View className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-card p-4 shadow-lg">
                <View className="mb-3 flex-row items-center justify-between gap-2">
                  <Text className="text-base font-semibold text-foreground">{t('title.images')}</Text>
                  <Pressable
                    onPress={() => setImageAction(null)}
                    className="rounded p-1 active:bg-muted"
                    accessibilityRole="button"
                    accessibilityLabel={t('action.close')}
                  >
                    <X size={18} color={ICON_MUTED} />
                  </Pressable>
                </View>
                <View className="max-h-[45vh] items-center overflow-hidden rounded-lg border border-border bg-muted/30">
                  <Image
                    source={{ uri: imageAction.uri }}
                    style={{ width: '100%', height: 260 }}
                    resizeMode="contain"
                  />
                </View>
                <View className="mt-4 flex-row flex-wrap gap-2">
                  {imageAction.link && (
                    <Button
                      onPress={() => {
                        const link = imageAction.link;
                        setImageAction(null);
                        if (!link) return;
                        let target = link;
                        try { target = new URL(link, url).href; } catch { /* keep raw */ }
                        if (/^https?:\/\//i.test(target)) void handleLoad(target);
                      }}
                      variant="default"
                      size="sm"
                    >
                      <Text className={buttonTextClass('default')}>{t('action.follow_link')}</Text>
                    </Button>
                  )}
                  <Button
                    onPress={() => {
                      const imageUrl = imageAction.uri;
                      setImageAction(null);
                      router.push(`/image-reader?url=${encodeURIComponent(imageUrl)}` as any);
                    }}
                    variant={imageAction.link ? 'outline' : 'default'}
                    size="sm"
                  >
                    <Text className={imageAction.link ? buttonTextClass('outline') : buttonTextClass('default')}>
                      {t('action.open_in_image_reader')}
                    </Text>
                  </Button>
                </View>
              </View>
            </View>
          </Modal>
        )}
        {visitedDialog}
        {tocOverlays}
        {askAiSheet}
      </View>
    );
  }

  return (
    <PageContainer maxWidth="7xl">
      <OfflineFeatureNotice />
      <View className="flex-1 pt-2">
        <View className="px-4 pb-3 pt-5">
          <Text className="text-center text-2xl font-bold text-foreground">
            {t('title.web_reader')}
          </Text>
        </View>

        <View className="mb-4 px-4">
          <View className="flex-row gap-2">
            <SearchBar
              ref={searchInputRef}
              className="flex-1"
              value={queryText}
              onChangeText={editInput}
              placeholder={t('placeholder.paste_url', { l2: t(`lang.${l2Lang.code}`) })}
              onSubmit={() => void submit()}
              inputProps={{
                keyboardType: 'default',
                returnKeyType: input.kind === 'url' ? 'go' : 'search',
              }}
            />
            <Button
              onPress={() => void submit()}
              disabled={!queryText.trim() || loading || searching}
              variant="default"
            >
              {loading || searching ? (
                <ActivityIndicator size="small" color={ICON_MUTED} />
              ) : (
                <Text className={buttonTextClass('default')}>
                  {t(input.kind === 'url' ? 'action.load' : 'action.search')}
                </Text>
              )}
            </Button>
          </View>
        </View>

        {error && (
          <View className="mx-4 mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 dark:border-red-800 dark:bg-red-950">
            <Text accessibilityRole="alert" className="text-sm text-red-700 dark:text-red-300">{error}</Text>
            {blockedUrl && error === t('msg.site_blocks_reading') && (
              <Pressable
                accessibilityRole="link"
                className="mt-1 self-start py-2"
                onPress={() => void Linking.openURL(blockedUrl).catch((cause) => {
                  log('[LP Mobile] Web Reader could not open original page', cause);
                })}
              >
                <Text className="text-sm font-medium text-red-700 underline dark:text-red-300">
                  {t('action.open_in_browser')}
                </Text>
              </Pressable>
            )}
          </View>
        )}

        <ScrollView
          ref={titleScrollRef}
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={100}
          onLayout={event => {
            titleViewport.invalidate();
            resultScroll.current.height = event.nativeEvent.layout.height;
            reportVisibleResults();
          }}
          onScroll={event => {
            titleViewport.invalidate();
            resultScroll.current = { y: event.nativeEvent.contentOffset.y, height: event.nativeEvent.layoutMeasurement.height };
            reportVisibleResults();
          }}
        >
          <View className="px-4 pb-6">
            <View className="rounded-xl border border-border bg-card p-4">
              <Text className="text-sm leading-6 text-muted-foreground">
                {t('promo.webreader_extension_cta').split(/<\/?ext>/).map((part, index) => index === 1 ? (
                  <Text
                    key={index}
                    accessibilityRole="link"
                    className="font-medium text-primary underline"
                    onPress={() => void Linking.openURL(getAppsSrcUrl('mobile-about', 'extension'))}
                  >
                    {part}
                  </Text>
                ) : part)}
              </Text>
            </View>

            {searching ? (
              <ActivityIndicator className="my-8" color={ICON_MUTED} />
            ) : results !== null ? (
              <View className="mt-4" onLayout={event => {
                resultGroupY.current = event.nativeEvent.layout.y;
                reportVisibleResults();
              }}>
                {!results.length ? (
                  <Text className="py-8 text-center text-muted-foreground">{t('msg.no_results')}</Text>
                ) : results.map(item => {
                  const alreadyVisited = visitedSites.some(site => site.url === item.url);
                  const state = availability.get(item.url);
                  const failed = state === 'unavailable';
                  const checking = state === 'checking';
                  const canRead = !failed && !checking;
                  return (
                    <View
                      key={item.url}
                      {...visibleTitleRows.rowProps('result:'+item.url)}
                      className="mb-3 rounded-xl border border-border bg-card"
                      onLayout={event => {
                        visibleTitleRows.rowProps('result:'+item.url).onLayout();
                        const { y, height } = event.nativeEvent.layout;
                        resultLayouts.current.set(item.url, { y, height });
                        reportVisibleResults();
                      }}
                    >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ disabled: !canRead }}
                      disabled={!canRead}
                      onPress={() => { if (canRead) void handleLoad(item.url); }}
                      className={`gap-2 rounded-xl p-4 ${canRead ? 'active:bg-muted' : ''}`}
                    >
                      <View className="flex-row items-center gap-3">
                      <View className="min-w-0 flex-1">
                        <View className="flex-row items-center gap-2">
                          <ResultImage uri={item.icon || faviconUrl(item.url)} />
                          <Text className="shrink text-xs text-muted-foreground" numberOfLines={1}>{item.site}</Text>
                          {alreadyVisited && <Text className="shrink-0 rounded border border-border px-1.5 py-0.5 text-xs text-muted-foreground">{t('msg.reader_result_visited')}</Text>}
                        </View>
                        <Text className={`mt-1.5 text-lg font-semibold ${failed ? 'text-muted-foreground' : 'text-foreground'}`} numberOfLines={2}>{item.title}</Text>
                        {showTranslation && titleTranslations[item.title] && (
                          <Text className={`mt-0.5 text-sm leading-snug ${canRead ? translationClass : 'text-muted-foreground'}`} numberOfLines={2}>
                            {titleTranslations[item.title]}
                          </Text>
                        )}
                        {!!item.snippet && <Text className="mt-1 text-sm leading-5 text-muted-foreground" numberOfLines={3}>{item.snippet}</Text>}
                      </View>
                      {!!item.thumbnail && (
                        <View className={failed ? 'opacity-60' : undefined}>
                          <ResultImage uri={item.thumbnail} thumbnail />
                        </View>
                      )}
                      </View>
                      {canRead && (
                        <View className="min-h-6 flex-row items-center gap-1 self-end">
                          <Text className="text-sm font-semibold text-primary dark:text-highlight-foreground">{t('action.read')}</Text>
                          <ChevronRight size={16} color={ICON_MUTED} style={I18nManager.isRTL ? { transform: [{ rotate: '180deg' }] } : undefined} />
                        </View>
                      )}
                    </Pressable>
                    {checking && (
                      <View className="items-start px-4 pb-3">
                        <View className="flex-row items-center gap-2 rounded bg-muted px-2 py-1">
                          <Animated.View
                            className="size-1.5 rounded-full bg-primary"
                            style={{ opacity: preparingOpacity }}
                          />
                          <Text className="text-xs text-muted-foreground">{t('msg.reader_result_preparing')}</Text>
                        </View>
                      </View>
                    )}
                    {failed && (
                      <Text className="px-4 pb-4 text-sm leading-5 text-muted-foreground">
                        {readerResultHelpParts(t('msg.reader_result_unavailable_help')).map((part, index) => part.kind === 'text'
                          ? part.text
                          : (
                              <Text
                                key={index}
                                accessibilityRole="link"
                                className="font-medium text-foreground underline"
                                onPress={() => void Linking.openURL(part.kind === 'browser' ? item.url : getAppsSrcUrl('mobile-about', 'extension')).catch((cause) => {
                                  log('[LP Mobile] Web Reader could not open help link', cause);
                                })}
                              >{part.text}</Text>
                            ))}
                      </Text>
                    )}
                    </View>
                  );
                })}
              </View>
            ) : (hasRecentSearches || hasVisitedSites) ? (
              <View className={hasRecentSearches && hasVisitedSites && isMd
                ? 'mt-6 flex-row items-start gap-4'
                : 'mt-6 flex-col gap-4'}
              >
                {hasRecentSearches && (
                  <View className={hasRecentSearches && hasVisitedSites && isMd ? 'min-w-0 flex-1' : 'min-w-0'}>
                    <View className="mb-2 flex-row items-center justify-between gap-2">
                      <Text className="text-sm font-semibold text-foreground">{t('title.recent_searches')}</Text>
                      <Pressable
                        onPress={() => void handleClearRecentSearches()}
                        className="flex-row items-center gap-1 px-1 py-0.5 active:bg-muted"
                        accessibilityRole="button"
                        accessibilityLabel={t('action.clear_recent_searches')}
                      >
                        <X size={14} color={ICON_MUTED} />
                        <Text className="text-xs text-muted-foreground">{t('action.clear_recent_searches')}</Text>
                      </Pressable>
                    </View>
                    {recentSearches.map(query => (
                      <Pressable
                        key={query}
                        onPress={() => { setQueryText(query); void submit(query); }}
                        className="flex-row items-center gap-2 rounded-md px-2 py-1.5 active:bg-muted"
                        accessibilityRole="button"
                      >
                        <Search size={16} color={ICON_MUTED} />
                        <Text className="flex-1 text-sm text-foreground" numberOfLines={1}>{query}</Text>
                      </Pressable>
                    ))}
                  </View>
                )}
                {hasVisitedSites && (
                  <View className={hasRecentSearches && hasVisitedSites && isMd ? 'min-w-0 flex-1' : 'min-w-0'}>
                    <View className="mb-2 flex-row items-center justify-between gap-2">
                      <Text className="text-sm font-semibold text-foreground">{t('title.visited_sites')}</Text>
                      <Pressable
                        onPress={() => void handleClearLanguageHistory()}
                        className="flex-row items-center gap-1 px-1 py-0.5 active:bg-muted"
                        accessibilityRole="button"
                        accessibilityLabel={t('action.clear')}
                      >
                        <X size={14} color={ICON_MUTED} />
                        <Text className="text-xs text-muted-foreground">{t('action.clear')}</Text>
                      </Pressable>
                    </View>
                    {visitedSites.map(site => (
                      <Pressable
                        key={site.url}
                        {...visibleTitleRows.rowProps('history:'+site.url)}
                        onPress={() => void handleLoad(site.url)}
                        className="flex-row items-start gap-2 rounded-md px-2 py-1.5 active:bg-muted"
                        accessibilityRole="button"
                      >
                        <View className="mt-0.5">
                          <ResultImage uri={faviconUrl(site.url)} />
                        </View>
                        <View className="min-w-0 flex-1">
                          <Text className="text-sm text-foreground" numberOfLines={1}>{site.title}</Text>
                          {showTranslation && titleTranslations[site.title] && (
                            <Text className={`text-xs ${translationClass}`} numberOfLines={1}>
                              {titleTranslations[site.title]}
                            </Text>
                          )}
                          {site.visitedAt > 0 && (
                            <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                              {new Date(site.visitedAt).toLocaleDateString(l1Lang.code, { year: 'numeric', month: 'short', day: 'numeric' })}
                            </Text>
                          )}
                        </View>
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>
            ) : null}
          </View>
        </ScrollView>
      </View>

      {visitedDialog}
      {tocOverlays}
      {askAiSheet}
    </PageContainer>
  );
}

function ResultImage({ uri, thumbnail }: { uri: string; thumbnail?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed || !uri) return null;
  return <Image source={{ uri }} onError={() => setFailed(true)}
    style={thumbnail ? { width: 84, height: 84, borderRadius: 8 } : { width: 16, height: 16, borderRadius: 3 }} />;
}
