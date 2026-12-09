import type { Metadata } from 'next';
import { GetAppsContent } from '@/components/get-apps/get-apps-content';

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

export default function GetAppsPage() {
  return <GetAppsContent />;
}
