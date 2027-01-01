import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('reader', await params);
}

export default function ReaderLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
