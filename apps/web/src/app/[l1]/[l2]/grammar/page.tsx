import { notFound } from 'next/navigation';
import { GrammarBrowser } from '@/components/grammar/grammar-browser';
import { loadGrammarData } from '@/lib/grammar-data';
import { supportsGrammar } from '@/lib/grammar-scale';

/**
 * Study → Grammar: the Chinese grammar browser (SPEC-119).
 *
 * A server component so the two datasets come from the backend and arrive as
 * props; every filter, the category tree and the 50-row pages are then local
 * (the whole corpus is ~1.2 MB). It reads no request-time API — `params` only —
 * so the shell stays static, and the cached fetch lets it prerender. The
 * client child owns the query string, which is where the filters live.
 */
export const revalidate = 300;

export default async function GrammarPage(props: {
  params: Promise<{ l1: string; l2: string }>;
}) {
  const { l1, l2 } = await props.params;
  // Grammar data exists for Chinese only; the nav item is hidden for the
  // others, and the URL is a 404 rather than an empty page.
  if (!supportsGrammar(l2)) notFound();

  const result = await loadGrammarData();
  return <GrammarBrowser l1={l1} l2={l2} result={result} />;
}
