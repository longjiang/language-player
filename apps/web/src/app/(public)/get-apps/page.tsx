import type { Metadata } from 'next';
import { GetAppsContent } from '@/components/get-apps/get-apps-content';
import { parsePromoSrc } from '@/lib/promo-src';

/**
 * `/get-apps` — the destination every cross-surface promo links to (SPEC-133).
 * Public and top-level: it is not under `/[l1]/[l2]`, so guests entering their
 * three navigation budget are not charged for it (apps/web/src/proxy.ts).
 */
export const metadata: Metadata = {
  title: 'Language Player on every device',
  description:
    'The web app, the iOS and Android apps, and the Chrome extension — one account, your saved words and progress everywhere.',
  alternates: { canonical: '/get-apps' },
};

export default async function GetAppsPage({
  searchParams,
}: {
  searchParams: Promise<{ src?: string }>;
}) {
  // SPEC-133 §9.4 — validate the campaign tag here, at the read side, so a
  // typo in a promo link cannot forward junk to a store.
  const { src } = await searchParams;
  return <GetAppsContent initialSrc={parsePromoSrc(src)} />;
}
