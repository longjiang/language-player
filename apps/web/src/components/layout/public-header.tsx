'use client';

import { ContextHelp } from '@/components/docs/context-help';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { ChevronDown, Globe, LogIn, Moon, Sun } from 'lucide-react';
import { useLocale } from 'next-intl';
import { useTheme } from 'next-themes';
import { useLocaleSwitcher } from '@/providers/locale-provider';
import { launchHomepageEnabled, LANDING_LOCALE_COOKIE } from '@/lib/launch-homepage-enabled';
import { contextHelp, SUPPORTED_L1S, SUPPORTED_L2S, nativeLanguageName } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { Logo } from '@/components/ui/logo';
import { feedback, focusRing } from '@/components/ui/presentation';
import { buttonVariants } from '@/components/ui/button';
import { getLastLanguagePair } from '@/lib/last-language-pair';
import { UserMenu } from './user-menu';

/**
 * Slim top bar for routes outside a language pair (landing, auth, language
 * selection, etc.). Language routes render the full Header instead.
 */
export function PublicHeader() {
  const pathname = usePathname();
  const t = useT();
  const locale = useLocale();
  const { switchLocale } = useLocaleSwitcher();
  const { setTheme } = useTheme();
  const landing = launchHomepageEnabled && pathname === '/';
  const { data: session, status } = useSession();
  const [languagePair, setLanguagePair] = useState<{ l1: string; l2: string } | null>(null);

  // User menu links need a language pair; use the last selected pair when
  // available, and a safe default before cookies are read on the client.
  useEffect(() => {
    const pair = getLastLanguagePair();
    if (pair) setLanguagePair(pair);
  }, []);

  useEffect(() => {
    if (!landing) return;
    // Public routes are not prefixed by locale; the initial cookie locale
    // must also set direction/lang after a reload, not only after a switch.
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.dataset.uiLang = locale;
  }, [landing, locale]);

  const segments = pathname.split('/').filter(Boolean);
  const isLanguageRoute =
    segments.length >= 2 &&
    SUPPORTED_L1S.includes(segments[0] as any) &&
    SUPPORTED_L2S.includes(segments[1] as any);

  if (isLanguageRoute) return null;

  const l1Code = languagePair?.l1 ?? 'en';
  const l2Code = languagePair?.l2 ?? 'zh';

  return (
    <header className="sticky top-0 z-50 border-b border-border bg-card shadow-sm">
      <div className={'mx-auto flex max-w-7xl items-center ' + (landing ? 'min-h-14 gap-2 px-3 sm:gap-4 sm:px-8 lg:min-h-[72px]' : 'h-14 gap-4 px-4')}>
        <Logo className={`rounded-lg ${focusRing}`} linkHref="/?landing=1" showText priority l1={landing ? locale : l1Code} />

        {landing && (
          <nav className="hidden min-w-0 flex-wrap items-center justify-center gap-x-4 gap-y-1 px-2 text-sm font-semibold text-muted-foreground lg:flex" aria-label={t('landing.how')}>
            {[
              ['#languages', 'label.languages'],
              ['#how', 'landing.how'],
              ['#apps', 'title.apps'],
              ['#pricing', 'pricing.title'],
            ].map(([href, key]) => <a key={href} href={href} className={`inline-flex min-h-11 items-center rounded-md text-center hover:text-highlight-foreground ${feedback} ${focusRing}`}>{t(key!)}</a>)}
          </nav>
        )}
        <div className="flex-1" />
        <ContextHelp article={pathname === '/' && !landing ? 'getting-started' : contextHelp(segments)} />
        {landing && (
          <>
            <button type="button" aria-label={t('label.theme')} title={t('label.theme')} onClick={() => setTheme(document.documentElement.classList.contains('dark') ? 'light' : 'dark')}
              className={`grid min-h-11 min-w-11 place-items-center rounded-lg text-muted-foreground hover:bg-muted ${feedback} ${focusRing}`}>
              <Sun className="hidden h-5 w-5 dark:block" aria-hidden="true" /><Moon className="h-5 w-5 dark:hidden" aria-hidden="true" />
            </button>
            <label className="relative inline-flex min-h-11 min-w-0 max-w-[9.5rem] cursor-pointer items-center gap-1.5 rounded-md px-1 text-sm text-foreground focus-within:ring-2 focus-within:ring-highlight-foreground">
              <Globe className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span aria-hidden="true" className="min-w-0 truncate">{nativeLanguageName(locale)}</span>
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="sr-only">{t('landing.interface_language')}</span>
              <select aria-label={t('landing.interface_language')} value={locale} onChange={(e) => {
                  const code = e.target.value;
                  if (!SUPPORTED_L1S.includes(code as (typeof SUPPORTED_L1S)[number])) return;
                  document.cookie = LANDING_LOCALE_COOKIE + '=' + encodeURIComponent(code) + '; path=/; max-age=31536000; SameSite=Lax';
                  void switchLocale(code);
                }}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                {SUPPORTED_L1S.map((code) => <option key={code} value={code} lang={code}>{nativeLanguageName(code)}</option>)}
              </select>
            </label>
          </>
        )}

        {status === 'loading' ? (
          <div className="h-8 w-8 animate-pulse rounded-full bg-muted" />
        ) : session?.user ? (
          <UserMenu l1Code={l1Code} l2Code={l2Code} />
        ) : (
          <Link href="/login" className={buttonVariants({ size: 'sm', className: landing ? 'min-h-11 max-w-28 px-2 text-xs sm:max-w-none sm:px-3 sm:text-sm' : undefined })}>
            <LogIn className={'h-4 w-4 shrink-0 ' + (landing ? 'hidden sm:block' : '')} aria-hidden="true" />
            <span className={landing ? 'min-w-0 truncate' : ''}>{t('action.log_in')}</span>
          </Link>
        )}
      </div>
    </header>
  );
}
