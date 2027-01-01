import { publicMetadata } from '@/lib/share-metadata';
import { GetAppsContent } from '@/components/get-apps/get-apps-content';
import { parsePromoSrc } from '@/lib/promo-src';

/**
 * `/get-apps` — the destination every cross-surface promo links to (SPEC-133).
 * Public and top-level: it is not under `/[l1]/[l2]`, so guests entering their
 * three navigation budget are not charged for it (apps/web/src/proxy.ts).
 */
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ l1?: string }> }) {
  const { l1 } = await searchParams;
  return publicMetadata('/get-apps', typeof l1 === 'string' ? l1 : undefined);
}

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
