import { publicMetadata } from '@/lib/share-metadata';
export const metadata = publicMetadata('/go-pro-error');

export default function GoProErrorLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
