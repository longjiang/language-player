'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useT } from '@/hooks/use-t';
import { useLanguage } from '@/providers/language-provider';
import { useReaderChrome } from '@/providers/reader-chrome-provider';
import { LanguageSwitcher } from './language-switcher';
import { UserMenu } from './user-menu';
import { Logo } from '@/components/ui/logo';
import { hasTextbookForL2 } from '@langplayer/textbooks';
import { supportsWordList } from '@langplayer/shared';
import { baseCode } from '@/lib/language-data';
import { BookMarked, BookOpen, BookText, ChevronDown, Gauge, Clapperboard, ClipboardCheck, Compass, FileText, Globe, ImageIcon, Languages, Menu, Route, MessageCircle, RotateCcw, Search, Tv, Upload, X, Youtube } from 'lucide-react';

interface NavGroup {
  label: string;
  links: {
    key: string;
    href: string;
    /**
     * Only available when the current L2 has a textbook (SPEC-095 § "Initial L2
     * scope"). Set on `Tasks`, the textbook feature, so an L2 with no corpus
     * does not show a menu item that leads to an empty picker.
     */
    requiresTextbook?: boolean;
    /**
     * Only available for Chinese (SPEC-119 § Non-goals). Grammar data exists for
     * Chinese only, so the item is hidden rather than pointing at a 404.
     */
    requiresChinese?: boolean;
    /**
     * Only available when the L2 has Word List data (SPEC-126): HSK for
     * `zh`/`lzh`, CEFR bands for the languages in `WORD_LIST_BAND_L2S`. The
     * route 404s for anything else, so the item is hidden rather than dead.
     */
    requiresWordList?: boolean;
  }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Media',
    links: [
      { key: 'title.explore', href: 'explore' },
      { key: 'title.live_tv', href: 'live-tv' },
      { key: 'title.tv_shows', href: 'tv-shows' },
      { key: 'title.channels', href: 'channels' },
      { key: 'title.local_media', href: 'local-media' },
    ],
  },
  {
    label: 'Reading',
    links: [
      { key: 'title.notes_reader', href: 'reader' },
      { key: 'title.web_reader', href: 'web-reader' },
      { key: 'title.epub_reader', href: 'epub' },
      { key: 'title.image_reader', href: 'image-reader' },
    ],
  },
  {
    label: 'Study',
    links: [
      { key: 'title.dictionary', href: 'dictionary' },
      { key: 'title.grammar', href: 'grammar', requiresChinese: true },
      { key: 'title.word_list', href: 'word-list', requiresWordList: true },
      { key: 'title.level_test', href: 'level-test', requiresWordList: true },
      { key: 'title.learning_path', href: 'learning-path' },
      { key: 'title.review', href: 'review' },
      { key: 'title.tasks', href: 'tasks', requiresTextbook: true },
      { key: 'title.ai_chat', href: 'ai-chat' },
    ],
  },
] as const;

/**
 * The nav groups for one L2.
 *
 * `Tasks` is the interactive-textbook feature, and a textbook exists only for
 * some L2s (today: `zh` — "Tasks for Life in China (HSK 4)"). For an L2 with no
 * corpus the item is dropped entirely rather than linking to an empty picker
 * (SPEC-095 § "Initial L2 scope"). `hasTextbookForL2` reads the textbook
 * catalogue, so a second book needs no change here.
 */
function navGroupsFor(l2: string): NavGroup[] {
  const hasTextbook = hasTextbookForL2(l2);
  const isChinese = baseCode(l2) === 'zh';
  const hasWordList = supportsWordList(l2);
  return NAV_GROUPS.map((group) => ({
    ...group,
    links: group.links.filter((link) =>
      (!link.requiresTextbook || hasTextbook) &&
      (!link.requiresChinese || isChinese) &&
      (!link.requiresWordList || hasWordList)),
  }));
}

const NAV_ICONS: Record<string, React.ReactNode> = {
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
  review: <RotateCcw className="h-4 w-4" />,
  tasks: <ClipboardCheck className="h-4 w-4" />,
  'ai-chat': <MessageCircle className="h-4 w-4" />,
  'local-media': <Upload className="h-4 w-4" />,
};

function NavDropdown({ group, l1Code, l2Code, onNavItemClick }: { group: NavGroup; l1Code: string; l2Code: string; onNavItemClick?: (href: string, e: React.MouseEvent<HTMLAnchorElement>) => void }) {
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
              href={`/${l1Code}/${l2Code}/${link.href}`}
              onClick={(e) => { setOpen(false); onNavItemClick?.(link.href, e); }}
              className="flex items-center gap-2.5 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <span className="flex-shrink-0 opacity-60">{NAV_ICONS[link.href]}</span>
              {t(link.key)}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function Header() {
  const { l1, l2 } = useLanguage();
  const t = useT();
  const { immersed, requestCloseReader } = useReaderChrome();
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  // Tasks is textbook-only; see navGroupsFor.
  const navGroups = navGroupsFor(l2.code);
  const exploreHref = `/${l1.code}/${l2.code}/explore`;
  const logoHref =
    pathname === exploreHref || pathname === `${exploreHref}/`
      ? '/?landing=1'
      : exploreHref;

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
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4">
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
        <UserMenu l1Code={l1.code} l2Code={l2.code} />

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
                        href={`/${l1.code}/${l2.code}/${link.href}`}
                        onClick={(e) => { setMobileOpen(false); handleNavItemClick(link.href, e); }}
                        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <span className="flex-shrink-0 opacity-60">{NAV_ICONS[link.href]}</span>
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
