// SPEC-161: the historic v1 analytics flag was coupled to affiliate choice.
export const CONSENT_COOKIE = 'lp_consent';
export const CONSENT_CHANGE = 'lp:consent-change';
export const CONSENT_STORAGE_SIGNAL = 'lp_consent_changed';
export const OPEN_COOKIE_PREFERENCES = 'lp:open-cookie-preferences';
const MAX_AGE = 180 * 24 * 60 * 60;
export type Consent = { v: 1 | 2; affiliate: boolean; analytics: boolean; ts: number };

export function parseConsent(cookies: string): Consent | null {
  const raw = cookies.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(CONSENT_COOKIE + '='))?.slice(CONSENT_COOKIE.length + 1);
  if (!raw) return null;
  try {
    const value = JSON.parse(decodeURIComponent(raw));
    if ((value.v !== 1 && value.v !== 2) || typeof value.affiliate !== 'boolean' ||
        typeof value.analytics !== 'boolean' || typeof value.ts !== 'number' ||
        !Number.isFinite(value.ts)) return null;
    return {
      v: value.v, affiliate: value.affiliate,
      analytics: value.v === 2 && value.analytics === true,
      ts: value.ts,
    };
  } catch {
    return null;
  }
}

export function readConsent(): Consent | null {
  return typeof document === 'undefined' ? null : parseConsent(document.cookie);
}

export function writeConsent(consent: Consent) {
  document.cookie = CONSENT_COOKIE + '=' + encodeURIComponent(JSON.stringify(consent)) +
    '; Max-Age=' + MAX_AGE + '; Path=/; SameSite=Lax' +
    (location.protocol === 'https:' ? '; Secure' : '');
  try { window.localStorage.setItem(CONSENT_STORAGE_SIGNAL, String(consent.ts)); } catch { /* optional cross-tab signal */ }
  window.dispatchEvent(new Event(CONSENT_CHANGE));
}

export function consentChoice(affiliate: boolean, analytics: boolean, configured: boolean, ts: number): Consent {
  return { v: configured ? 2 : 1, affiliate, analytics: configured && analytics, ts };
}
