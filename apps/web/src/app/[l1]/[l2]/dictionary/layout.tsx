import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('dictionary', await params);
}

import ClientLayout from './layout-content';
export default function MetadataLayout({ children }: { children: React.ReactNode }) {
  return <ClientLayout>{children}</ClientLayout>;
}
