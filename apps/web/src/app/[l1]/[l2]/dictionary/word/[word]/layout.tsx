import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('dictionary/word/[word]', await params);
}

export default function WordDetailLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
