import { notFound } from 'next/navigation';
import { supportsWordList } from '@langplayer/shared';
import { WordListBrowser } from '@/components/word-list/word-list-browser';
import { loadFirstWordListPage } from '@/lib/word-list-data';

/**
 * Study → Word List (SPEC-126).
 *
 * A server component so the default page arrives as a prop (cached fetch, the
 * shell stays static: `params` only, never `searchParams`). The client child
 * owns the query string and fetches every other page/filter combination from
 * the Flask endpoint.
 *
 * An L2 with no level data is a 404 — the nav item is not rendered for it
 * either, exactly like `/grammar`.
 */
export const revalidate = 300;

export default async function WordListPage(props: {
  params: Promise<{ l1: string; l2: string }>;
}) {
  const { l1, l2 } = await props.params;
  if (!supportsWordList(l2)) notFound();

  const result = await loadFirstWordListPage(l2);
  return <WordListBrowser l1={l1} l2={l2} result={result} />;
}
