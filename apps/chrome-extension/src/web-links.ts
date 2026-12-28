import { SUPPORTED_L1S, supportExtensionVersion } from '@langplayer/shared';

export const LANGUAGE_PLAYER_URL = 'https://languageplayer.io';

export function languagePlayerPath(l1: string, l2: string, path: string): string {
  return `${LANGUAGE_PLAYER_URL}/${encodeURIComponent(l1)}/${encodeURIComponent(l2)}/${path.replace(/^\//, '')}`;
}


// SPEC-156: only the fixed extension marker, app locale and bounded manifest
// version leave the extension; never derive anything from the current tab.
export function supportFeedbackUrl(l1: unknown, version: unknown): string {
  const url = new URL('/support', LANGUAGE_PLAYER_URL);
  url.searchParams.set('source', 'extension');
  if (typeof l1 === 'string' && (SUPPORTED_L1S as readonly string[]).includes(l1)) {
    url.searchParams.set('l1', l1);
  }
  const safeVersion = supportExtensionVersion(version);
  if (safeVersion) url.searchParams.set('extensionVersion', safeVersion);
  return url.toString();
}
