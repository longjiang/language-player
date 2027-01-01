import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('settings/dashboard', await params);
}

export default function MetadataLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
