'use client';

import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { useReaderChrome } from '@/providers/reader-chrome-provider';
import { useUserLibraryContext } from '@/providers/user-library-provider';
import { useSavedWordsContext } from '@/providers/saved-words-provider';
import { LanguageSwitcher } from './language-switcher';
import { SavedWordsButton } from './saved-words-button';
import { UserMenu } from './user-menu';
import { Logo } from '@/components/ui/logo';
import { countSavedWordsToday, useLocalDayWindow } from '@langplayer/utils';
import { hasTextbookForL2 } from '@langplayer/textbooks';
import { navGroupsFor, webNavHref, type NavGroupResolved, type NavRouteId } from '@langplayer/shared';
import { Clock, BookMarked, BookOpen, BookText, ChevronDown, Gauge, Grid2X2, Clapperboard, ClipboardCheck, Compass, FileText, Globe, ImageIcon, Languages, LayoutDashboard, Menu, Route, MessageCircle, RotateCcw, Search, Tv, Upload, X, Youtube } from 'lucide-react';

// The nav list, its per-L2 gating and the web paths live in
// `@langplayer/shared` (ADR-0060); only the icons and rendering are web-specific.
const NAV_ICONS: Record<NavRouteId, React.ReactNode> = {
  dashboard: <LayoutDashboard className="h-4 w-4" />,
  explore: <Compass className="h-4 w-4" />,
  'live-tv': <Tv className="h-4 w-4" />,
  'tv-shows': <Clapperboard className="h-4 w-4" />,
  channels: <Youtube className="h-4 w-4" />,
  reader: <FileText className="h-4 w-4" />,
  'web-reader': <Globe className="h-4 w-4" />,
  epub: <BookOpen className="h-4 w-4" />,
  'image-reader': <ImageIcon className="h-4 w-4" />,
  dictionary: <BookMarked className="h-4 w-4" />,
  grammar: <Languages className="h-4 w-4" />,
  'word-list': <BookText className="h-4 w-4" />,
  'level-test': <Gauge className="h-4 w-4" />,
  'learning-path': <Route className="h-4 w-4" />,
  'study-time': <Clock className="h-4 w-4" />,
  review: <RotateCcw className="h-4 w-4" />,
  tasks: <ClipboardCheck className="h-4 w-4" />,
  apps: <Grid2X2 className="h-4 w-4" />,
  'ai-chat': <MessageCircle className="h-4 w-4" />,
  'local-media': <Upload className="h-4 w-4" />,
};

function NavDropdown({ group, l1Code, l2Code, onNavItemClick }: { group: NavGroupResolved; l1Code: string; l2Code: string; onNavItemClick?: (href: string, e: React.MouseEvent<HTMLAnchorElement>) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleClose = () => {
    closeTimer.current = setTimeout(() => setOpen(false), 150);
  };

  const cancelClose = () => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    };
  }, []);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  return (
    <div
      ref={containerRef}
      className="relative"
      onMouseEnter={cancelClose}
      onMouseLeave={scheduleClose}
    >
      <button
        onClick={() => setOpen(!open)}
        onMouseEnter={() => { cancelClose(); setOpen(true); }}
        className="flex items-center gap-0.5 rounded-lg px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        {t(`nav.${group.label.toLowerCase()}` as any)}
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 min-w-[160px] rounded-lg border border-border bg-card p-1 shadow-lg">
          {group.links.map((link) => (
            <Link
              key={link.href}
              href={webNavHref(link.href, l1Code, l2Code)}
              onClick={(e) => { setOpen(false); onNavItemClick?.(link.href, e); }}
              className="flex items-center gap-2.5 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <span className="flex-shrink-0 opacity-60">{NAV_ICONS[link.route]}</span>
              {t(link.key)}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function subscribeDayResume(refresh: () => void) {
  const visibility = () => { if (document.visibilityState === 'visible') refresh(); };
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', visibility);
  return () => {
    window.removeEventListener('focus', refresh);
    document.removeEventListener('visibilitychange', visibility);
  };
}

export function Header() {
  const { l1, l2 } = useLanguage();
  const { collectionCounts } = useUserLibraryContext();
  const { savedWords, collectionCountReady } = useSavedWordsContext();
  const { day, refresh: refreshLocalDay } = useLocalDayWindow(subscribeDayResume);
  const roster = savedWords[l2.code];
  const savedWordsCount = useMemo(() => collectionCountReady ? countSavedWordsToday(roster ?? [], day) : null, [collectionCountReady, roster, day]);
  const t = useT();
  const { immersed, requestCloseReader } = useReaderChrome();
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  // Tasks is textbook-only; the gating lives in the shared registry (ADR-0060).
  const navGroups = navGroupsFor({
    l2: l2.code,
    platform: 'web',
    hasTextbook: hasTextbookForL2(l2.code),
  });
  // SPEC-146: the logo enters the language dashboard; activating it again
  // while already there goes to the public landing page (`/index` redirects
  // there without the authenticated `/` redirect stealing the navigation).
  const dashboardHref = `/${l1.code}/${l2.code}/dashboard`;
  const logoHref =
    pathname === dashboardHref || pathname === `${dashboardHref}/`
      ? '/index'
      : dashboardHref;

  // When the nav menu's "Epub Reader" item is tapped while already on the epub
  // reader, close the open book (an alternative to the reader's close button)
  // instead of a no-op same-route navigation.
  const handleNavItemClick = useCallback((href: string, e: React.MouseEvent<HTMLAnchorElement>) => {
    const epubPath = `/${l1.code}/${l2.code}/epub`;
    const onEpubSelfNav = href === 'epub' && (pathname === epubPath || pathname === `${epubPath}/`);
    if (onEpubSelfNav) {
      e.preventDefault();
      requestCloseReader();
    }
  }, [l1.code, l2.code, pathname, requestCloseReader]);

  // An immersive reader (EPUB) is open — the header hides so the book fills
  // the screen; the reader shows its own chrome (including this same Header
  // component) as overlays.
  if (immersed) return null;

  return (
    <header className="sticky top-0 z-50 border-b border-border bg-background/80 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-1.5 px-2 sm:gap-3 sm:px-4 md:gap-4">
        <Logo
          linkHref={logoHref}
          showText
          priority
          l1={l1.code}
        />

        {/* Desktop Navigation */}
        <nav className="hidden items-center gap-1 md:flex">
          {navGroups.map((group) => (
            <NavDropdown
              key={group.label}
              group={group}
              l1Code={l1.code}
              l2Code={l2.code}
              onNavItemClick={handleNavItemClick}
            />
          ))}
        </nav>

        <div className="flex-1" />

        {/* Saved Words quick access — numeric badge mirrors the shared due count (SPEC-066) */}
        <SavedWordsButton />

        {/* Search icon — use Link for automatic prefetch */}
        <Link
          href={`/${l1.code}/${l2.code}/search`}
          className="flex items-center justify-center rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          aria-label={t('title.search')}
        >
          <Search className="h-5 w-5" />
        </Link>

        {/* Language switcher */}
        <LanguageSwitcher />

        {/* User menu */}
        <UserMenu l1Code={l1.code} l2Code={l2.code} collectionCounts={{ ...collectionCounts, savedWords: savedWordsCount }} onOpen={refreshLocalDay} />

        {/* Mobile hamburger */}
        <button
          onClick={() => setMobileOpen(!mobileOpen)}
          className="flex items-center justify-center rounded-lg p-1.5 text-muted-foreground hover:bg-muted md:hidden"
          aria-label={t('a11y.menu')}
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <>
          <div className="fixed inset-0 z-40 bg-black/20 md:hidden" onClick={() => setMobileOpen(false)} />
          <div className="fixed right-0 top-14 z-50 w-64 border-l border-border bg-background p-4 shadow-lg md:hidden" style={{ height: 'calc(100vh - 3.5rem)' }}>
            <nav className="flex flex-col gap-4">
              {navGroups.map((group) => (
                <div key={group.label}>
                  <p className="mb-1 px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t(`nav.${group.label.toLowerCase()}` as any)}
                  </p>
                  <div className="flex flex-col gap-0.5">
                    {group.links.map((link) => (
                      <Link
                        key={link.href}
                        href={webNavHref(link.href, l1.code, l2.code)}
                        onClick={(e) => { setMobileOpen(false); handleNavItemClick(link.href, e); }}
                        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <span className="flex-shrink-0 opacity-60">{NAV_ICONS[link.route]}</span>
                        {t(link.key)}
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
            </nav>
          </div>
        </>
      )}
    </header>
  );
}
