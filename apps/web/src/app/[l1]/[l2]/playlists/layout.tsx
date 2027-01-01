import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('playlists', await params);
}

export default function PlaylistsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
