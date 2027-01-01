import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('liked-videos', await params);
}

export default function LikedVideosLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
