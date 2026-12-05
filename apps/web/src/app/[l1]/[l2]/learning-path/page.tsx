import { LearningPathView } from '@/components/learning-path/learning-path-view';

/**
 * Study → Learning Path (SPEC-129).
 *
 * A server page that hands the pair to the client view: no request-time API, no
 * `searchParams` read on the server, so the `[l1]/[l2]` shell stays static
 * (ADR-0051). The Classic `/learning-path` redirect is removed in
 * `classic-route-redirect.ts`, so this route is reachable.
 */
export default async function LearningPathPage(props: {
  params: Promise<{ l1: string; l2: string }>;
}) {
  const { l1, l2 } = await props.params;
  return <LearningPathView l1={l1} l2={l2} />;
}
