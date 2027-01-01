import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('watch/[videoId]', await params);
}

export default function WatchLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
