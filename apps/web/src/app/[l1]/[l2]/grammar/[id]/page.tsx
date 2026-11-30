import { notFound } from 'next/navigation';
import { GrammarDetail } from '@/components/grammar/grammar-detail';
import { loadGrammarData } from '@/lib/grammar-data';
import { supportsGrammar } from '@/lib/grammar-scale';

/**
 * One grammar point (SPEC-119 § Detail page).
 *
 * `[id]` is the 2025 item id (`152.03`) or the 2010 bank row id; the `scale`
 * query parameter — carried by every link from the browser — says which. The
 * data is passed to the client component, which resolves the row, the
 * neighbours in the filtered order and the dictionary lookup.
 */
export const revalidate = 300;

export default async function GrammarDetailPage(props: {
  params: Promise<{ l1: string; l2: string; id: string }>;
}) {
  const { l1, l2, id } = await props.params;
  if (!supportsGrammar(l2)) notFound();

  const result = await loadGrammarData();
  return (
    <GrammarDetail
      l1={l1}
      l2={l2}
      id={decodeURIComponent(id)}
      result={result}
    />
  );
}
