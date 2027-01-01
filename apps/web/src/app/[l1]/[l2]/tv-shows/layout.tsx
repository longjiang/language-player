import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('tv-shows', await params);
}

export default function TvShowsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
