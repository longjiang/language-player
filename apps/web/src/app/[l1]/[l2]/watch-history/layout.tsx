import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('watch-history', await params);
}

export default function WatchHistoryLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
