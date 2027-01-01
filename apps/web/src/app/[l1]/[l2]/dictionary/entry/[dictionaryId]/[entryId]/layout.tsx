import { pairMetadata, type PairParams } from '@/lib/share-metadata';
export async function generateMetadata({ params }: { params: Promise<PairParams> }) {
  return pairMetadata('dictionary/entry/[dictionaryId]/[entryId]', await params);
}

export default function EntryLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
