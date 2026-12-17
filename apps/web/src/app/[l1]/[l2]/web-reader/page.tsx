'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { useLanguage } from '@/providers/language-provider';
import { useT } from '@/hooks/use-t';
import { fetchReaderPage, readerPageMarkdown, readerErrorKey, extractTitle, PROMO_IDS, PLATFORM_LINKS, type ReaderNavigationItem } from '@langplayer/shared';
import { ReaderPanel } from '@/components/reader/reader-panel';
import type { ReaderLoc } from '@/components/reader/paginated-reader';
import { Button } from '@/components/ui/button';
import { Sidebar } from '@/components/ui/sidebar';
import { getUrlPosition, saveUrlPosition } from '@/lib/reader-position';
import { Globe, Loader2, MoreHorizontal, PanelRightClose, PanelRight, Pencil, Trash2, ChevronLeft } from 'lucide-react';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { readerInput, searchReader, visitedSitesKey, type ReaderResult } from '@langplayer/shared';
import { PYTHON_API_URL } from '@/lib/api-url';
import { translateTextsKeyed } from '@/lib/translate';
import { parseMarkdown, type ReaderBlock } from '@/lib/parse-markdown';
import { PromoBanner } from '@/components/promo/promo-banner';
import { log, logwarn, logerr } from '@/lib/logger';

interface VisitedSite {
  url: string;
  title: string;
  visitedAt: number;
}

const MAX_HISTORY = 50;
const EMPTY_HISTORY: VisitedSite[] = [];

function hostnameOf(url: string): string {
  try { return new URL(url).hostname; } catch { return ''; }
}

/** True when the URL points at a site's root (pathname empty or "/"). */
function isSiteRoot(url: string): boolean {
  try {
    const u = new URL(url);
    return u.pathname === '' || u.pathname === '/';
  } catch {
    return false;
  }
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

// HTML→Markdown conversion and the reader fetch live in @langplayer/shared
// (readerPageMarkdown, readerErrorKey, extractTitle, fetchReaderPage) so web
// and mobile share one pipeline (SPEC-083 / SPEC-087 §2, ADR-0052).

export default function WebReaderPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { l1, l2 } = useLanguage();
  const t = useT();

  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [blocks, setBlocks] = useState<ReaderBlock[] | null>(null);
  const [navigation, setNavigation] = useState<ReaderNavigationItem[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const historyKey = visitedSitesKey(l2.code);
  const [history, setHistory] = useState<{ key: string; sites: VisitedSite[] } | null>(null);
  const visitedSites = history?.key === historyKey ? history.sites : EMPTY_HISTORY;
  const [menuUrl, setMenuUrl] = useState<string | null>(null);
  const [editingUrl, setEditingUrl] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  // Saved reading position (block index) restored per loaded URL, so a refresh
  // / navigation returns to the same spot in the text instead of page 1.
  const [initialLocation, setInitialLocation] = useState<ReaderLoc | null>(null);
  // Last URL that was loaded (or synced from the query string). Compared against
  // `?url=` instead of the live input value, so editing the address bar never
  // trips the param-sync effect and snaps the input back.
  const loadedUrlRef = useRef<string | null>(null);
  // Stable refs so the param-sync effect only re-fires when the ?url= param
  // actually changes. handleLoad's identity changes whenever the URL input
  // changes (useCallback dep), and re-running this effect on that churn would
  // race searchParams: it can still see the OLD param, differ from the URL we
  // just loaded, and reload the previous page (e.g. after "back to site home").
  const tRef = useRef(t);
  tRef.current = t;
  const showHomeButton = /^https?:\/\//i.test(url) && !isSiteRoot(url);

  // Debug: report when the back-to-home button appears or disappears.
  useEffect(() => {
    log('[LP Web] WebReader: back-to-home visibility', { show: showHomeButton });
  }, [showHomeButton]);
  // Incremented on every load/reset so stale fetch responses can't repopulate
  // the reader after the user navigated back to the home page.
  const loadSeqRef = useRef(0);

  useEffect(() => {
    setHistory({ key: historyKey, sites: loadVisitedSites(historyKey) });
    setEditingUrl(null);
    setMenuUrl(null);
  }, [historyKey]);

  const updateHistory = useCallback((edit: (sites: VisitedSite[]) => VisitedSite[]) => {
    const sites = edit(loadVisitedSites(historyKey));
    saveVisitedSites(historyKey, sites);
    setHistory({ key: historyKey, sites });
  }, [historyKey]);

  const [results, setResults] = useState<ReaderResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const input = readerInput(url);

  const previousLanguage = useRef(l2.code);
  useEffect(() => {
    if (previousLanguage.current === l2.code) return;
    previousLanguage.current = l2.code;
    setResults(null);
    setSearching(false);
    loadSeqRef.current++;
    setLoading(false);
  }, [l2.code]);

  const handleLoad = useCallback(async (loadUrl?: string) => {
    const targetUrl = loadUrl || url;
    if (!targetUrl.trim()) return;
    setSearching(false);
    loadedUrlRef.current = targetUrl;
    // Reflect the loaded URL in the input (e.g. when a result card or
    // visited-site link was clicked with an empty address bar).
    setUrl(targetUrl);
    const seq = ++loadSeqRef.current;
    // Keep the browser URL in sync so the loaded page can be shared or
    // reopened from an external link.
    router.replace(`${pathname}?url=${encodeURIComponent(targetUrl)}`, { scroll: false });
    setLoading(true);
    setError(null);
    try {
      // Fetch + convert through the shared reader pipeline (same as mobile).
      // The backend returns cleaned markdown (Trafilatura, or a hosted reader
      // fallback); an unreadable page throws instead of rendering a blank
      // reader (ADR-0052, ADR-0066).
      const page = await fetchReaderPage(targetUrl, PYTHON_API_URL);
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
      // Fall back to the first h1, then the raw URL. A markdown fallback body
      // has no HTML <title>, so its title comes from the injected H1.
      const titleMatch = md.match(/^#\s+(.+)$/m);
      const pageTitle = (page.format === 'html' ? extractTitle(page.text) : null)
        || titleMatch?.[1]?.trim()
        || targetUrl;
      setTitle(pageTitle);
      document.title = pageTitle;
      setText(md);
      setBlocks(null);
      // Divide the markdown into blocks right away (same behavior as the notes
      // reader) so each block renders as its own TextActionMenu + TokenizedText
      // instead of falling into the single-menu fallback path. Image paragraphs
      // become raw-markdown blocks and keep their image tags.
      try {
        const parsed = parseMarkdown(md);
        setBlocks(parsed);
        // DIAGNOSTIC: how many blocks the parser produced (images become either
        // inline `image` format ranges on text blocks or raw-markdown blocks).
        log('WebReader: parsed blocks', { blockCount: parsed.length });
      } catch {
        setBlocks(null);
      }
      if (seq !== loadSeqRef.current) return;
      // Restore the saved reading position for this URL (block index).
      const saved = getUrlPosition(targetUrl);
      setInitialLocation(saved != null ? { blockIndex: saved } : null);
      // Remember the visit (most recent first, capped) in localStorage.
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
      setError(t(readerErrorKey(e)));
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [url, t, pathname, router, updateHistory]);

  const handleLoadRef = useRef(handleLoad);
  handleLoadRef.current = handleLoad;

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

  const handlePageTranslate = useCallback(async (texts: string[]) => {
    try {
      const { byKey } = await translateTextsKeyed(texts, l1.code, l2.code);
      return byKey;
    } catch {
      return {};
    }
  }, [l1.code, l2.code]);

  // Persist the reading position (block index) whenever the visible page's
  // start block changes, so a refresh / navigation returns to the same spot.
  const handleReaderLocationChange = useCallback((loc: ReaderLoc) => {
    const u = loadedUrlRef.current;
    if (u && 'blockIndex' in loc) {
      saveUrlPosition(u, loc.blockIndex);
    }
  }, []);

  // Load from URL param — on mount and whenever it changes (e.g. a chevron
  // link inside a block navigates to another article while already here).
  const urlParam = searchParams.get('url');
  useEffect(() => {
    // Navigating to the web reader home (no ?url= param) must show the home
    // page, not the last opened article — clear any loaded content and
    // invalidate in-flight loads so a stale response can't repopulate it.
    if (!urlParam) {
      if (loadedUrlRef.current) {
        loadedUrlRef.current = null;
        loadSeqRef.current++;
        setText('');
        setTitle('');
        setBlocks(null);
        setNavigation([]);
        setError(null);
        setUrl('');
        setLoading(false);
        setInitialLocation(null);
        document.title = tRef.current('title.web_reader');
      }
      return;
    }
    // Only react to a param that differs from the URL we already loaded. The
    // manual submit path updates the ref itself, so it can't double-load here.
    if (urlParam === loadedUrlRef.current) return;
    loadedUrlRef.current = urlParam;
    // searchParams.get already URL-decodes the value once — don't decode again.
    setUrl(urlParam);
    handleLoadRef.current(urlParam);
  }, [urlParam]);

  const handleRename = useCallback((siteUrl: string) => {
    setEditingUrl(siteUrl);
    const site = visitedSites.find(s => s.url === siteUrl);
    setEditValue(site?.title || siteUrl);
    setMenuUrl(null);
  }, [visitedSites]);

  const commitRename = useCallback((siteUrl: string) => {
    updateHistory(prev => {
      const next = prev.map(s => s.url === siteUrl
        ? { ...s, title: editValue.trim() || s.url }
        : s);
      return next;
    });
    setEditingUrl(null);
  }, [editValue, updateHistory]);

  const handleDelete = useCallback((siteUrl: string) => {
    updateHistory(prev => {
      const next = prev.filter(s => s.url !== siteUrl);
      return next;
    });
    setMenuUrl(null);
    setEditingUrl(cur => cur === siteUrl ? null : cur);
  }, [updateHistory]);

  const formatVisitedDate = useCallback((ts: number): string => {
    try {
      return new Date(ts).toLocaleDateString(l1.code, { year: 'numeric', month: 'short', day: 'numeric' });
    } catch {
      return new Date(ts).toLocaleDateString();
    }
  }, [l1.code]);

  function editInput(value: string) {
    setUrl(value);
    if (searching) {
      loadSeqRef.current++;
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
    const seq = ++loadSeqRef.current;
    setSearching(true);
    setError(null);
    setResults(null);
    setText('');
    setTitle('');
    setBlocks(null);
    setNavigation([]);
    document.title = t('title.web_reader');
    loadedUrlRef.current = null;
    if (urlParam) router.replace(pathname, { scroll: false });
    const response = await searchReader(authenticatedFetch, PYTHON_API_URL, input.query, l2.code);
    if (seq !== loadSeqRef.current) return;
    setSearching(false);
    if ('error' in response) setError(t(response.error));
    else setResults(response.results);
  }

  const ctx = { textTitle: title || 'Web Reader' };

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 h-[calc(100vh-57px)] flex flex-col overflow-hidden">
      {/* ── Header ── */}
      <div className="mb-4 flex items-center gap-3 flex-shrink-0">
        {/* Clicking the globe returns to the reader home (clears any ?url= param). */}
        <Link
          href={pathname}
          onClick={() => {
            loadSeqRef.current++;
            setSearching(false);
            setResults(null);
            setUrl('');
            setError(null);
            setLoading(false);
          }}
          aria-label={t('title.web_reader')}
          title={t('title.web_reader')}
          className="flex-shrink-0 text-primary transition-opacity hover:opacity-80"
        >
          <Globe className="h-6 w-6" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold truncate">{title || t('title.web_reader')}</h1>
        </div>
        {/* Sidebar toggle — mobile: opens the slide-in sheet */}
        <button
          onClick={() => setMobileSidebarOpen(true)}
          className="lg:hidden flex-shrink-0 rounded p-1 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          aria-label={t('action.show_sidebar')}
        >
          <PanelRight className="h-5 w-5" />
        </button>

        {/* Sidebar toggle — desktop: collapses the persistent panel */}
        <button
          onClick={() => setSidebarOpen(o => !o)}
          className="hidden lg:flex flex-shrink-0 rounded p-1 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          title={sidebarOpen ? t('action.collapse_sidebar') : t('action.expand_sidebar')}
        >
          {sidebarOpen ? <PanelRightClose className="h-5 w-5" /> : <PanelRight className="h-5 w-5" />}
        </button>
      </div>

      {/* ── URL input ── */}
      <form
        onSubmit={(e) => { e.preventDefault(); void submit(); }}
        className="mb-6 flex gap-2 flex-shrink-0"
      >
        {/* Site favicon — click to return to the site's home page; hidden when
         * already on the site root (or on the reader home). */}
        {showHomeButton && (
          <button
            type="button"
            onClick={() => {
              try {
                // Domain root only — strips every path, query, and hash.
                const rootUrl = new URL(url).origin + '/';
                log('WebReader: back-to-home clicked', { fromUrl: url, rootUrl });
                handleLoad(rootUrl);
              } catch (e) {
                logwarn('WebReader: back-to-home could not parse URL', { url, error: e });
              }
            }}
            aria-label={t('action.back_to_home_page')}
            title={t('action.back_to_home_page')}
            className="flex h-9 flex-shrink-0 items-center gap-1 rounded-lg border border-border bg-card px-2 transition-colors hover:border-primary hover:bg-muted"
          >
            <ChevronLeft className="h-3.5 w-3.5 text-muted-foreground" />
            {faviconUrl(url) && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={faviconUrl(url)}
                alt=""
                loading="lazy"
                referrerPolicy="no-referrer"
                className="h-4 w-4 rounded-sm"
                onError={(e) => { e.currentTarget.style.display = 'none'; }}
              />
            )}
            <span className="hidden text-xs font-medium text-muted-foreground sm:inline">
              {t('action.back_to_home_page')}
            </span>
          </button>
        )}
        <div className="relative flex-1">
          <input
            type="search"
            aria-label={t('title.web_reader')}
            value={url}
            onChange={(e) => editInput(e.target.value)}
            placeholder={t('placeholder.paste_url', { l2: t(`lang.${l2.code}`) })}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary focus:ring-1 focus:ring-primary"
          />
        </div>
        <Button type="submit" size="sm" disabled={!url.trim() || loading || searching}>
          {loading || searching ? <Loader2 className="h-4 w-4 animate-spin" /> : t(input.kind === 'url' ? 'action.load' : 'action.search')}
        </Button>
      </form>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950">
          {error}
        </div>
      )}

      {/* ── Content row ── */}
      <div className="flex gap-4 flex-1 min-h-0">
        <div className="min-w-0 flex-1 flex flex-col min-h-0">
          {text && (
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
        />
      )}

          {!text && !loading && (
            <div className="min-h-0 flex-1 overflow-y-auto pb-4" aria-live="polite">
              {searching ? (
                <Loader2 className="mx-auto my-8 size-6 animate-spin text-muted-foreground" aria-label={t('msg.loading')} />
              ) : results === null ? (
                <PromoBanner promo={PROMO_IDS.webReaderExtension} messageKey="promo.webreader_extension_cta" linkHref={PLATFORM_LINKS.chrome} />
              ) : !results.length ? (
                <p className="py-8 text-center text-muted-foreground">{t('msg.no_results')}</p>
              ) : (
                <ul className="space-y-3">
                  {results.map(item => (
                    <li key={item.url}>
                      <button type="button" onClick={() => void handleLoad(item.url)}
                        className="flex w-full items-center gap-4 rounded-xl border border-border bg-card p-4 text-start transition-colors hover:border-primary/50 hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-primary">
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2 text-xs text-muted-foreground">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img alt="" loading="lazy" referrerPolicy="no-referrer" className="size-4 rounded-sm" src={item.icon || faviconUrl(item.url)} onError={e => { e.currentTarget.hidden = true; }} />
                            <span className="truncate">{item.site}</span>
                          </span>
                          <span dir="auto" className="mt-1.5 line-clamp-2 text-lg font-semibold leading-snug text-primary">{item.title}</span>
                          {item.snippet && <span dir="auto" className="mt-1 line-clamp-3 text-sm leading-relaxed text-muted-foreground">{item.snippet}</span>}
                        </span>
                        {item.thumbnail && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img alt="" loading="lazy" referrerPolicy="no-referrer" src={item.thumbnail} onError={e => { e.currentTarget.hidden = true; }}
                            className="size-20 shrink-0 rounded-lg object-cover sm:h-24 sm:w-32" />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* Sidebar — visited sites, shared desktop panel + mobile sheet */}
        <Sidebar
          open={mobileSidebarOpen}
          onOpenChange={setMobileSidebarOpen}
          sidebarOpen={sidebarOpen}
          title={t('title.visited_sites')}
          desktopClassName="w-64 ml-3"
          emptyState={
            <p className="px-2 py-1.5 text-sm text-muted-foreground">
              {t('msg.no_visited_sites')}
            </p>
          }
        >
          {visitedSites.length > 0 && <ul className="flex flex-col gap-0.5">
            {visitedSites.map(site => {
              const isEditing = editingUrl === site.url;
              const isMenuOpen = menuUrl === site.url;
              return (
                <li key={site.url} className="relative">
                  {isMenuOpen && (
                    <div className="fixed inset-0 z-10" onClick={() => setMenuUrl(null)} />
                  )}
                  <div className="relative z-20 flex items-start gap-2 rounded-md px-2 py-1.5 hover:bg-muted transition-colors">
                    <div className="relative mt-0.5 h-4 w-4 flex-shrink-0">
                      <Globe className="h-4 w-4 text-muted-foreground/60" />
                      {faviconUrl(site.url) && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={faviconUrl(site.url)}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="absolute inset-0 h-4 w-4 rounded-sm"
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <input
                          autoFocus
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(site.url);
                            if (e.key === 'Escape') setEditingUrl(null);
                          }}
                          onBlur={() => commitRename(site.url)}
                          placeholder={t('placeholder.enter_title')}
                          className="w-full rounded border border-primary bg-background px-1.5 py-0.5 text-sm outline-none"
                        />
                      ) : (
                        <button
                          onClick={() => { setMenuUrl(null); setMobileSidebarOpen(false); handleLoad(site.url); }}
                          title={site.url}
                          className="block w-full truncate text-left text-sm text-foreground"
                        >
                          {site.title}
                        </button>
                      )}
                      {!isEditing && site.visitedAt > 0 && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {formatVisitedDate(site.visitedAt)}
                        </span>
                      )}
                    </div>
                    {!isEditing && (
                      <button
                        onClick={() => setMenuUrl(isMenuOpen ? null : site.url)}
                        aria-label={t('action.more')}
                        className="flex-shrink-0 rounded p-1 text-muted-foreground/70 hover:text-foreground hover:bg-muted transition-colors"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    )}
                    {isMenuOpen && !isEditing && (
                      <div className="absolute right-2 top-8 z-30 w-36 overflow-hidden rounded-lg border border-border bg-card shadow-lg">
                        <button
                          onClick={() => handleRename(site.url)}
                          className="flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-muted"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          {t('action.rename')}
                        </button>
                        <button
                          onClick={() => handleDelete(site.url)}
                          className="flex w-full items-center gap-2 px-3 py-2 text-sm text-destructive hover:bg-muted"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {t('action.delete')}
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>}
        </Sidebar>
      </div>
    </div>
  );
}
