import LegacyHomePage from '@/components/landing/legacy-home-page';
import { LaunchHomePage } from '@/components/landing/launch-home-page';
import { launchHomepageEnabled } from '@/lib/launch-homepage-enabled';

export default function HomePage() {
  return launchHomepageEnabled ? <LaunchHomePage /> : <LegacyHomePage />;
}
