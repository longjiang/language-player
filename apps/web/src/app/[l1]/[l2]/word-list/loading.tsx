import { WordListSkeleton } from '@/components/word-list/word-list-skeleton';

/**
 * Instant skeleton for Study → Word List (SPEC-126 § States).
 *
 * The page shell is static and the first page is fetched in the browser, so
 * this is the client transition while the route chunk loads — it never waits
 * on the Flask endpoint. Before 2026-12-11 the page awaited its data on the
 * server with no loading boundary, so navigation blocked and a cold index
 * build (measured up to ~23 s) could outlive the edge proxy and answer 504.
 */
export default function WordListLoading() {
  return <WordListSkeleton />;
}
