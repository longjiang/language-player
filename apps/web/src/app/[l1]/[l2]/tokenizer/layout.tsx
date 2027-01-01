import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('tokenizer', await params);
}

export default function TokenizerLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
