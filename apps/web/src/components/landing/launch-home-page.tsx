'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useLocale } from 'next-intl';
import { useSession } from 'next-auth/react';
import { ArrowRight, ArrowUp, AudioLines, BookOpen, ChevronRight, Mail, MessageCircle, Monitor, Play, RotateCcw, Smartphone, Sparkles } from 'lucide-react';
import { CONTENT_L2_COUNT, PLATFORM_LINKS } from '@langplayer/shared';
import { useT } from '@/hooks/use-t';
import { getLastLanguagePair } from '@/lib/last-language-pair';
import { LanguageVideoList } from './language-video-list';
import { LaunchFilm, type LaunchFilmHandle } from './launch-film';
import { ClassicNotice } from './classic-notice';
import { PricingSection } from './pricing-section';
import { LaunchWalkthrough } from './launch-walkthrough';
import { AppStoreBadge, GooglePlayBadge, ChromeWebStoreBadge } from '@/components/get-apps/get-apps-content';
import { Logo } from '@/components/ui/logo';
import { SUPPORT_EMAIL, SUPPORT_DISCORD } from '@/lib/support-contact';

const wrap = 'mx-auto w-full max-w-7xl px-5 sm:px-8';
const primary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 text-center font-semibold text-primary-foreground shadow-lg transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const secondary = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border bg-background px-4 py-3 text-center font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function LaunchHomePage() {
  const t = useT();
  const locale = useLocale();
  const { data: session } = useSession();
  const [pair, setPair] = useState<ReturnType<typeof getLastLanguagePair>>(null);
  useEffect(() => { setPair(getLastLanguagePair()); }, []);
  const signedInPair = session?.user && pair;
  const film = useRef<LaunchFilmHandle>(null);

  return (
    <main id="home" className="flex min-h-screen flex-col">
      <section className="relative overflow-hidden pb-8 pt-8 sm:pt-12 lg:pt-16">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-b from-brand-500/10 to-transparent" />
        <div className={wrap + ' relative'}>
          <div className="grid items-center gap-8 lg:grid-cols-[43fr_57fr] lg:gap-12">
            <div className="min-w-0">
              <div className="mb-5 inline-flex max-w-full flex-wrap items-center gap-2.5 text-[13px] font-semibold text-highlight-foreground sm:text-sm">
                <AudioLines className="h-5 w-5 shrink-0 sm:h-6 sm:w-6" aria-hidden="true" />
                <span>{t('landing.library_video_count')}</span>
                <span className="h-1 w-1 shrink-0 rounded-full bg-current opacity-75" aria-hidden="true" />
                <span>{t('landing.library_language_count', { count: CONTENT_L2_COUNT })}</span>
              </div>
              <h1 className="text-[2.5rem] font-extrabold leading-[1.22] tracking-tight sm:text-5xl xl:text-[3.65rem]">
                {t('landing.hero_title_1')}{locale.startsWith('zh') || locale === 'ja' ? '' : ' '}<span className="text-brand-700 dark:text-brand-300">{t('landing.hero_title_2')}</span>
              </h1>
              <p className="mt-5 max-w-[48ch] text-base leading-relaxed text-muted-foreground sm:text-lg">{t('landing.hero_desc')}</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link prefetch={false} href={signedInPair ? `/${pair.l1}/${pair.l2}/dashboard` : '/language-select'} className={primary}>
                  {t(signedInPair ? 'landing.open_dashboard' : 'landing.get_started')} <ArrowRight className="h-4 w-4 shrink-0 rtl:rotate-180" aria-hidden="true" />
                </Link>
                <a href="#apps" className={secondary}><Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />{t('landing.get_apps')}</a>
              </div>
            </div>
            <LaunchFilm ref={film} />
          </div>
          <ClassicNotice />
        </div>
      </section>
      <section id="languages" className={wrap + ' scroll-mt-28 pb-12 pt-4 sm:pb-16'}>
        <LanguageVideoList compact />
      </section>

      <section id="how" className="scroll-mt-28 border-y border-border bg-muted/25 py-12 sm:py-16">
        <div className={wrap}>
          <LaunchWalkthrough onJump={(chapter) => film.current?.jump(chapter)} />
          <div className="mt-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ['feature.smart_difficulty', 'feature.smart_difficulty_desc', Sparkles],
              ['feature.tap_to_dictionary', 'feature.tap_to_dictionary_desc', BookOpen],
              ['pro.feature_ai', 'feature.ai_explain_desc', AudioLines],
              ['title.review', 'feature.review_desc', RotateCcw],
            ].map(([title, desc, Icon]) => {
              const FeatureIcon = Icon as typeof Sparkles;
              return <article key={title as string} className="rounded-xl border border-border bg-card p-4">
                <FeatureIcon className="mb-3 h-5 w-5 text-brand-700 dark:text-brand-300" aria-hidden="true" />
                <h3 className="font-semibold">{t(title as string)}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t(desc as string)}</p>
              </article>;
            })}
          </div>
        </div>
      </section>

      <section id="apps" className={wrap + ' scroll-mt-28 py-12 sm:py-16'}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl font-bold sm:text-3xl">{t('msg.landing_platforms_heading')}</h2>
          <Link href="/get-apps" prefetch={false} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-700 dark:text-brand-300">{t('landing.get_apps')} <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" /></Link>
        </div>
        <p className="mt-2 max-w-3xl text-muted-foreground">{t('msg.landing_platforms_desc')}</p>
        <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Link prefetch={false} href="/login" className="flex flex-col rounded-xl border border-border bg-card p-5 transition-all hover:border-primary/30 hover:shadow-lg">
            <Monitor className="mb-3 h-8 w-8 text-brand-700 dark:text-brand-300" aria-hidden="true" />
            <h3 className="font-bold">{t('platform.web_title')}</h3>
            <p className="mb-4 mt-2 flex-1 text-sm text-muted-foreground">{t('get_apps.web_note')}</p>
            <span className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand-700 dark:text-brand-300"><Play className="h-4 w-4" aria-hidden="true" />{t('get_apps.open_web')}</span>
          </Link>
          {[
            { key: 'ios', logo: 'apple.svg', Badge: AppStoreBadge, href: PLATFORM_LINKS.ios, title: 'platform.ios_title', desc: 'platform.ios_desc' },
            { key: 'android', logo: 'android.svg', Badge: GooglePlayBadge, href: PLATFORM_LINKS.android, title: 'platform.android_title', desc: 'platform.android_desc' },
            { key: 'chrome', logo: 'chrome-logo.svg', Badge: ChromeWebStoreBadge, href: PLATFORM_LINKS.chrome, title: 'platform.chrome_title', desc: 'get_apps.extension_note' },
          ].map(({ key, logo, Badge, href, title, desc }) => (
            <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-5 transition-all hover:border-primary/30 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-ring">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/img/platforms/${logo}`} alt="" className="mb-3 h-8 w-8 object-contain" />
              <h3 className="font-bold">{t(title)}</h3>
              <p className="mb-4 mt-2 flex-1 text-sm text-muted-foreground">{t(desc)}</p>
              <div className="flex min-h-11 items-center"><Badge /></div>
            </a>
          ))}
        </div>
      </section>
      <PricingSection refreshed />
      <section id="contact" className="border-t border-border py-12 sm:py-16">
        <div className={wrap + ' text-center'}>
          <h2 className="text-2xl font-bold sm:text-3xl">{t('action.contact_us')}</h2>
          <p className="mt-3 text-muted-foreground">{t('landing.contact_desc')}</p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <a href={`mailto:${SUPPORT_EMAIL}`} className={secondary}><Mail className="h-4 w-4" aria-hidden="true" /><span dir="ltr">{SUPPORT_EMAIL}</span></a>
            <a href={SUPPORT_DISCORD} target="_blank" rel="noopener noreferrer" className={secondary}><MessageCircle className="h-4 w-4" aria-hidden="true" />{t('label.discord_server')}</a>
            <Link href={`/support?l1=${encodeURIComponent(locale)}`} prefetch={false} className={secondary}>{t('title.support')} <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" /></Link>
          </div>
        </div>
      </section>
      <footer className={wrap + ' flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-border py-6 text-sm text-muted-foreground'}>
        <Logo linkHref="#home" l1={locale} showText size={30} />
        <div className="flex-1" />
        <Link prefetch={false} href="/docs">{t('title.docs')}</Link>
        <Link prefetch={false} href="/support">{t('title.support')}</Link>
        <a href="#home" className="flex min-h-11 items-center gap-1"><ArrowUp className="h-4 w-4" aria-hidden="true" />{t('landing.back_to_top')}</a>
      </footer>
    </main>
  );
}
