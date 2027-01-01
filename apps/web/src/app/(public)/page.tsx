import { publicMetadata } from '@/lib/share-metadata';
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ l1?: string }> }) {
  const { l1 } = await searchParams;
  return publicMetadata('/', typeof l1 === 'string' ? l1 : undefined);
}
import LegacyHomePage from '@/components/landing/legacy-home-page';
import { LaunchHomePage } from '@/components/landing/launch-home-page';
import { launchHomepageEnabled } from '@/lib/launch-homepage-enabled';

export default function HomePage() {
  return launchHomepageEnabled ? <LaunchHomePage /> : <LegacyHomePage />;
}
