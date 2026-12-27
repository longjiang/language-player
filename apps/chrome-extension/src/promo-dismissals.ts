/**
 * Cross-surface promo dismissals (SPEC-133 §9.5) use the same account-tagged
 * cache and explicit-intent writer as every other settings change.
 */
import { PROMO_IDS, isPromoDismissed, withPromoDismissed, type PromoDismissals } from '@langplayer/shared';
import { hydrateSettings, loadSettings, mutateSettings } from './settings-v2';

export const REVIEW_BANNER_PROMO = PROMO_IDS.extensionReviewBanner;

export async function readCachedDismissals(): Promise<PromoDismissals> {
  return (await loadSettings()).promoDismissals ?? {};
}

export async function loadPromoDismissals(): Promise<PromoDismissals> {
  return (await hydrateSettings()).promoDismissals ?? {};
}

export async function isPromoDismissedForAccount(
  promo: { id: string; scope: 'browser' | 'mobile' },
): Promise<boolean> {
  return isPromoDismissed(await loadPromoDismissals(), promo);
}

export async function dismissPromoForAccount(
  promo: { id: string; scope: 'browser' | 'mobile' },
): Promise<void> {
  // Only the clicked promo's leaf is an edit. An old device-global promo
  // cache cannot fill this account's map or overwrite other settings.
  await mutateSettings({ promoDismissals: withPromoDismissed({}, promo) });
}
