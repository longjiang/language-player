import { notFound } from 'next/navigation';
import { supportsLevelTest } from '@langplayer/shared';
import { LevelTestView } from '@/components/level-test/level-test-view';

/**
 * Study → Level Test (SPEC-127).
 *
 * A server component only for the gate: an L2 without a level index 404s, and
 * the nav item is not rendered for it either (including Literary Chinese). Everything
 * else is client-side because the run lives on the device.
 */
export default async function LevelTestPage(props: {
  params: Promise<{ l1: string; l2: string }>;
}) {
  const { l2 } = await props.params;
  if (!supportsLevelTest(l2)) notFound();
  return <LevelTestView />;
}
