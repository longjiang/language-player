import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('go-pro', await params);
}

export default function GoProLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
