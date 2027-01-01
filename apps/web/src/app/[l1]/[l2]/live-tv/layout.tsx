import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('live-tv', await params);
}

export default function LiveTvLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
