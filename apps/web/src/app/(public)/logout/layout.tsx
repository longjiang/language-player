import { publicMetadata } from '@/lib/share-metadata';
export const metadata = publicMetadata('/logout');

export default function MetadataLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
