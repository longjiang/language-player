import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('grammar', await params);
}

import type { ReactNode } from 'react';
import { GrammarProgressProvider } from '@/providers/grammar-progress-provider';

/**
 * Grammar routes share one study-progress store (SPEC-120), so moving between
 * the list and a point does not refetch the learner's ticks.
 */
export default async function GrammarLayout(props: {
  children: ReactNode;
  params: Promise<{ l1: string; l2: string }>;
}) {
  const { l2 } = await props.params;
  return <GrammarProgressProvider l2={l2}>{props.children}</GrammarProgressProvider>;
}
