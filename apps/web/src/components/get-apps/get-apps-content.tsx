'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowLeft, ExternalLink, Monitor } from 'lucide-react';
import { useT } from '@/hooks/use-t';
import { PLATFORM_LINKS, type PromoSrc } from '@langplayer/shared';
import { storeUrlWithCampaign } from '@/lib/promo-src';
import { log } from '@/lib/logger';

/**
 * `/get-apps` — the page that explains the three surfaces and hosts every
 * install/open action (SPEC-133 §9.1).
 *
 * The section ids (`web`, `mobile`, `ios`, `android`, `extension`) are authored
 * here rather than derived from headings: the web app, the mobile app and the
 * extension all deep-link them, and they have to work in every locale. The docs
 * pipeline translates headings before rendering, so its ids are locale-
 * dependent — which is why this page is not a docs page.
 */

type DetectedPlatform = 'ios' | 'android' | 'desktop';

function detectPlatform(ua: string): DetectedPlatform {
  if (/iPhone|iPad|iPod|Android/i.test(ua)) {
    return /Android/i.test(ua) ? 'android' : 'ios';
  }
  return 'desktop';
}

interface CardProps {
  titleKey: string;
  /** Group-level note under the heading instead of per-card copy. */
  noteKey?: string;
  href: string;
  primary: boolean;
  headingLevel: 'h2' | 'h3';
  /** Real platform mark (SVG in /img/platforms) instead of a lucide icon. */
  logoSrc?: string;
  /** Fallback lucide icon when the platform has no mark. */
  icon?: typeof Monitor;
  /** Mobile cards carry a QR so a desktop visitor can scan straight to the store. */
  qrSrc?: string;
  /** Call to action: a store badge or a text link. */
  children: React.ReactNode;
}

function PlatformCard({
  titleKey,
  noteKey,
  href,
  primary,
  headingLevel,
  logoSrc,
  icon: Icon,
  qrSrc,
  children,
}: CardProps) {
  const t = useT();
  const Heading = headingLevel;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={[
        'flex h-full items-center gap-4 rounded-xl border bg-card p-5 transition-colors hover:bg-muted/40',
        primary ? 'border-brand-500/60 ring-1 ring-brand-500/30' : 'border-border',
      ].join(' ')}
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="mb-3 flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted">
            {logoSrc ? (
              <PlatformMark src={logoSrc} className="h-5 w-5" />
            ) : Icon ? (
              <Icon className="h-5 w-5" />
            ) : null}
          </span>
          <Heading className="text-lg font-semibold">{t(titleKey)}</Heading>
        </div>
        {noteKey && <p className="mb-4 flex-1 text-sm text-muted-foreground">{t(noteKey)}</p>}
        <div className="mt-auto">{children}</div>
      </div>

      {/* A phone cannot scan a QR shown on itself, so this is desktop-only. */}
      {qrSrc && (
        <span className="hidden shrink-0 items-center justify-center rounded-lg bg-white p-1.5 md:flex">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qrSrc} alt={t('get_apps.qr_hint')} className="h-20 w-20" />
        </span>
      )}
    </a>
  );
}

/** The bundled platform marks are white monochrome SVGs. Standalone marks
 * must invert on light surfaces; fixed black store badges retain white. */
export function PlatformMark({ src, className = 'h-8 w-8' }: { src: string; className?: string }) {
  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img src={src} alt="" className={`${className} object-contain invert dark:invert-0`} />
  );
}

/** Official store badges, then a composed one for the Chrome Web Store (Google
 *  publishes no stable SVG asset for it that this repo can vendor). */
export function AppStoreBadge() {
  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src="/img/platforms/app-store-badge.svg"
      alt="Download on the App Store"
      className="h-10 w-auto"
    />
  );
}

export function GooglePlayBadge() {
  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src="/img/platforms/google-play-badge.svg"
      alt="Get it on Google Play"
      className="h-10 w-auto"
    />
  );
}

export function ChromeWebStoreBadge() {
  return (
    <span className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/70 bg-black px-3 text-white">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/img/platforms/chrome-logo.svg" alt="" className="h-5 w-5 object-contain" />
      <span className="text-left leading-tight">
        <span className="block text-[9px]">Available in the</span>
        <span className="block text-[13px] font-semibold">Chrome Web Store</span>
      </span>
    </span>
  );
}

export function GetAppsContent({ initialSrc = null }: { initialSrc?: PromoSrc | null }) {
  const t = useT();
  // `null` until mount: the server cannot know the user agent, and rendering a
  // guess would make the markup differ between SSR and hydration.
  const [detected, setDetected] = useState<DetectedPlatform | null>(null);

  useEffect(() => {
    setDetected(detectPlatform(navigator.userAgent));
  }, []);

  useEffect(() => {
    if (initialSrc) log('[LP Web] promo: get-apps arrived', { src: initialSrc });
  }, [initialSrc]);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col px-4 py-16">
      <div className="mb-10 text-center">
        <h1 className="text-3xl font-bold sm:text-4xl">{t('msg.landing_platforms_heading')}</h1>
        <p className="mx-auto mt-3 max-w-2xl text-muted-foreground">
          {t('msg.landing_platforms_desc')}
        </p>
      </div>

      <section id="web" className="scroll-mt-24">
        <PlatformCard
          titleKey="platform.web_title"
          noteKey="get_apps.web_note"
          href={PLATFORM_LINKS.web}
          icon={Monitor}
          primary={detected === 'desktop'}
          headingLevel="h2"
        >
          <span className="inline-flex items-center gap-2 text-sm font-medium text-primary">
            <ExternalLink className="h-4 w-4" />
            {t('get_apps.open_web')}
          </span>
        </PlatformCard>
      </section>

      <section id="mobile" className="mt-10 scroll-mt-24">
        <h2 className="text-xl font-semibold">{t('get_apps.mobile_heading')}</h2>
        {/* The group note lives here, once, instead of repeating in both cards. */}
        <p className="mt-1 mb-4 text-sm text-muted-foreground">{t('get_apps.mobile_note')}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div id="ios" className="scroll-mt-24">
            <PlatformCard
              titleKey="platform.ios_title"
              href={storeUrlWithCampaign('ios', initialSrc)}
              logoSrc="/img/platforms/apple.svg"
              primary={detected === 'ios'}
              headingLevel="h3"
              qrSrc="/img/platforms/qr-ios.svg"
            >
              <AppStoreBadge />
            </PlatformCard>
          </div>
          <div id="android" className="scroll-mt-24">
            <PlatformCard
              titleKey="platform.android_title"
              href={storeUrlWithCampaign('android', initialSrc)}
              logoSrc="/img/platforms/android.svg"
              primary={detected === 'android'}
              headingLevel="h3"
              qrSrc="/img/platforms/qr-android.svg"
            >
              <GooglePlayBadge />
            </PlatformCard>
          </div>
        </div>
      </section>

      <section id="extension" className="mt-10 scroll-mt-24">
        <PlatformCard
          titleKey="platform.chrome_title"
          noteKey="get_apps.extension_note"
          href={PLATFORM_LINKS.chrome}
          logoSrc="/img/platforms/chrome-logo.svg"
          primary={false}
          headingLevel="h2"
        >
          <ChromeWebStoreBadge />
        </PlatformCard>
      </section>

      <div className="mt-10 text-center">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          {t('get_apps.home')}
        </Link>
      </div>
    </main>
  );
}
