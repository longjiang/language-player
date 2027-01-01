import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('saved-words', await params);
}

export default function SavedWordsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
