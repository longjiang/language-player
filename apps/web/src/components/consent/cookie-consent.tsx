'use client';

import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { useLocale } from 'next-intl';
import { useT } from '@/hooks/use-t';
import { log } from '@/lib/logger';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { readConsent, writeConsent, type Consent, consentChoice, OPEN_COOKIE_PREFERENCES, CONSENT_CHANGE } from '@/lib/analytics-consent';
import { configuredAnalyticsId } from '@/lib/v3-analytics';

const AFF_COOKIE = 'lp_aff';

function clearAffiliateCookie() {
  document.cookie = `${AFF_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
}

/** Withdrawal and preference changes must be available after the initial banner. */
export function CookiePreferencesButton({ label }: { label?: string }) {
  const t = useT();
  return (
    <Button variant="link" type="button" className="h-auto p-0 text-sm"
      onClick={() => window.dispatchEvent(new Event(OPEN_COOKIE_PREFERENCES))}>
      {label ?? t('action.manage_preferences')}
    </Button>
  );
}

export function CookieConsent() {
  const t = useT();
  const locale = useLocale();
  const searchParams = useSearchParams();
  const [consent, setConsent] = useState<Consent | null>(null);
  const [ready, setReady] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [manage, setManage] = useState(false);
  const [reopened, setReopened] = useState(false);
  const [affiliate, setAffiliate] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const affcode = useMemo(() => searchParams.get('affcode')?.trim().toUpperCase() ?? '', [searchParams]);

  useEffect(() => {
    const load = () => {
      const existing = readConsent();
      setConsent(existing);
      setAffiliate(existing?.affiliate ?? false);
      setAnalytics(existing?.analytics ?? false);
      setConfigured(!!configuredAnalyticsId());
      setReady(true);
    };
    const open = () => {
      load();
      setManage(true);
      setReopened(true);
    };
    load();
    window.addEventListener(OPEN_COOKIE_PREFERENCES, open);
    window.addEventListener(CONSENT_CHANGE, load);
    return () => {
      window.removeEventListener(OPEN_COOKIE_PREFERENCES, open);
      window.removeEventListener(CONSENT_CHANGE, load);
    };
  }, []);

  async function saveChoice(affiliateChoice: boolean, analyticsChoice: boolean) {
    const next = consentChoice(affiliateChoice, analyticsChoice, configured, Date.now());
    writeConsent(next);
    setConsent(next);
    setAffiliate(next.affiliate);
    setAnalytics(next.analytics);
    setManage(false);
    setReopened(false);
    if (!next.affiliate) {
      clearAffiliateCookie();
      await fetch('/api/affiliate/consent', { method: 'DELETE' }).catch(() => undefined);
    } else if (affcode) {
      await fetch('/api/affiliate/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: affcode }),
      }).catch(() => undefined);
    }
    log('[LP Web] cookie consent saved', { affiliate: next.affiliate, analytics: next.analytics });
  }

  if (!ready || (!reopened && consent && (!configured || consent.v === 2))) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-card/95 p-4 shadow-lg backdrop-blur">
      <div className="mx-auto flex max-w-4xl flex-col gap-3">
        <div className="max-w-3xl text-sm">
          <p className="font-medium">{t('msg.cookie_title')}</p>
          <p className="mt-1 text-muted-foreground">{t('msg.cookie_body')}</p>
          {configured && <p className="mt-1 text-muted-foreground">{t('msg.cookie_analytics')}</p>}
          <Link href={`/docs/privacy-policy?l1=${encodeURIComponent(locale)}`} className="text-primary underline">{t('title.privacy_policy')}</Link>
          {manage && (
            <>
              <label className="mt-3 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={affiliate}
                  onChange={(e) => setAffiliate(e.target.checked)}
                  className="h-4 w-4 rounded border-border" />
                {t('msg.cookie_affiliate')}
              </label>
              {configured && (
                <label className="mt-3 flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={analytics}
                    onChange={(e) => setAnalytics(e.target.checked)}
                    className="h-4 w-4 rounded border-border" />
                  {t('title.analytics')} (Google Analytics)
                </label>
              )}
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2 sm:justify-end">
          {!manage && <Button variant="outline" onClick={() => setManage(true)}>
            {t('action.manage_preferences')}
          </Button>}
          <Button variant="outline" onClick={() => void saveChoice(false, false)}>
            {t('action.reject_non_essential')}
          </Button>
          <Button onClick={() => void saveChoice(manage ? affiliate : true, manage ? analytics : true)}>
            {manage ? t('action.save') : t('action.accept_all')}
          </Button>
          {reopened && <Button variant="ghost" onClick={() => { setReopened(false); setManage(false); }}>
            {t('action.cancel')}
          </Button>}
        </div>
      </div>
    </div>
  );
}

/** Capture an affcode only when affiliate consent is already affirmative. */
export function AffiliateCapture() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  useEffect(() => {
    const code = searchParams.get('affcode')?.trim().toUpperCase();
    if (!code || !/^[A-Z0-9]{3,40}$/.test(code)) return;
    if (!readConsent()?.affiliate) return;
    void fetch('/api/affiliate/consent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    }).catch(() => undefined);
  }, [pathname, searchParams]);
  return null;
}
