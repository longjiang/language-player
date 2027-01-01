import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('web-reader', await params);
}

export default function WebReaderLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
