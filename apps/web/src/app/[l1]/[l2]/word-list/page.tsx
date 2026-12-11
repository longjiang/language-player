import { notFound } from 'next/navigation';
import { supportsWordList } from '@langplayer/shared';
import { WordListBrowser } from '@/components/word-list/word-list-browser';

/**
 * Study → Word List (SPEC-126).
 *
 * The route is a data-free shell: the first page is fetched in the browser
 * after hydration (SPEC-126 § States, amended 2026-12-11), so navigation is
 * instant and a slow or failed backend renders the page's skeleton/error state
 * instead of blocking the server render. Before that amendment the page awaited
 * `loadFirstWordListPage()` here; a cold Flask index build (measured up to
 * ~23 s) could outlive Netlify's edge timeout, replacing the whole document
 * with a 504 "Inactivity Timeout".
 *
 * Nothing request-time is read here — `params` only — so the shell stays static
 * under the `[l1]/[l2]` layout (ADR-0051).
 *
 * An L2 with no level data is a 404 — the nav item is not rendered for it
 * either, exactly like `/grammar`.
 */
export default async function WordListPage(props: {
  params: Promise<{ l1: string; l2: string }>;
}) {
  const { l1, l2 } = await props.params;
  if (!supportsWordList(l2)) notFound();

  return <WordListBrowser l1={l1} l2={l2} />;
}
