import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('tv-shows/[id]', await params);
}

export default function TvShowDetailLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
