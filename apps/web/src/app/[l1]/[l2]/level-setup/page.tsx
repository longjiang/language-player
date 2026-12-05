import { LevelSetupView } from './level-setup-view';

/**
 * The level prompt after switching to an L2 that has no level yet.
 *
 * Reached from the language switcher (web) — the shell redirects here instead
 * of the target page when `progress[l2].level` is empty, then continues to the
 * explore page once the learner saves or skips. Static like the rest of the
 * pair subtree: no request-time API, no search params.
 */
export default async function LevelSetupPage(props: {
  params: Promise<{ l1: string; l2: string }>;
}) {
  const { l1, l2 } = await props.params;
  return <LevelSetupView l1={l1} l2={l2} />;
}
