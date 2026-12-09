'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  Apple,
  ArrowLeft,
  Chrome,
  Download,
  ExternalLink,
  Monitor,
  Smartphone,
} from 'lucide-react';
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
  noteKey: string;
  href: string;
  ctaKey: string;
  icon: typeof Monitor;
  primary: boolean;
  headingLevel: 'h2' | 'h3';
  /** Mobile cards carry a QR so a desktop visitor can scan straight to the store. */
  qrSrc?: string;
}

function PlatformCard({
  titleKey,
  noteKey,
  href,
  ctaKey,
  icon: Icon,
  primary,
  headingLevel,
  qrSrc,
}: CardProps) {
  const t = useT();
  const Heading = headingLevel;
  const isDownload = ctaKey !== 'get_apps.open_web';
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
            <Icon className="h-5 w-5" />
          </span>
          <Heading className="text-lg font-semibold">{t(titleKey)}</Heading>
        </div>
        <p className="mb-4 flex-1 text-sm text-muted-foreground">{t(noteKey)}</p>
        <span className="inline-flex items-center gap-2 text-sm font-medium text-primary">
          {isDownload ? <Download className="h-4 w-4" /> : <ExternalLink className="h-4 w-4" />}
          {t(ctaKey)}
        </span>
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
          ctaKey="get_apps.open_web"
          icon={Monitor}
          primary={detected === 'desktop'}
          headingLevel="h2"
        />
      </section>

      <section id="mobile" className="mt-10 scroll-mt-24">
        <h2 className="mb-4 text-xl font-semibold">{t('get_apps.mobile_heading')}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div id="ios" className="scroll-mt-24">
            <PlatformCard
              titleKey="platform.ios_title"
              noteKey="platform.ios_desc"
              href={storeUrlWithCampaign('ios', initialSrc)}
              ctaKey="action.download"
              icon={Apple}
              primary={detected === 'ios'}
              headingLevel="h3"
              qrSrc="/img/platforms/qr-ios.svg"
            />
          </div>
          <div id="android" className="scroll-mt-24">
            <PlatformCard
              titleKey="platform.android_title"
              noteKey="platform.android_desc"
              href={storeUrlWithCampaign('android', initialSrc)}
              ctaKey="action.download"
              icon={Smartphone}
              primary={detected === 'android'}
              headingLevel="h3"
              qrSrc="/img/platforms/qr-android.svg"
            />
          </div>
        </div>
      </section>

      <section id="extension" className="mt-10 scroll-mt-24">
        <PlatformCard
          titleKey="platform.chrome_title"
          noteKey="get_apps.extension_note"
          href={PLATFORM_LINKS.chrome}
          ctaKey="action.download"
          icon={Chrome}
          primary={false}
          headingLevel="h2"
        />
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
