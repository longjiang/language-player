import { useState, useCallback, useEffect, useRef } from 'react';
import {
  View, Text, ScrollView, ActivityIndicator, Image, Linking,
} from 'react-native';
import { Pressable } from '@/components/ui/pressable';
import { Button, buttonTextClass } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLocalSearchParams } from 'expo-router';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSettingsContext } from '@/contexts/SettingsContext';
import { useT } from '@/hooks/use-t';
import { useResponsive } from '@/hooks/use-responsive';
import { isOfflineModeError } from '@/lib/offline-mode';
import { useEpubPagination } from '@/hooks/use-epub-pagination';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { readerInput, searchReader, type ReaderResult } from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { extractTitle } from '@/lib/html-to-markdown';
import { fetchReaderPage, readerPageMarkdown, readerErrorKey, getAppsSrcUrl, type ReaderNavigationItem } from '@langplayer/shared';
import { PaginatedReader } from '@/components/reader/PaginatedReader';
import { ReaderAskAiSheet } from '@/components/reader/ReaderAskAiSheet';
import { READER_ASK_AI_TEXT_PRESETS, type ReaderAiContent } from '@langplayer/utils';
import { useReaderTocSearch, ReaderTocSearchOverlays } from '@/components/reader/reader-toc-search';
import { VisitedSitesDialog } from '@/components/reader/VisitedSitesDialog';
import { saveUrlAnchor, getUrlAnchor } from '@/lib/reader-storage';
import { log as appLog, logerr } from '@/lib/logger';import {
  clearAllVisitedSites,
  clearVisitedSites,
  languagesWithVisitedSites,
  loadVisitedSites,
  recordVisit,
  removeVisitedSite,
  renameVisitedSite,
  type VisitedSite,
} from '@/lib/reader-history';
import { Globe, Home } from 'lucide-react-native';
import { PageContainer } from '@/components/layout/PageContainer';
import { OfflineFeatureNotice } from '@/components/OfflineFeatureNotice';
import { ICON_MUTED } from '@/lib/theme-colors';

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
  const { l1Lang, l2Lang } = useLanguage();
  const { display, updateDisplay, getL2, updateL2 } = useSettingsContext();
  const t = useT();
  // Translation lines are PER-L2 (`l2[code].display.translation`).
  const showTranslation = getL2(l2Lang.code).display.translation;
  const { url: urlParam } = useLocalSearchParams<{ url?: string }>();
  // Reader translation goes side-by-side from md (>=768px) — portrait iPads —
  // while the outer sidebar layout still switches at the wider breakpoint.
  const { isMd } = useResponsive();

  const [url, setUrl] = useState(
    typeof urlParam === 'string' ? urlParam : '',
  );
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [navigation, setNavigation] = useState<ReaderNavigationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [initialAnchor, setInitialAnchor] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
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
  const [results, setResults] = useState<ReaderResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const input = readerInput(url);

  const previousLanguage = useRef(l2Lang.code);
  useEffect(() => {
    if (previousLanguage.current === l2Lang.code) return;
    previousLanguage.current = l2Lang.code;
    setResults(null);
    setSearching(false);
    setNavigation([]);
    requestSeq.current++;
    setLoading(false);
  }, [l2Lang.code]);

  const handleLoad = useCallback(async (loadUrl?: string) => {
    const targetUrl = loadUrl || url;
    if (!targetUrl.trim()) return;
    setSearching(false);
    const seq = ++requestSeq.current;

    // Per-phase timing so a slow load can be attributed: proxy fetch →
    // HTML→markdown → parse → first page (the reader logs its own phases).
    const t0 = Date.now();
    setLoading(true);
    setError(null);

    try {
      // Fetch + convert through the shared reader pipeline (same as web).
      // The backend returns cleaned markdown (Trafilatura or a hosted reader
      // fallback); an unreadable page throws instead of showing a blank reader
      // (ADR-0052, ADR-0066).
      const page = await fetchReaderPage(targetUrl, PYTHON_API_URL);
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
      setError(
        isOfflineModeError(e)
          ? t('error.offline_mode_blocked')
          : t(readerErrorKey(e)),
      );
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [url, t, language, showHistory]);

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
    setResults(null);
    setUrl('');
    setLoading(false);
    setSearching(false);
    setText('');
    setTitle('');
    setError(null);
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
    setUrl(value);
    if (searching) {
      requestSeq.current++;
      setSearching(false);
    }
    setError(null);
  }

  async function submit() {
    if (loading || searching || input.kind === 'empty') return;
    if (input.kind === 'url') return handleLoad(input.url);
    if (input.kind === 'invalid') {
      setError(t('msg.failed_to_load_url'));
      return;
    }
    const seq = ++requestSeq.current;
    setSearching(true);
    setError(null);
    setResults(null);
    setText('');
    setTitle('');
    setInitialAnchor(null);
    const response = await searchReader(authenticatedFetch, PYTHON_API_URL, input.query, l2Lang.code);
    if (seq !== requestSeq.current) return;
    setSearching(false);
    if ('error' in response) setError(t(response.error));
    else setResults(response.results);
  }

  return (
    <PageContainer maxWidth="7xl">
      <OfflineFeatureNotice />
      <View className="flex-1 pt-2">
        {/* Left column: the fixed header + URL bar sit at the top and the
            reader owns the rest of the height. The reader panel must be a flex
            child of a BOUNDED container: while it sat inside a page-level
            ScrollView its `flex-1` had nothing to fill, so a short article
            collapsed the panel to its own content height and left a dead strip
            below the page bar (web parity: apps/web's web-reader is a
            full-height flex column whose reader panel is `flex-1 min-h-0`). */}
        <View className="flex-1 flex-col">
          {/* ── Header ── */}
          <View className="px-4 pt-5 pb-3 flex-row items-center gap-3">
            <Globe size={24} color={ICON_MUTED} />
            <View className="flex-1 min-w-0">
              <Text className="text-xl font-bold text-foreground" numberOfLines={1}>
                {title || t('title.web_reader')}
              </Text>
            </View>
            {(!!title || results !== null) && (
              <Button
                onPress={handleHome}
                variant="ghost"
                size="icon"
                accessibilityLabel={t('title.web_reader')}
              >
                <Home size={18} color={ICON_MUTED} />
              </Button>
            )}
          </View>

          {/* ── URL input ── */}
          <View className="px-4 mb-4">
            <View className="flex-row gap-2">
              <Input
                className="flex-1"
                value={url}
                onChangeText={editInput}
                placeholder={t('placeholder.paste_url', { l2: t(`lang.${l2Lang.code}`) })}
                placeholderTextColor={ICON_MUTED}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="default"
                returnKeyType={input.kind === 'url' ? 'go' : 'search'}
                onSubmitEditing={() => void submit()}
              />
              <Button
                onPress={() => void submit()}
                disabled={!url.trim() || loading || searching}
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

          {/* ── Error ── */}
          {error && (
            <View className="mx-4 mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 dark:border-red-800 dark:bg-red-950">
              <Text className="text-sm text-red-700">{error}</Text>
            </View>
          )}

          {/* ── Content: PaginatedReader — fills every remaining pixel of the
              column (page area + page bar), so short pages leave the bar at
              the bottom of the screen instead of floating under the text. ── */}
          {text && pagination.blocks && (
            <View className="flex-1">
              <PaginatedReader
                blocks={pagination.blocks}
                visibleBlocks={pagination.visibleBlocks}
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
                // Report the reader's real page-display area (as the epub /
                // image readers do). The hook paginates to that height — the
                // `windowHeight - 260` fallback can't know how much of the
                // screen the header + URL bar actually take, so the page
                // would be laid out taller than the space it now fills.
                onViewportLayout={pagination.handleViewportLayout}
                // Measuring-window state (as the epub/image readers and the
                // tokenizer card pass it): this reader paginates from an
                // estimate, and the hidden window is what refines those
                // boundaries to an exact page count. Without the window
                // bounds PaginatedReader's defaults (-1/-1) never satisfy its
                // mount condition, so the refine silently never ran.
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
                onOpenAskAi={() => setAskAiOpen(true)}
                onPageTextChange={setCurrentPageText}
                highlight={tocSearch.highlight}
                // Saved words carry the page <title> (web parity:
                // apps/web web-reader passes `title || 'Web Reader'`).
                ctx={{ readerKind: 'web', textTitle: title || t('title.web_reader') }}
                t={t}
              />
            </View>
          )}

          {/* ── Loading state: spinner only until the first content is
              ready (with lazy pagination the estimated first page renders
              as soon as a small block window is measured) ── */}
          {loading && !text && (
            <View className="flex-1 items-center justify-center py-16">
              <ActivityIndicator size="large" color={ICON_MUTED} />
            </View>
          )}

          {!text && !loading && (
            <ScrollView className="flex-1" keyboardShouldPersistTaps="handled">
              <View className="px-4 pb-6">
                {searching ? (
                  <ActivityIndicator className="my-8" color={ICON_MUTED} />
                ) : results === null ? (
                  <View className="rounded-xl border border-border bg-card p-4">
                    <Text className="text-sm leading-6 text-muted-foreground">
                      {t('promo.webreader_extension_cta').split(/<\/?ext>/).map((part, index) => index === 1 ? (
                        <Text key={index} accessibilityRole="link" className="font-medium text-primary underline"
                          onPress={() => void Linking.openURL(getAppsSrcUrl('mobile-about', 'extension'))}>{part}</Text>
                      ) : part)}
                    </Text>
                  </View>
                ) : !results.length ? (
                  <Text className="py-8 text-center text-muted-foreground">{t('msg.no_results')}</Text>
                ) : results.map(item => (
                  <Pressable key={item.url} accessibilityRole="button" onPress={() => void handleLoad(item.url)}
                    className="mb-3 flex-row items-center gap-3 rounded-xl border border-border bg-card p-4 active:bg-muted">
                    <View className="flex-1">
                      <View className="flex-row items-center gap-2">
                        <ResultImage uri={item.icon || faviconUrl(item.url)} />
                        <Text className="flex-1 text-xs text-muted-foreground" numberOfLines={1}>{item.site}</Text>
                      </View>
                      <Text className="mt-1.5 text-lg font-semibold text-primary" numberOfLines={2}>{item.title}</Text>
                      {!!item.snippet && <Text className="mt-1 text-sm leading-5 text-muted-foreground" numberOfLines={3}>{item.snippet}</Text>}
                    </View>
                    {!!item.thumbnail && <ResultImage uri={item.thumbnail} thumbnail />}
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          )}
        </View>

      </View>

      <VisitedSitesDialog
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        sites={visitedSites}
        languageLabel={t(`lang.${language}`)}
        totalHistoryLanguages={historyLanguageTotal}
        onLoad={handleLoadSite}
        onRename={handleRenameSite}
        onDelete={handleDeleteSite}
        onClearLanguage={handleClearLanguageHistory}
        onClearAll={handleClearAllHistory}
      />

      {/* ── Heading TOC + Search modals (web reader; SPEC-087 §8) ── */}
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

      {/* ── "Ask AI" summary chat (auto-summarize current page + text presets) ── */}
      <ReaderAskAiSheet
        open={askAiOpen}
        onClose={() => setAskAiOpen(false)}
        title={title || t('title.web_reader')}
        presets={READER_ASK_AI_TEXT_PRESETS}
        storageKey={url ? `lp-ask-ai:web:${url}` : undefined}
        content={
          {
            text,
            page: currentPageText,
            chapter: null,
            bookUpToChapter: null,
          } satisfies ReaderAiContent
        }
        onQuotePress={tocSearch.openSearchFor}
      />
    </PageContainer>
  );
}

function ResultImage({ uri, thumbnail }: { uri: string; thumbnail?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed || !uri) return null;
  return <Image source={{ uri }} onError={() => setFailed(true)}
    style={thumbnail ? { width: 84, height: 84, borderRadius: 8 } : { width: 16, height: 16, borderRadius: 3 }} />;
}
