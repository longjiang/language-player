import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('image-reader', await params);
}

export default function ImageReaderLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
