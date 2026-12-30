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
import { cn } from '@/lib/utils';
import { feedback, focusRing, reveal } from '@/components/ui/presentation';
import { Sheet, SheetTrigger, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Logo } from '@/components/ui/logo';
import { countSavedWordsToday, useLocalDayWindow } from '@langplayer/utils';
import { hasTextbookForL2 } from '@langplayer/textbooks';
import { navGroupsFor, webNavHref, type NavGroupResolved, type NavRouteId } from '@langplayer/shared';
import { Clock, BookMarked, BookOpen, BookText, ChevronDown, Gauge, Grid2X2, Clapperboard, ClipboardCheck, Compass, FileText, Globe, ImageIcon, Languages, LayoutDashboard, Menu, Route, MessageCircle, RotateCcw, Search, Tv, Upload, Youtube } from 'lucide-react';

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

type NavProps = {
  group: NavGroupResolved;
  activePath: string;
  onNavItemClick: (href: string, e: React.MouseEvent<HTMLAnchorElement>) => void;
};

function NavLinks({ group, activePath, onNavItemClick }: NavProps) {
  const { l1, l2 } = useLanguage();
  const t = useT();
  return group.links.map(link => {
    const href = webNavHref(link.href, l1.code, l2.code);
    return (
      <Link
        key={link.route}
        href={href}
        aria-current={activePath === href ? 'page' : undefined}
        onClick={event => onNavItemClick(link.href, event)}
        className={cn(
          'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium hover:bg-muted md:min-h-10',
          'aria-[current=page]:bg-highlight/60 aria-[current=page]:font-semibold aria-[current=page]:text-highlight-foreground',
          feedback, focusRing, 'focus-visible:-outline-offset-2',
        )}
      >
        <span aria-hidden="true" className="shrink-0 text-highlight-foreground">{NAV_ICONS[link.route]}</span>
        {t(link.key)}
      </Link>
    );
  });
}

function NavDropdown({ group, activePath, onNavItemClick }: NavProps) {
  const t = useT();
  const { l1, l2 } = useLanguage();
  const current = group.links.some(link => activePath === webNavHref(link.href, l1.code, l2.code));
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<boolean | 'hover'>(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleClose = () => {
    closeTimer.current = setTimeout(() => {
      if (!containerRef.current?.querySelector('a:focus-visible')) setOpen(false);
    }, 150);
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
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        type="button"
        ref={trigger}
        aria-expanded={!!open}
        onClick={() => setOpen(open !== true)}
        onPointerEnter={event => {
          if (event.pointerType === 'mouse') { cancelClose(); setOpen(prev => prev || 'hover'); }
        }}
        className={cn(
          'relative flex h-9 items-center gap-1 rounded-lg px-2 text-sm font-medium hover:bg-muted lg:px-3',
          current && 'font-semibold text-highlight-foreground after:absolute after:inset-x-3 after:-bottom-2.5 after:h-0.5 after:rounded-full after:bg-highlight-foreground',
          open && 'bg-muted', feedback, focusRing,
        )}
      >
        {t(`nav.${group.label.toLowerCase()}`)}
        <ChevronDown aria-hidden className={cn('size-3.5 motion-safe:transition-transform motion-safe:ease-out', open && 'rotate-180')} />
      </button>
      {open && (
        <div className={cn('absolute start-0 top-full z-50 mt-2 grid max-h-[calc(100dvh-5rem)] w-60 gap-0.5 overflow-y-auto rounded-2xl border border-border bg-popover p-1.5 shadow-xl', reveal)}>
          <NavLinks group={group} activePath={activePath} onNavItemClick={(href, event) => {
            setOpen(false);
            onNavItemClick(href, event);
          }} />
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
  const activePath = pathname.replace(/\/$/, '');
  const searchHref = `/${l1.code}/${l2.code}/search`;

  useEffect(() => {
    if (!mobileOpen) return;
    const desktop = window.matchMedia('(min-width: 768px)');
    const dismiss = () => { if (desktop.matches) setMobileOpen(false); };
    desktop.addEventListener('change', dismiss);
    return () => desktop.removeEventListener('change', dismiss);
  }, [mobileOpen]);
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
    <header className="sticky top-0 z-50 border-b border-border bg-card shadow-sm">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-1 px-2 sm:gap-2 sm:px-4 lg:gap-3">
        <Logo
          linkHref={logoHref}
          className={cn('shrink-0 rounded-lg whitespace-nowrap md:max-lg:[&>span]:hidden', focusRing)}
          showText
          priority
          l1={l1.code}
        />

        {/* Desktop Navigation */}
        <nav className="hidden items-center gap-1 md:flex lg:ms-3">
          {navGroups.map((group) => (
            <NavDropdown
              key={group.label}
              group={group}
              activePath={activePath}
              onNavItemClick={handleNavItemClick}
            />
          ))}
        </nav>

        <div className="flex-1" />

        {/* Saved Words quick access — numeric badge mirrors the shared due count (SPEC-066) */}
        <SavedWordsButton />

        {/* Search icon — use Link for automatic prefetch */}
        <Link
          href={searchHref}
          aria-current={activePath === searchHref ? 'page' : undefined}
          className={cn('grid size-10 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground aria-[current=page]:bg-highlight/60 aria-[current=page]:text-highlight-foreground', feedback, focusRing)}
          aria-label={t('title.search')}
        >
          <Search className="h-5 w-5" />
        </Link>

        {/* Language switcher */}
        <LanguageSwitcher />

        {/* User menu */}
        <UserMenu l1Code={l1.code} l2Code={l2.code} collectionCounts={{ ...collectionCounts, savedWords: savedWordsCount }} onOpen={refreshLocalDay} />

        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetTrigger
            className={cn('grid size-10 shrink-0 place-items-center rounded-xl hover:bg-muted md:hidden', feedback, focusRing)}
            aria-label={t('a11y.menu')}
          >
            <Menu aria-hidden className="size-5" />
          </SheetTrigger>
          <SheetContent side={l1.direction === 'rtl' ? 'left' : 'right'} className="w-80 max-w-[90vw] overflow-y-auto bg-card p-4">
            <SheetTitle className="ps-3 pe-9 text-lg font-bold">{t('a11y.menu')}</SheetTitle>
            <nav className="mt-4 divide-y divide-border">
              {navGroups.map(group => (
                <div key={group.label} className="grid gap-0.5 py-3 first:pt-0">
                  <h2 className="mb-1 px-3 text-xs font-semibold text-muted-foreground">
                    {t(`nav.${group.label.toLowerCase()}`)}
                  </h2>
                  <NavLinks group={group} activePath={activePath} onNavItemClick={(href, event) => {
                    setMobileOpen(false);
                    handleNavItemClick(href, event);
                  }} />
                </div>
              ))}
            </nav>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  );
}
