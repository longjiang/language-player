import { publicMetadata } from '@/lib/share-metadata';
export const metadata = publicMetadata('/go-pro-success');

export default function GoProSuccessLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
