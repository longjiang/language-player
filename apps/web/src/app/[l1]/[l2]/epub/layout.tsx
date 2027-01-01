import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('epub', await params);
}

export default function EpubLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
